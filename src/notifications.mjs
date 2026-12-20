// В демо события вычисляются из выбранного снимка. Будущие события не выдаём за состоявшиеся.
export const channels = new Map([
  ['none', 'Только в кабинете'], ['push', 'Push в приложении'], ['email', 'Электронная почта'],
  ['vk', 'ВКонтакте'], ['whatsapp', 'WhatsApp'], ['max', 'MAX'],
]);

function notificationBatches(order) {
  // Состав первого счёта остаётся прежним, но состояние подбора берём из всей заявки.
  const selectionOpen = order.processedCount < order.totalCount;
  const batches = firstEvents(order.originalInvoiceOrder ?? order, selectionOpen);
  if (order.originalInvoiceOrder) {
    const paid = order.supplementInvoice.paymentStatus==='paid';
    batches.push([
      ['9 позиций готовы к отгрузке','Подтверждена готовность всех товаров из первого счёта.','done'],
      ['Подобрано 10 из 10','Тройник DN160/110 — 4 шт. по 500 ₽. Срок отгрузки по предложению — 3–4 рабочих дня после оплаты.','done'],
      [`Выставлен дополнительный счёт № ${order.supplementInvoice.number}`,
        paid ? 'Сумма за последнюю позицию — 2 000 ₽.' :
          'К оплате 2 000 ₽ за тройники. Доставка согласуется отдельно. Первые девять позиций уже оплачены.','done']
    ]);
    if (paid) {
      batches.push([[`Счёт № ${order.supplementInvoice.number} оплачен`,
        'Получили 2 000 ₽ за последнюю позицию. Все 10 позиций оплачены. Доставка учтена без доплаты.','done']]);
    }
    if (order.stage==='completed') batches.push([['Заказ получен','Вы получили все 10 позиций. Заказ завершён.','done']]);
  }
  return batches;
}

function firstEvents(order, selectionOpen) {
  const receipt = order.processedCount ? `Приняли заявку на ${order.totalCount} позиций.`
    : `В списке ${order.totalCount} позиций. Сообщим, когда появятся предложения.`;
  const batches = [[['Заявка получена', receipt, 'done']]];
  const selection = [];
  const pendingTee = selectionOpen && order.invoice && order.processedCount === 9 && order.totalCount === 10;
  if (order.processedCount) {
    const detail = !selectionOpen ? 'Подтвердили цены и сроки отгрузки для этих позиций.'
      : pendingTee ? 'По тройнику DN160/110 ждём цену и срок отгрузки.'
      : 'Сравните предложения со своим списком. Подбор продолжается.';
    selection.push([`Подобрано ${order.processedCount} из ${order.totalCount}`,
      detail, selectionOpen ? 'partial' : 'done']);
    batches.push(selection);
  }
  if (order.invoice) {
    const positions = `${order.processedCount} ${order.processedCount===4?'позиции':'позиций'}`;
    selection.push([`Выставлен счёт № ${order.invoice.number}`,
      `В него вошли ${positions}. PDF доступен в карточке счёта.`, 'done']);
    if (order.paymentStatus === 'paid') {
      const pending = pendingTee ? ' Тройник ещё подбираем.' : selectionOpen ? ' Подбор остальных товаров продолжается.' : '';
      batches.push([[`Счёт № ${order.invoice.number} оплачен`,
        `Оплата получена за ${positions}.` + (selectionOpen ? ' Готовим товары к отгрузке.' + pending : ''), 'done']]);
    }
  }
  return batches;
}

export function timeline(order) {
  return notificationBatches(order).flat();
}

// При прямом выборе этапа в демо предыдущая история уже просмотрена.
// Границу фиксируем при открытии, до снятия точки на колокольчике.
export function notificationSections(order, unread) {
  const batches = notificationBatches(order);
  const split = Math.min(unread,batches.at(-1).length);
  const rows = batches.flat().reverse();
  return {fresh:rows.slice(0,split),seen:rows.slice(split)};
}

// Журнал строится по ходу обработки, в кабинете последнее событие идёт первым.
export function recentNotifications(order) {
  return timeline(order).reverse();
}

// При перемотке демо сохраняем прочтение оставшихся событий. Возврат на более
// ранний этап не создаёт уведомления о том, что подобрано меньше товаров.
export function notificationInbox() {
  let read;
  return {
    open(order) {
      read = {number:order.number, count:(order.originalInvoiceOrder ?? order).processedCount,
        invoice:order.invoice?.number, paid:order.paymentStatus==='paid', extra:extraEvents(order)};
    },
    unread(order) {
      if (!read || read.number !== order.number) return timeline(order).length;
      const previous = order.originalInvoiceOrder ?? order;
      read.count = Math.min(read.count, previous.processedCount);
      const extra = extraEvents(order);
      read.extra = Math.min(read.extra, extra);
      if (read.invoice !== order.invoice?.number) read.invoice = undefined;
      read.paid = read.paid && !!read.invoice && order.paymentStatus==='paid';
      return Number(previous.processedCount > read.count)
        + extra - read.extra
        + Number(!!order.invoice && order.invoice.number !== read.invoice)
        + Number(!!order.invoice && order.paymentStatus==='paid' && !read.paid);
    }
  };
}

function extraEvents(order) {
  return order.originalInvoiceOrder ? timeline(order).length - timeline(order.originalInvoiceOrder).length : 0;
}

// Не сохраняем контакты, сообщения или содержимое заявки. Без хранилища выбор действует до перезагрузки.
export function preference(number, getStorage = () => window.localStorage) {
  const key = `plazma-demo:${number}:channel`;
  let current = 'none';
  try {
    const stored = getStorage().getItem(key);
    if (channels.has(stored)) current = stored;
  } catch { /* Браузер может запретить чтение. */ }
  return {
    get value() { return current; },
    choose(value) {
      if (!channels.has(value)) throw new RangeError('Неизвестный канал');
      current = value;
      try {
        if (value === 'none') getStorage().removeItem(key);
        else getStorage().setItem(key, value);
        return true;
      } catch { return false; }
    },
  };
}
