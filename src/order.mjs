const pendingOffer = {
  status: 'pending',
  supplierName: null,
  supplierSku: null,
  unitPriceKopecks: null,
  lineTotalKopecks: null,
  shippingEta: null,
};

const hasText = value => typeof value === 'string' && value.trim().length > 0;
const positiveInteger = value => Number.isSafeInteger(value) && value > 0;

// Проверяем всю заявку, в том числе строки, скрытые на ранних этапах.
function validateOrder(order) {
  if (!hasText(order?.number) || order.currency !== 'RUB' ||
      !Array.isArray(order.items) || !order.items.length || order.totalCount !== order.items.length) {
    throw new Error('Не удалось проверить состав заявки');
  }
  if (!hasText(order.payer?.name) || !hasText(order.invoice?.number) ||
      !hasText(order.invoice.filename) || !['unpaid', 'paid'].includes(order.paymentStatus)) {
    throw new Error('Проверьте плательщика, счёт и статус оплаты');
  }

  const ids = new Set();
  let count = 0;
  let sum = 0;
  for (const item of order.items) {
    if (!positiveInteger(item?.id) || ids.has(item.id) || !positiveInteger(item.quantity) ||
        !hasText(item.clientName) || !hasText(item.unit)) {
      throw new Error('Некорректная или повторяющаяся позиция заявки');
    }
    ids.add(item.id);
    if (item.status === 'pending') {
      if (Object.keys(pendingOffer).some(key => item[key] !== pendingOffer[key])) {
        throw new Error(`В позиции № ${item.id} предложение ещё не должно быть заполнено`);
      }
      continue;
    }
    if (item.status !== 'matched' || !hasText(item.supplierName) || !hasText(item.supplierSku) ||
        (item.shippingEta !== null && !hasText(item.shippingEta)) ||
        !positiveInteger(item.unitPriceKopecks) || !positiveInteger(item.lineTotalKopecks) ||
        item.quantity * item.unitPriceKopecks !== item.lineTotalKopecks) {
      throw new Error(`Проверьте предложение и сумму по позиции № ${item.id}`);
    }
    count++;
    sum += item.lineTotalKopecks;
  }
  if (!Number.isSafeInteger(sum) || sum !== order.totalKopecks || count !== order.processedCount) {
    throw new Error('Итоги заявки расходятся с данными по позициям');
  }
}

// Моделируем два более ранних момента, не придумывая цены за неподобранные позиции.
export function projectOrder(order, stage = 'partial') {
  if (!['received', 'selecting', 'partial'].includes(stage)) {
    throw new RangeError('Неизвестный этап обработки заявки');
  }
  validateOrder(order);
  const view = structuredClone(order);
  const groups = new Map();
  view.stage = stage;
  view.totalKopecks = 0;
  view.processedCount = 0;
  if (stage !== 'partial') {
    view.invoice = null;
    view.paymentStatus = null;
    view.processingNote = stage === 'received'
      ? 'Заявка получена. Подбор ещё не начался.'
      : 'Подбор продолжается. Сумма рассчитана по уже подобранным позициям.';
  }

  for (const item of view.items) {
    if (stage === 'received' || (stage === 'selecting' && view.processedCount >= 4)) {
      Object.assign(item, pendingOffer);
    }
    if (item.status === 'pending') continue;

    view.processedCount++;
    view.totalKopecks += item.lineTotalKopecks;
    const { shippingEta } = item;
    if (!groups.has(shippingEta)) {
      groups.set(shippingEta, { shippingEta, count: 0, totalKopecks: 0, itemIds: [] });
    }
    const group = groups.get(shippingEta);
    group.count++;
    group.totalKopecks += item.lineTotalKopecks;
    group.itemIds.push(item.id);
  }
  view.shippingGroups = [...groups.values()];
  return view;
}
