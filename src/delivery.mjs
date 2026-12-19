// Учебные варианты для Москвы. Срок перевозки отсчитывается от отгрузки.
export const methods = [
  { id: 'pickup', name: 'Самовывоз', feeKopecks: 0, eta: '' },
  { id: 'cdek', name: 'СДЭК до ПВЗ', feeKopecks: 70_000, eta: '2–4 дня' },
  { id: 'express', name: 'Экспресс по Москве и области', feeKopecks: 120_000, eta: '2–3 часа' },
];

// Доставка не входит в счётчик товарных позиций.
export function invoiceDownloadLabel(order) {
  if (!order.invoice) return '';
  return order.processedCount < order.totalCount ? 'Скачать промежуточный счёт' : 'Скачать счёт';
}

// Отдельный снимок для переключателя «Демо». Оплата на сервере не меняется.
export function paidDemo(snapshot) {
  if (snapshot.stage !== 'partial' || !snapshot.invoice?.isTraining) {
    throw new Error('Для показа оплаты нужен учебный счёт');
  }
  return {...snapshot,stage:'paid',paymentStatus:'paid'};
}

export function invoiceQuote(order, methodId) {
  if (!order.invoice) return null;
  const method = methods.find(option => option.id === methodId);
  if (!method) throw new RangeError('Неизвестный способ доставки');
  const amount = order.totalKopecks + method.feeKopecks;
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(order.totalKopecks) || order.totalKopecks < 0) {
    throw new RangeError('Проверьте стоимость товаров');
  }
  const variant = (order.paymentStatus === 'paid' ? 'paid-' : '') + method.id;
  return { method, amount, goods: order.totalKopecks, variant };
}

export function selectedDelivery(number, storage = () => window.localStorage) {
  const key = `plazma-demo:${number}:delivery`;
  let id = 'pickup';
  try {
    const saved = storage().getItem(key);
    if (methods.some(method => method.id === saved)) id = saved;
  } catch { /* Если хранилище недоступно, выбор остаётся до перезагрузки. */ }
  return {
    get id() { return id; },
    choose(next) {
      if (!methods.some(method => method.id === next)) throw new RangeError('Неизвестный способ доставки');
      id = next;
      try {
        storage().setItem(key, id);
        return true;
      } catch { return false; }
    },
  };
}
