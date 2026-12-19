// В демо события вычисляются из выбранного снимка. Будущие события не выдаём за состоявшиеся.
export const channels = new Map([
  ['none', 'Только в кабинете'], ['push', 'Push в приложении'], ['email', 'Электронная почта'],
  ['vk', 'ВКонтакте'], ['whatsapp', 'WhatsApp'], ['max', 'MAX'],
]);

export function timeline(order) {
  const log = [['Заявка получена', `В списке ${order.totalCount} позиций. Проверьте реквизиты покупателя.`, 'done']];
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
