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

// Ветка демонстрации по запросу покупателя. Базовый снимок подбора остаётся без счёта.
export function issueSelection(snapshot) {
  const matched = snapshot.items.filter(item => item.status === 'matched');
  if (snapshot.stage !== 'selecting' || snapshot.number !== '853933' || snapshot.invoice ||
      snapshot.processedCount !== 4 || matched.length !== 4 || snapshot.totalKopecks !== 5_473_400 ||
      matched.some((item,i)=>item.id !== i+1) ||
      matched.reduce((sum,item)=>sum+item.lineTotalKopecks,0) !== snapshot.totalKopecks) {
    throw new Error('Проверьте состав учебного счёта на четыре позиции');
  }
  return {...snapshot, paymentStatus:'unpaid', invoice:{number:'DEMO-853933-4',isTraining:true}};
}

export function invoiceQuote(order, methodId) {
  if (!order.invoice) return null;
  const method = methods.find(option => option.id === methodId);
  if (!method) throw new RangeError('Неизвестный способ доставки');
  const amount = order.totalKopecks + method.feeKopecks;
  if (!Number.isSafeInteger(amount) || !Number.isSafeInteger(order.totalKopecks) || order.totalKopecks < 0) {
    throw new RangeError('Проверьте стоимость товаров');
  }
  const prefix = order.stage === 'selecting' ? 'first4-' : order.paymentStatus === 'paid' ? 'paid-' : '';
  const variant = prefix + method.id;
  return { method, amount, goods: order.totalKopecks, variant };
}

export function checkoutQuote(snapshot,methodId) {
  if (snapshot.stage === 'selecting' && !snapshot.invoice) {
    return invoiceQuote(issueSelection(snapshot), methodId);
  }
  return invoiceQuote(snapshot,methodId);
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
