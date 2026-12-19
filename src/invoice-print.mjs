const rubles = new Intl.NumberFormat('ru-RU', {
  minimumFractionDigits: 2, maximumFractionDigits: 2,
});
const money = kopecks => rubles.format(kopecks / 100);
const quantity = item => `${item.quantity} ${item.unit}`;

// append вставляет строки как текст, в том числе названия товаров и реквизиты.
function node(tag, ...children) {
  const el = document.createElement(tag);
  el.append(...children);
  return el;
}

function block(className, ...children) {
  const el = node('div', ...children);
  el.className = className;
  return el;
}

function invoiceRow(item) {
  const shipping = item.shippingEta
    ? `Отгрузка через ${item.shippingEta.replace('-', '–')}`
    : 'Срок отгрузки уточняется';
  return node('tr',
    node('td', String(item.id)),
    node('td', item.supplierName, node('small', `Арт. ${item.supplierSku} · ${shipping}`)),
    node('td', quantity(item)),
    node('td', money(item.unitPriceKopecks)),
    node('td', money(item.lineTotalKopecks)),
  );
}

// Печатаем весь счёт из снимка, независимо от фильтров и страницы списка.
export function prepareInvoicePrint(view, quote) {
  const { payer, items, supplementInvoice } = view;
  const invoice = supplementInvoice ?? view.invoice;
  const paymentStatus = supplementInvoice?.paymentStatus ?? view.paymentStatus;
  const { method } = quote;
  const goods = supplementInvoice?.totalKopecks ?? quote.goods;
  const amount = supplementInvoice?.totalKopecks ?? quote.amount;
  const matched = supplementInvoice ? [view.proposal] : items.filter(item => item.status === 'matched');
  const pending = supplementInvoice ? [] : items.filter(item => item.status === 'pending');
  const labels = ['№', 'Товар поставщика', 'Кол-во', 'Цена, ₽', 'Сумма, ₽'];
  const deliveryTime = method.eta ? `Срок после отгрузки — ${method.eta}.` : 'Самовывоз бесплатно.';
  document.getElementById('invoice-print').replaceChildren(
    block('bill-caption', `${supplementInvoice ? 'Дополнительный счёт · ' : ''}Заявка № ${view.number}`, node('b', 'Учебный документ / Не для оплаты')),
    block('bill-title', node('h1', `Счёт № ${invoice.number}`), paymentStatus === 'paid' ? node('b','Оплачен') : 'Не оплачен'),
    block('bill-parties',
      node('div', node('small', 'Плательщик'), node('b', payer.name),
        node('p', `ИНН ${payer.inn} · КПП ${payer.kpp}`), node('p', `${payer.address} · ${payer.email}`)),
      node('div', node('small', 'Поставщик'), node('b', 'ООО Учебный поставщик'),
        node('p', 'Реквизиты сторон вымышлены.'), node('p', 'Банковские данные не указаны.'))),
    node('table',
      node('thead', node('tr', ...labels.map(label => node('th', label)))),
      node('tbody', ...matched.map(invoiceRow))),
    block('bill-cost', `Товары · ${matched.length} ${matched.length===1?'позиция':matched.length===4?'позиции':'позиций'}`, node('span', `${money(goods)} ₽`)),
    supplementInvoice ? block('bill-cost','Доставка','Не включена, согласуется отдельно')
      : block('bill-cost', node('div', node('b', `Доставка · ${method.name}`), node('small', deliveryTime)),
      node('span', `${money(method.feeKopecks)} ₽`)),
    block('bill-total', supplementInvoice ? 'К оплате' : paymentStatus === 'paid' ? 'Оплачено с доставкой' : 'Итого с доставкой', node('b', `${money(amount)} ₽`)),
    ...(pending.length > 1 ? [block('bill-pending',node('b',`Ещё ${pending.length} позиций в подборе`),
      node('p','Их цены и сроки отгрузки уточняются. В сумму счёта они не входят.'))] :
      pending.map(item => block('bill-pending', node('b', `Позиция № ${item.id} пока в подборе`),
        node('p', `${item.clientName}, ${quantity(item)} Цена и срок отгрузки уточняются. В сумму счёта не входит.`)))),
    node('small', 'Отдельное начисление НДС не предусмотрено.'),
    block('bill-footer', node('b', supplementInvoice ? 'Девять ранее оплаченных позиций в этот счёт не входят.' : `Учебный вариант · ${method.name}`), '1 / 1'),
  );
}
