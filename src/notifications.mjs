// В демо события вычисляются из выбранного снимка. Будущие события не выдаём за состоявшиеся.
export const channels = new Map([
  ['none', 'Только в кабинете'], ['push', 'Push в приложении'], ['email', 'Электронная почта'],
  ['vk', 'ВКонтакте'], ['whatsapp', 'WhatsApp'], ['max', 'MAX'],
]);

export function timeline(order) {
  const log = [['Заявка получена', `В списке ${order.totalCount} позиций. Проверьте реквизиты покупателя.`]];
  if (order.processedCount) {
    log.push([`Подобрано ${order.processedCount} из ${order.totalCount}`,
      order.invoice && order.processedCount===9 ? 'По тройнику DN160/110 ждём цену и срок отгрузки.' : 'Сравните предложения со своим списком. Подбор продолжается.']);
  }
  if (order.invoice) log.push([`Выставлен счёт № ${order.invoice.number}`,
    `В него вошли ${order.processedCount} ${order.processedCount===4?'позиции':'позиций'}. Скачайте учебный PDF в карточке счёта.`]);
  if (order.invoice && order.paymentStatus === 'paid') log.push(['Счёт оплачен',
    `Оплата получена за ${order.processedCount} позиций. Готовим товары к отгрузке. Тройник ещё подбираем.`]);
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
