"""Подготовка учебных счетов, включая отдельный счёт на позицию № 10.

Python 3.12, reportlab==4.4.10, Node.js 22+, Arial (arial.ttf и arialbd.ttf).
    python scripts/invoices.py
    python scripts/invoices.py --check
На другой системе укажите каталог с теми же шрифтами через --font-dir.
"""

import argparse
import hashlib
import json
import os
import subprocess
from io import BytesIO
from pathlib import Path

from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen.canvas import Canvas

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public"
WIDTH, HEIGHT = A4
LEFT, RIGHT = 35, WIDTH - 35
INK, SECONDARY, RED, LINE = "#181D26", "#515D6C", "#C90C1F", "#D7DDE4"
GREEN = "#096440"


def read_data():
    # Берём проверенные строки и суммы из тех же модулей, что и кабинет.
    source = """
    import {readFileSync} from 'node:fs';
    import {projectOrder} from './src/order.mjs';
    import {methods, invoiceQuote, issueSelection, matchedDemo} from './src/delivery.mjs';
    import {historyOrders} from './src/history-data.mjs';
    const raw = JSON.parse(readFileSync('public/order.json', 'utf8'));
    const order = projectOrder(raw);
    const quotes = methods.map(method => invoiceQuote(order, method.id));
    const first = issueSelection(projectOrder(raw, 'selecting'));
    const firstQuotes = methods.map(method => invoiceQuote(first, method.id));
    const matched = matchedDemo(order);
    console.log(JSON.stringify({order, quotes, historyOrders, first, firstQuotes, matched}));
    """
    result = subprocess.check_output(
        ["node", "--input-type=module", "-e", source], cwd=ROOT, encoding="utf-8"
    )
    data = json.loads(result)
    order, quotes = data["order"], data["quotes"]
    if not (order["payer"]["isFictional"] and order["invoice"]["isTraining"]
            and order["invoice"]["number"] == "DEMO-853933"
            and order["number"] == "853933" and order["paymentStatus"] == "unpaid"
            and order["processedCount"] == 9 and order["totalKopecks"] == 13_178_600
            and order["totalCount"] == 10 and order["items"][9]["status"] == "pending"
            and sorted(q["method"]["id"] for q in quotes) == ["cdek", "express", "pickup"]):
        raise ValueError("Ожидалась учебная заявка № 853933 и три способа получения")
    history = data["historyOrders"]
    if sorted(purchase["number"] for purchase in history) != ["853525", "853710"]:
        raise ValueError("Ожидалось два учебных заказа в истории")
    first = data["first"]
    if not (first["invoice"]["number"] == "DEMO-853933-4" and first["paymentStatus"] == "unpaid"
            and first["invoice"]["isTraining"] and first["totalCount"] == 10
            and sorted(q["variant"] for q in data["firstQuotes"]) ==
                ["first4-cdek", "first4-express", "first4-pickup"]
            and all(i["status"] == "pending" and i["supplierSku"] is None
                    and i["lineTotalKopecks"] is None and i["unitPriceKopecks"] is None
                    for i in first["items"][4:])):
        raise ValueError("На этапе подбора ожидались только первые четыре предложения")
    return order, quotes, history, first, data["firstQuotes"], data["matched"]


def documents():
    order, quotes, history, first, first_quotes, matched = read_data()
    for quote in quotes:
        yield quote["method"]["id"], order, quote

    # Исторические цены и бесплатный самовывоз не зависят от текущих тарифов.
    for purchase in history:
        items = purchase["items"]
        amount = purchase["totalKopecks"]
        if not items or sum(item["lineTotalKopecks"] for item in items) != amount:
            raise ValueError("Итог прошлой покупки не совпадает с суммой позиций")
        for item in items:
            if item["quantity"] * item["unitPriceKopecks"] != item["lineTotalKopecks"]:
                raise ValueError("Некорректная сумма в строке прошлой покупки")
        number = purchase["number"]
        paid_order = {
            **purchase, "payer": order["payer"], "paymentStatus": "paid", "received": True,
            "invoice": {"number": f"DEMO-{number}"}, "processedCount": len(items),
        }
        pickup = {"name": "Самовывоз", "feeKopecks": 0, "eta": ""}
        yield number, paid_order, {"method": pickup, "goods": amount, "amount": amount}

    # Оплата промежуточного счёта не означает получение товаров или завершение подбора.
    for quote in quotes:
        yield "paid-" + quote["method"]["id"], {**order, "paymentStatus": "paid"}, quote
    for quote in first_quotes:
        yield quote["variant"], first, quote

    # В дополнительный счёт идёт только новая строка. Оплаченные товары
    # и их доставка не участвуют в расчёте второй суммы.
    original = matched["originalInvoiceOrder"]
    invoice = matched["supplementInvoice"]
    item = matched["proposal"]
    amount = invoice["totalKopecks"]
    if not (original["paymentStatus"] == "paid" and original["invoice"]["number"] == "DEMO-853933"
            and original["processedCount"] == 9 and invoice["number"] == "DEMO-853933-2"
            and invoice["filename"] == "invoice-supplement.pdf" and invoice["isTraining"]
            and invoice["paymentStatus"] == "unpaid" and item["id"] == 10
            and item["status"] == "matched" and item["supplierSku"] == "DEMO-010"
            and item["quantity"] == 4 and item["unitPriceKopecks"] == 50_000
            and amount == item["lineTotalKopecks"] == item["quantity"] * item["unitPriceKopecks"]):
        raise ValueError("Проверьте дополнительный счёт на четыре тройника")
    supplement = {
        "number": matched["number"], "payer": matched["payer"], "invoice": invoice,
        "paymentStatus": invoice["paymentStatus"], "processedCount": 1, "items": [item],
        "previousNumber": original["invoice"]["number"],
    }
    yield "supplement", supplement, {"goods": amount, "amount": amount}
    paid = {**supplement, "paymentStatus": "paid", "invoice": {**invoice, "paymentStatus": "paid"}}
    yield "paid-supplement", paid, {"goods": amount, "amount": amount}


def money(kopecks):
    rub, cents = divmod(kopecks, 100)
    return f"{rub:,}".replace(",", " ") + f",{cents:02d}"


def render(order, quote):
    payer, method = order["payer"], quote.get("method")
    previous = order.get("previousNumber")
    paid = order["paymentStatus"] == "paid"
    received = order.get("received", False)
    paid_copy = paid and not received
    output = BytesIO()
    pdf = Canvas(output, pagesize=A4, invariant=1, pageCompression=1, initialFontName="Regular")
    kind = "Дополнительный счёт" if previous else "Счёт"
    title = f"{kind} № {order['invoice']['number']}"
    subtitle = "Позиция № 10" if previous else method["name"]
    pdf.setTitle(f"{title} · {subtitle} · Учебный документ")
    pdf.setAuthor("Учебные материалы")
    subject = "Учебная копия с отметкой об оплате" if paid_copy else "Демонстрационный вариант счёта с доставкой"
    pdf.setSubject("Дополнительный счёт без стоимости доставки" if previous else subject)

    def text(x, y, value, size=10, *, bold=False, fill=INK, right=False, width=None):
        font = "Bold" if bold else "Regular"
        value = str(value)
        if width and pdfmetrics.stringWidth(value, font, size) > width:
            raise ValueError(f"Текст выходит за границу колонки: {value}")
        pdf.setFont(font, size)
        pdf.setFillColor(HexColor(fill))
        draw = pdf.drawRightString if right else pdf.drawString
        draw(x, HEIGHT - y, value)

    def rule(y):
        pdf.setStrokeColor(HexColor(LINE))
        pdf.setLineWidth(0.65)
        pdf.line(LEFT, HEIGHT - y, RIGHT, HEIGHT - y)

    def band(y, height, fill):
        pdf.setFillColor(HexColor(fill))
        pdf.rect(LEFT, HEIGHT - y - height, RIGHT - LEFT, height, fill=1, stroke=0)

    heading = f"ЗАКАЗ № {order['number']} ОТ {order['date']}" if received else f"ЗАЯВКА № {order['number']}"
    text(LEFT, 43, heading, 9, bold=True, fill=SECONDARY)
    text(RIGHT, 43, "УЧЕБНЫЙ ДОКУМЕНТ  /  НЕ ДЛЯ ОПЛАТЫ", 9, bold=True, fill=RED, right=True)
    text(LEFT, 79, title, 19 if previous else 25, bold=True, width=440)
    if paid_copy:
        text(RIGHT, 78, "Оплачен", 14, bold=True, fill=GREEN, right=True)
    else:
        text(RIGHT, 78, "Оплачен" if paid else "Не оплачен", 11, fill=SECONDARY, right=True)
    rule(96)
    text(LEFT, 116, "ПЛАТЕЛЬЩИК", 8.5, bold=True, fill=SECONDARY)
    text(LEFT, 134, payer["name"], 11.5, bold=True)
    text(LEFT, 151, f"ИНН {payer['inn']}   ·   КПП {payer['kpp']}", 10)
    text(LEFT, 167, f"{payer['address']}   ·   {payer['email']}", 10)
    text(343, 116, "ПОСТАВЩИК", 8.5, bold=True, fill=SECONDARY)
    text(343, 134, "ООО Учебный поставщик", 11.5, bold=True)
    text(343, 151, "Реквизиты сторон вымышлены.", fill=SECONDARY)
    text(343, 167, "Банковские данные не указаны.", fill=SECONDARY)

    qty, price, total = 411, 474, RIGHT - 10
    band(187, 28, "#EEF1F5")
    for x, label in [(LEFT + 8, "№"), (62, "Товар поставщика"),
                     (qty, "Кол-во"), (price, "Цена, ₽"), (total, "Сумма, ₽")]:
        text(x, 205, label, 9, bold=True, right=x >= qty)
    y = 215
    rows = order["items"] if received else [i for i in order["items"] if i["status"] == "matched"]
    for index, item in enumerate(rows, start=1):
        text(LEFT + 8, y + 17, index if received else item["id"], fill=SECONDARY)
        text(62, y + 17, item["supplierName"], width=306)
        detail = f"Арт. {item['supplierSku']}"
        if not received:
            eta = item["shippingEta"].replace("-", "–")
            detail += f"   ·   Отгрузка через {eta}"
        text(62, y + 31, detail, 8.5, fill=SECONDARY, width=306)
        text(qty, y + 17, f"{item['quantity']} {item['unit']}", right=True, width=40)
        text(price, y + 17, money(item["unitPriceKopecks"]), right=True, width=53)
        text(total, y + 17, money(item["lineTotalKopecks"]), bold=True, right=True, width=65)
        y += 41
        rule(y)

    count = order["processedCount"]
    noun = "позиция" if count == 1 else "позиции" if 2 <= count <= 4 else "позиций"
    text(LEFT + 8, y + 24, f"Товары · {count} {noun}", 11)
    text(total, y + 24, money(quote["goods"]) + " ₽", 11, right=True)
    if previous:
        delivery_note = "Доставка не входит в этот счёт." if paid else "Доставка не включена в счёт и согласовывается отдельно."
        text(LEFT + 8, y + 49, delivery_note, 10, fill=SECONDARY)
        total_label = "Оплачено" if paid else "К оплате"
    else:
        text(LEFT + 8, y + 49, f"Доставка · {method['name']}", 11, bold=True, width=370)
        text(total, y + 49, money(method["feeKopecks"]) + " ₽", 11, right=True)
        note = f"Срок после отгрузки — {method['eta']}." if method["eta"] else "Самовывоз бесплатно."
        text(LEFT + 8, y + 64, note, 9, fill=SECONDARY)
        total_label = "Оплачено с доставкой" if paid_copy else "Итого с доставкой"
    band(y + 79, 43, "#E8F6EE" if paid_copy else "#F1F3F6")
    color = GREEN if paid_copy else INK
    text(LEFT + 8, y + 106, total_label, 14, bold=True, fill=color)
    text(total, y + 107, money(quote["amount"]) + " ₽", 18, bold=True, right=True, fill=color)

    if previous:
        text(LEFT, y + 158, f"Первые 9 позиций оплачены по счёту № {previous}.", 10.5, bold=True)
        text(LEFT, y + 175, "Они не включены в этот счёт повторно. Здесь учтены только четыре тройника.")
    elif received:
        text(LEFT, y + 155, "Оплата подтверждена · Заказ получен", 10.5, bold=True)
        text(LEFT, y + 172, f"В счёте указаны цены на {order['date']}. Повторная оплата не требуется.")
    elif order["totalCount"] - count > 1:
        text(LEFT, y + 158, f"Ещё {order['totalCount'] - count} позиций в подборе.", 10.5, bold=True)
        text(LEFT, y + 175, "Их цены и сроки отгрузки уточняются. В сумму счёта они не входят.")
    else:
        pending = order["items"][9]
        text(LEFT, y + 158, f"Позиция № {pending['id']} пока в подборе", 10.5, bold=True)
        text(LEFT, y + 175, f"{pending['clientName']}, {pending['quantity']} {pending['unit']} "
             "Цена и срок отгрузки уточняются. В сумму счёта не входит.")
    text(LEFT, y + 192, "Отдельное начисление НДС не предусмотрено.", 9.5, fill=SECONDARY)
    rule(792)
    label = "Учебная копия с отметкой об оплате" if paid_copy else "Учебный вариант"
    text(LEFT, 809, f"{label} · {subtitle}", 9, bold=True, fill=SECONDARY)
    text(RIGHT, 809, "1 / 1", 9, fill=SECONDARY, right=True)
    pdf.showPage()
    pdf.save()
    return output.getvalue()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--font-dir", type=Path,
                        default=Path(os.getenv("WINDIR", "C:/Windows")) / "Fonts")
    parser.add_argument("--check", action="store_true", help="Сравнить без записи")
    args = parser.parse_args()
    for name, file in [("Regular", "arial.ttf"), ("Bold", "arialbd.ttf")]:
        pdfmetrics.registerFont(TTFont(name, str(args.font_dir / file), asciiReadable=False))
    for suffix, order, quote in documents():
        path = PUBLIC / f"invoice-{suffix}.pdf"
        body = render(order, quote)
        if not path.exists() or body != path.read_bytes():
            if args.check:
                raise ValueError(f"Содержимое {path.name} отличается от эталона")
            path.write_bytes(body)
        print(hashlib.sha256(body).hexdigest(), path.name)


if __name__ == "__main__":
    main()
