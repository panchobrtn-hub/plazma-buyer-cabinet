// В демо события вычисляются из выбранного снимка. Будущие события не выдаём за состоявшиеся.
export const channels = new Map([
  ['none', 'Только в кабинете'], ['push', 'Push в приложении'], ['email', 'Электронная почта'],
  ['vk', 'ВКонтакте'], ['whatsapp', 'WhatsApp'], ['max', 'MAX'],
]);

export function timeline(order) {
  if (order.originalInvoiceOrder) {
    const log = timeline(order.originalInvoiceOrder);
    log.push(['9 позиций готовы к отгрузке','Все товары из оплаченного счёта готовы. Согласуйте получение с менеджером.','done']);
    log.push(['Подобрано 10 из 10','Тройник DN160/110 — 4 шт. по 500 ₽. Отгрузка через 3–4 рабочих дня после оплаты.','done']);
    log.push([`Выставлен дополнительный счёт № ${order.supplementInvoice.number}`,
      'К оплате 2 000 ₽ за тройники. Доставка согласуется отдельно. Первые девять позиций уже оплачены.','done']);
    if (order.supplementInvoice.paymentStatus==='paid') {
      log.push([`Счёт № ${order.supplementInvoice.number} оплачен`,
        'Получили 2 000 ₽ за тройники. Все 10 позиций оплачены. Готовим к отгрузке последнюю позицию.','done']);
    }
    if (order.stage==='completed') log.push(['Заказ получен','Вы получили все 10 позиций. Заказ завершён.','done']);
    return log;
  }
  const log = [['Заявка получена', `В списке ${order.totalCount} позиций. Сообщим, когда появятся предложения.`, 'done']];
  const partial = order.processedCount < order.totalCount;
  const pendingTee = order.invoice && order.processedCount === 9 && order.totalCount === 10;
  if (order.processedCount) {
    const detail = pendingTee ? 'По тройнику DN160/110 ждём цену и срок отгрузки.'
      : 'Сравните предложения со своим списком.' + (partial ? ' Подбор продолжается.' : '');
    log.push([`Подобрано ${order.processedCount} из ${order.totalCount}`,
      detail, partial ? 'partial' : 'done']);
  }
  if (order.invoice) {
    const positions = `${order.processedCount} ${order.processedCount===4?'позиции':'позиций'}`;
    log.push([`Выставлен счёт № ${order.invoice.number}`,
      `В него вошли ${positions}. Скачайте учебный PDF в карточке счёта.`, 'done']);
    if (order.paymentStatus === 'paid') {
      const pending = pendingTee ? ' Тройник ещё подбираем.' : partial ? ' Подбор остальных товаров продолжается.' : '';
      log.push([`Счёт № ${order.invoice.number} оплачен`,
        `Оплата получена за ${positions}. Готовим товары к отгрузке.${pending}`, 'done']);
    }
  }
  return log;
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
