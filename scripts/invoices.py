"""Подготовка трёх учебных PDF. Для обычного запуска кабинета не нужна.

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


def read_data():
    # Берём проверенные строки и суммы из тех же модулей, что и кабинет.
    source = """
    import {readFileSync} from 'node:fs';
    import {projectOrder} from './src/order.mjs';
    import {methods, invoiceQuote} from './src/delivery.mjs';
    const order = projectOrder(JSON.parse(readFileSync('public/order.json', 'utf8')));
    const quotes = methods.map(method => invoiceQuote(order, method.id));
    console.log(JSON.stringify({order, quotes}));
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
    return order, quotes


def money(kopecks):
    rub, cents = divmod(kopecks, 100)
    return f"{rub:,}".replace(",", " ") + f",{cents:02d}"


def render(order, quote):
    payer, method = order["payer"], quote["method"]
    output = BytesIO()
    pdf = Canvas(output, pagesize=A4, invariant=1, pageCompression=1, initialFontName="Regular")
    title = f"Счёт № {order['invoice']['number']}"
    pdf.setTitle(f"{title} · {method['name']} · Учебный документ")
    pdf.setAuthor("Учебные материалы")
    pdf.setSubject("Демонстрационный вариант счёта с доставкой")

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

    text(LEFT, 43, f"ЗАЯВКА № {order['number']}", 9, bold=True, fill=SECONDARY)
    text(RIGHT, 43, "УЧЕБНЫЙ ДОКУМЕНТ  /  НЕ ДЛЯ ОПЛАТЫ", 9, bold=True, fill=RED, right=True)
    text(LEFT, 79, title, 25, bold=True)
    text(RIGHT, 78, "Не оплачен", 11, fill=SECONDARY, right=True)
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
    for item in order["items"]:
        if item["status"] != "matched":
            continue
        text(LEFT + 8, y + 17, item["id"], fill=SECONDARY)
        text(62, y + 17, item["supplierName"], width=306)
        eta = item["shippingEta"].replace("-", "–")
        text(62, y + 31, f"Арт. {item['supplierSku']}   ·   Отгрузка через {eta}",
             8.5, fill=SECONDARY, width=306)
        text(qty, y + 17, f"{item['quantity']} {item['unit']}", right=True, width=40)
        text(price, y + 17, money(item["unitPriceKopecks"]), right=True, width=53)
        text(total, y + 17, money(item["lineTotalKopecks"]), bold=True, right=True, width=65)
        y += 41
        rule(y)

    text(LEFT + 8, y + 24, f"Товары · {order['processedCount']} позиций", 11)
    text(total, y + 24, money(quote["goods"]) + " ₽", 11, right=True)
    text(LEFT + 8, y + 49, f"Доставка · {method['name']}", 11, bold=True, width=370)
    text(total, y + 49, money(method["feeKopecks"]) + " ₽", 11, right=True)
    note = f"Срок после отгрузки — {method['eta']}." if method["eta"] else "Самовывоз бесплатно."
    text(LEFT + 8, y + 64, note, 9, fill=SECONDARY)
    band(y + 79, 43, "#F1F3F6")
    text(LEFT + 8, y + 106, "Итого с доставкой", 14, bold=True)
    text(total, y + 107, money(quote["amount"]) + " ₽", 18, bold=True, right=True)

    pending = order["items"][9]
    text(LEFT, 742, f"Позиция № {pending['id']} пока в подборе", 10.5, bold=True)
    text(LEFT, 759, f"{pending['clientName']}, {pending['quantity']} {pending['unit']} "
         "Цена и срок отгрузки уточняются. В сумму счёта не входит.")
    text(LEFT, 776, "Отдельное начисление НДС не предусмотрено.", 9.5, fill=SECONDARY)
    rule(792)
    text(LEFT, 809, f"Учебный вариант · {method['name']}", 9, bold=True, fill=SECONDARY)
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
    order, quotes = read_data()
    for quote in quotes:
        path = PUBLIC / f"invoice-{quote['method']['id']}.pdf"
        body = render(order, quote)
        if args.check:
            if body != path.read_bytes():
                raise ValueError(f"Содержимое {path.name} отличается от эталона")
        else:
            path.write_bytes(body)
        print(hashlib.sha256(body).hexdigest(), path.name)


if __name__ == "__main__":
    main()
