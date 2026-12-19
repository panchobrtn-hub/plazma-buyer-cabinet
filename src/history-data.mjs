// Две учебные покупки того же плательщика. Обе оплачены и получены самовывозом.
// Цены на дату заказа заданы отдельно от предложений по текущей заявке.
function line(id, supplierName, supplierSku, quantity, unitPriceKopecks) {
  return {
    id, supplierName, supplierSku, quantity, unit: 'шт.', unitPriceKopecks,
    lineTotalKopecks: quantity * unitPriceKopecks,
  };
}

function purchase(number, date, items) {
  const totalKopecks = items.reduce((sum, item) => sum + item.lineTotalKopecks, 0);
  return { number, date, items, totalKopecks };
}

export const historyOrders = [
  purchase('853710', '12.11.2026', [
    line(1, 'Труба ПВХ Sinikon DN110×3,2 SN4, 3000 мм', 'DEMO-001', 2, 195_000),
    line(3, 'Отвод ПВХ для наружной канализации DN110, 45°', 'DEMO-003', 4, 38_900),
    line(6, 'Муфта ПВХ соединительная для наружной канализации DN110', 'DEMO-006', 6, 25_000),
  ]),
  purchase('853525', '21.10.2026', [
    line(8, 'Труба ПВХ для наружной канализации DN160 SN4, 3000 мм', 'DEMO-008', 3, 460_000),
    line(9, 'Клапан обратный канализационный DN110', 'DEMO-009', 1, 820_000),
  ]),
];
