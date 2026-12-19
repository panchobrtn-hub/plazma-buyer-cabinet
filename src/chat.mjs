import { checkoutQuote } from './delivery.mjs';

const money = value => (value / 100).toLocaleString('ru-RU') + ' ₽';
const initialQuestion = 'Уточнить по заказу';

function reason(item) {
  const why = item.pendingReason?.trim();
  const when = item.expectedReplyAt?.trim();
  if (!why && !when) return 'Причина задержки и срок ответа пока не указаны.';
  return [why || 'Причина задержки не указана.', when ? 'Ответ ожидается ' + when + '.' : 'Срок ответа не указан.'].join(' ');
}

function progress(order) {
  const waiting = order.items.filter(item => item.status === 'pending');
  const count = order.processedCount;
  const result = ['Подобрано ' + count + ' из ' + order.totalCount + ' позиций.'];
  if (order.stage === 'received') {
    result.push('Заявка получена. Подбор ещё не начался.');
  } else if (waiting.length === 1) {
    const item = waiting[0];
    result.push('В подборе 1 позиция — ' + item.clientName + ', ' + item.quantity + ' ' + item.unit +
      '\nУточняем цену и срок отгрузки. ' + reason(item));
  } else if (waiting.length > 1) {
    result.push('Ещё ' + waiting.length + ' позиций в подборе. По ним пока нет цены и срока отгрузки.');
    const details = waiting.filter(item => item.pendingReason || item.expectedReplyAt);
    if (!details.length) result.push(reason(waiting[0]));
    for (const item of details) result.push(item.clientName + ' — ' + reason(item));
  }
  if (order.paymentStatus === 'paid') result.push('Счёт оплачен. Готовим к отгрузке ' + count + ' позиций.');
  else if (order.invoice) result.push('В счёт вошли только подобранные товары.');
  else if (count) result.push('На подобранные товары можно запросить счёт.');
  return result.join('\n\n');
}

// Локальный бот использует всю заявку на выбранном этапе, независимо от фильтров таблицы.
export function orderReply(order, methodId, question) {
  const text = question.toLowerCase().replaceAll('ё','е');
  if (/подбор|подобр|причин|почему|задерж|ожида|тройник|без цены/.test(text)) return progress(order);
  if (/достав|получить товар|сдэк|самовывоз/.test(text)) {
    const quote = checkoutQuote(order, methodId);
    if (!quote) return 'Способ доставки можно выбрать, когда появятся подобранные товары.';
    const { method } = quote;
    return method.name + ' — ' + (method.feeKopecks ? money(method.feeKopecks) : 'бесплатно') +
      '. ' + (method.eta ? 'В пути ' + method.eta + ' после отгрузки.' : 'Забрать товары можно после уведомления о готовности.');
  }
  if (/отгруз|когда отправ/.test(text) && order.shippingGroups.length) {
    return order.shippingGroups.map(group => 'Позиции № ' + group.itemIds.join(', ') + ' — ' +
      (group.shippingEta?.replace('-', '–') || 'срок уточняется') + '.').join('\n') +
      (order.processedCount < order.totalCount ? '\nПо остальным товарам срок пока неизвестен.' : '');
  }
  if (/счет|оплат|сумм|стоимост|сколько платить/.test(text)) {
    if (!order.invoice) return 'Счёт пока не выставлен. ' + (order.processedCount
      ? 'Выберите доставку и нажмите «Запросить счёт».' : 'Дождитесь первых предложений.');
    const quote = checkoutQuote(order, methodId);
    return 'Счёт № ' + order.invoice.number + ' на ' + money(quote.amount) +
      (order.paymentStatus === 'paid' ? ' оплачен.' : ' пока не оплачен.') + ' Способ получения — ' + quote.method.name + '.';
  }
  if (/заказ|заявк|статус|когда|товар|срок|позиц/.test(text)) return progress(order);
  return 'Я могу уточнить статус подбора, сумму счёта, доставку и сроки отгрузки. Выберите тему ниже.';
}

export function openChat({ order, methodId, show, icon, history }) {
  show('Чат по заказу', `<small class="chat-info">Заявка № ${order.number} · Отвечает бот</small>
    <div id="chat-log" role="log" aria-label="Переписка по заказу" tabindex="0"></div>
    <div class="chat-topics">${['Что в подборе?', 'Счёт и оплата', 'Отгрузка', 'Доставка'].map(topic =>
      '<button type="button">' + topic + '</button>').join('')}</div>
    <form id="chat-form">
      <input id="manager-message" aria-label="Сообщение боту" maxlength="500" autocomplete="off" placeholder="Напишите вопрос">
      <button class="primary" id="send-message" aria-label="Отправить сообщение" title="Отправить">${icon('send')}</button>
    </form>
    <small class="chat-note">Демо. Сообщения остаются в этом окне и не отправляются продавцу.</small>`);
  const log = document.getElementById('chat-log');
  const input = document.getElementById('manager-message');
  const send = document.getElementById('send-message');
  function bubble(className, text) {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    log.append(el);
  }
  function render() {
    log.replaceChildren();
    bubble('bot-reply', 'Здравствуйте! Я помогу проверить, что уже подобрано, что вошло в счёт и когда ждать отгрузку.');
    for (const [question,answer] of history) {
      bubble('chat-question',question);
      bubble('bot-reply',answer);
    }
    log.scrollTop = log.scrollHeight;
  }
  function ask(text) {
    const question = text.trim();
    if (!question) return;
    history.push([question, orderReply(order,methodId,question)]);
    if (history.length > 12) history.shift();
    render();
    input.value = '';
    send.disabled = true;
  }
  input.value = history.length ? '' : initialQuestion;
  input.oninput = () => { send.disabled = !input.value.trim(); };
  input.oninput();
  document.getElementById('chat-form').onsubmit = event => {
    event.preventDefault();
    ask(input.value);
  };
  for (const button of document.querySelectorAll('.chat-topics button')) button.onclick = () => ask(button.textContent);
  render();
}
