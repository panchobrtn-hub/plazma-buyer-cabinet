// Учебные варианты для Москвы. Срок перевозки отсчитывается от отгрузки.
export const methods = [
  { id: 'pickup', name: 'Самовывоз', feeKopecks: 0, eta: '' },
  { id: 'cdek', name: 'СДЭК до ПВЗ', feeKopecks: 70_000, eta: '2–4 дня' },
  { id: 'express', name: 'Экспресс по Москве и области', feeKopecks: 120_000, eta: '2–3 часа' },
];

// В строке оплаты считаем позиции, а не количество единиц каждого товара.
export function positionLabel(count) {
  if (count === 1) return 'Одна позиция';
  const form = new Intl.PluralRules('ru-RU').select(count);
  return count + ' ' + (form === 'one' ? 'позиция' : form === 'few' ? 'позиции' : 'позиций');
}

// Доставка не входит в счётчик товарных позиций.
export function invoiceDownloadLabel(order) {
  if (order.supplementInvoice?.paymentStatus === 'paid') return 'Оплаченный дополнительный счёт';
  if (order.supplementInvoice) return 'Скачать дополнительный счёт на 1 позицию';
  if (!order.invoice) return '';
  if (order.paymentStatus === 'paid') return 'Оплаченный счёт';
  return order.processedCount < order.totalCount ? 'Скачать промежуточный счёт' : 'Скачать счёт';
}

// Отдельный снимок для переключателя «Демо». Оплата на сервере не меняется.
export function paidDemo(snapshot) {
  if (snapshot.stage !== 'partial' || !snapshot.invoice?.isTraining) {
    throw new Error('Для показа оплаты нужен учебный счёт');
  }
  return {...snapshot,stage:'paid',paymentStatus:'paid'};
}

// Отдельный момент демонстрации. Состав уже оплаченного счёта не пересчитываем.
export function matchedDemo(snapshot) {
  const originalInvoiceOrder = paidDemo(snapshot);
  const tee = snapshot.items.find(item => item.id===10 && item.status==='pending');
  if (!tee || tee.quantity!==4 || snapshot.processedCount!==9 || snapshot.totalCount!==10) {
    throw new Error('Для примера нужна исходная заявка с тройником в подборе');
  }
  const unitPriceKopecks = 50_000;
  const proposal = {...tee, status:'matched', supplierName:'Тройник канализационный ПВХ DN160/110 45°',
    supplierSku:'DEMO-010', unitPriceKopecks, lineTotalKopecks:tee.quantity*unitPriceKopecks,
    shippingEta:'3-4 рабочих дня после оплаты', separateOffer:true};
  const ready = snapshot.items.filter(item=>item.status==='matched');
  const readyEta = 'Готово к отгрузке';
  const supplementInvoice = {number:'DEMO-853933-2',filename:'invoice-supplement.pdf',
    isTraining:true,paymentStatus:'unpaid',totalKopecks:proposal.lineTotalKopecks};
  return {...originalInvoiceOrder, stage:'matched', originalInvoiceOrder, proposal, supplementInvoice,
    processingNote:'Девять позиций готовы к отгрузке. На тройник выставлен дополнительный счёт.',
    items:snapshot.items.map(item=>item.id===tee.id ? proposal : {...item,shippingEta:readyEta}),
    processedCount:snapshot.totalCount, totalKopecks:snapshot.totalKopecks+proposal.lineTotalKopecks,
    shippingGroups:[
      {shippingEta:readyEta,count:ready.length,totalKopecks:snapshot.totalKopecks,itemIds:ready.map(item=>item.id)},
      {shippingEta:proposal.shippingEta,count:1,totalKopecks:proposal.lineTotalKopecks,itemIds:[proposal.id]},
    ]};
}

// Сохраняем первый счёт и его способ получения. Доплата относится только к строке № 10.
export function settledDemo(snapshot, stage) {
  if (!['settled','completed'].includes(stage)) throw new RangeError('Неизвестный этап оплаты');
  const order = matchedDemo(snapshot);
  const completed = stage === 'completed';
  const itemStatus = completed ? 'Получено' : 'Готовим к отгрузке';
  const items = order.items.map(item=>(completed || item.separateOffer) ? {...item,shippingEta:itemStatus} : item);
  const shippingGroups = completed
    ? [{shippingEta:itemStatus,count:items.length,totalKopecks:order.totalKopecks,itemIds:items.map(i=>i.id)}]
    : [order.shippingGroups[0],{...order.shippingGroups[1],shippingEta:itemStatus}];
  return {...order,stage,items,shippingGroups,proposal:items.find(i=>i.separateOffer),
    supplementInvoice:{...order.supplementInvoice,paymentStatus:'paid',filename:'invoice-paid-supplement.pdf'},
    processingNote:completed ? 'Заказ получен. Все 10 позиций оплачены и получены.' :
      'Заказ полностью оплачен. Девять позиций готовы к отгрузке, десятую готовим.'};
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
  if (order.originalInvoiceOrder) return invoiceQuote(order.originalInvoiceOrder,methodId);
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
