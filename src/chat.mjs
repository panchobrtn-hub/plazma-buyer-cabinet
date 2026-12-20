import { checkoutQuote, invoiceDownloadLabel } from './delivery.mjs';

const money = value => (value / 100).toLocaleString('ru-RU') + ' ₽';
const initialQuestion = 'Уточнить по заказу';
const unknownDelay = 'Причина задержки и срок ответа пока не указаны.';
const separateDelivery = 'Доставка тройников в сумму не входит и согласуется отдельно.';

function reason(item) {
  const why = item.pendingReason?.trim();
  const when = item.expectedReplyAt?.trim();
  if (!why && !when) return unknownDelay;
  return [why || 'Причина задержки не указана.', when ? 'Ответ ожидается ' + when + '.' : 'Срок ответа не указан.'].join(' ');
}

function supplementSummary({proposal:item,supplementInvoice:invoice}) {
  if (invoice.paymentStatus==='paid') {
    return `Дополнительный счёт № ${invoice.number} на ${money(invoice.totalKopecks)} оплачен. Доставка учтена, доплаты нет.`;
  }
  return `Позиция № ${item.id} — ${item.clientName}, ${item.quantity} ${item.unit} × ${money(item.unitPriceKopecks)} = ${money(item.lineTotalKopecks)}. ` +
    `Дополнительный счёт № ${invoice.number} не оплачен. К оплате ${money(invoice.totalKopecks)}. ${separateDelivery}`;
}

function readyForShipment(order) {
  if (order.stage==='completed') return 'Заказ получен. Все 10 позиций оплачены и получены.';
  if (order.stage==='settled') return 'Заказ полностью оплачен. 9 позиций готовы к отгрузке. Готовим десятую позицию — 4 тройника.';
  return `Первые ${order.originalInvoiceOrder.processedCount} позиций оплачены и готовы к отгрузке.`;
}

function progress(order) {
  const waiting = order.items.filter(item => item.status === 'pending');
  const count = order.processedCount;
  const result = ['Подобрано ' + count + ' из ' + order.totalCount + ' позиций.'];
  if (order.supplementInvoice) {
    return [...result,readyForShipment(order),supplementSummary(order)].join('\n\n');
  }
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
  else if (count) result.push('На подобранные товары можно скачать промежуточный счёт.');
  return result.join('\n\n');
}

// Общая сводка нужна только для вопроса о состоянии заявки.
function topicReply(order, methodId, text) {
  const extra = order.proposal;
  if (extra && /^(что по тройнику|что с тройником|цена тройника|сколько стоит тройник|что с (10-й|десятой) позицией|(где |как |где можно )?(скачать )?(дополнительный|второй) счет)$/.test(text)) {
    if (order.supplementInvoice.paymentStatus==='paid') return supplementSummary(order) + '\n' + readyForShipment(order) + ' Оба PDF доступны в разделе оплаченных счетов.';
    return supplementSummary(order) + '\nВ карточке счёта нажмите «' + invoiceDownloadLabel(order) + '».';
  }
  if (text === initialQuestion.toLowerCase() ||
      /^(что в подборе|что (уже )?подобрано|что (с|со) (моим )?заказом|(какой )?статус( заказа| заявки)?|сколько (позиций )?подобрано|подбор товаров)$/.test(text)) {
    return progress(order);
  }
  // Одного упоминания темы недостаточно. Например, вопрос о смене адреса
  // нельзя закрыть сообщением о стоимости доставки.
  if (/^(доставка|сдэк|самовывоз|как получить товар|что с доставкой|сколько стоит доставка|стоимость доставки|(какой )?(способ|срок) доставки|когда (будет )?доставка)$/.test(text)) {
    const quote = checkoutQuote(order, methodId);
    if (!quote) return 'Способ доставки можно выбрать, когда появятся подобранные товары.';
    const { method } = quote;
    if (order.supplementInvoice?.paymentStatus==='paid') {
      return readyForShipment(order) + ' Способ получения первых 9 позиций — ' + method.name + '. Доставка по второму счёту учтена без доплаты.';
    }
    const pickup = extra ? 'Товары готовы к самовывозу. Согласуйте получение с менеджером.'
      : 'Забрать товары можно после уведомления о готовности.';
    const delivery = method.name + ' — ' + (method.feeKopecks ? money(method.feeKopecks) : 'бесплатно') +
      '. ' + (method.eta ? 'В пути ' + method.eta + ' после отгрузки.' : pickup);
    return extra ? `Способ получения ${order.originalInvoiceOrder.processedCount} оплаченных позиций зафиксирован. ${delivery} ${separateDelivery}` : delivery;
  }
  const shipping = /^(отгрузка|(какие )?сроки отгрузки|(какой )?срок отгрузки|когда (будет )?отгрузка|когда (отправите|отгрузите)( заказ| товар| товары)?)$/.test(text);
  if (shipping && order.stage === 'received') {
    return 'Заявка получена. Сроки отгрузки пока неизвестны. Покажем их после подбора товаров.';
  }
  if (extra && (shipping || /^((какой )?срок отгрузки тройника|когда (будет )?отгрузка тройника|когда (отправите|отгрузите) тройник)$/.test(text))) {
    if (order.supplementInvoice.paymentStatus==='paid') return readyForShipment(order);
    return readyForShipment(order) + ` Отгрузка тройников — через ${extra.shippingEta.replace('-', '–')} дополнительного счёта № ${order.supplementInvoice.number}.`;
  }
  if (shipping && order.shippingGroups.length) {
    return order.shippingGroups.map(group => 'Позиции № ' + group.itemIds.join(', ') + ' — ' +
      (group.shippingEta?.replace('-', '–') || 'срок уточняется') + '.').join('\n') +
      (order.processedCount < order.totalCount ? '\nПо остальным товарам срок пока неизвестен.' : '');
  }
  if (/^(счет( и оплата)?|оплата|что (со счетом|с оплатой)|статус оплаты|оплачен ли счет|счет оплачен|какая сумма( счета| заказа)?|сумма( счета| заказа)?|стоимость заказа|сколько (платить|к оплате|стоит заказ))$/.test(text)) {
    if (!order.invoice) return order.processedCount
      ? 'Счёт ещё не сформирован. Выберите доставку, нажмите «Скачать промежуточный счёт» и проверьте позиции перед скачиванием.'
      : 'Счёт пока не выставлен. Дождитесь первых предложений.';
    const quote = checkoutQuote(order, methodId);
    if (order.supplementInvoice?.paymentStatus==='paid') {
      return `Оба счёта оплачены на общую сумму ${money(quote.amount+order.supplementInvoice.totalKopecks)}. Счёт № ${order.invoice.number} — ${money(quote.amount)}. ` +
        supplementSummary(order) + ' Доплачивать не нужно.';
    }
    if (extra) {
      return `Счёт № ${order.invoice.number} за ${order.originalInvoiceOrder.processedCount} позиций на ${money(quote.amount)} оплачен. ` +
        `Товары готовы к отгрузке. Способ получения — ${quote.method.name}.\n\n${supplementSummary(order)}\n\nВсего за товары без доставки — ${money(order.totalKopecks)}.`;
    }
    return 'Счёт № ' + order.invoice.number + ' на ' + money(quote.amount) +
      (order.paymentStatus === 'paid' ? ' оплачен. Сейчас доплачивать не нужно.' : ' пока не оплачен.') + ' Способ получения — ' + quote.method.name + '.';
  }
  return null;
}

function supportNotice() {
  return {
    supportNotice: true,
    answer: 'Чат поддержки не входит в обязательную часть ТЗ. Для рабочей версии потребуется детально проработать ответы бота и подключение менеджера.'
  };
}

export function chatTurn(order, methodId, question, awaitingChoice = false, managerOffered = awaitingChoice) {
  const text = question.trim().toLowerCase().replaceAll('ё','е').replace(/[.!?…]+$/u,'').trim().replace(/\s+/g,' ');
  if (text === 'позвать менеджера' || (awaitingChoice && /^(да|да,? позовите|позовите)$/.test(text))) {
    return {answer: 'Демо. В рабочем кабинете менеджер увидит ваш вопрос по заявке № ' + order.number +
      ' и сможет ответить здесь. Запрос не отправлен.'};
  }
  if (awaitingChoice && /^(нет(,? подожду)?|подожду)$/.test(text)) {
    return {answer: 'Хорошо, менеджера не вызываем. Вы можете вернуться к вопросу в любой момент.'};
  }
  const answer = topicReply(order,methodId,text);
  if (answer) return {answer};
  if (managerOffered) return supportNotice();
  const waiting = order.items.filter(item => item.status === 'pending');
  const known = waiting.filter(item => item.pendingReason?.trim() || item.expectedReplyAt?.trim());
  const details = known.length
    ? known.map(item => (waiting.length > 1 ? item.clientName + ' — ' : '') + reason(item)).join('\n')
    : order.stage === 'received' || order.proposal ? 'У меня нет точного ответа на этот вопрос.' : unknownDelay;
  return {answer: details + '\n\nПозвать менеджера?', offerManager: true};
}

export function orderReply(order, methodId, question) {
  return chatTurn(order, methodId, question).answer;
}

export function openChat({ order, methodId, show, icon, history }) {
  show('Чат по заказу', `<small class="chat-info">Заявка № ${order.number} · Отвечает бот</small>
    <div id="chat-log" role="log" aria-label="Переписка по заказу" tabindex="0"></div>
    <div class="manager-choice" role="group" aria-label="Позвать менеджера?" hidden>
      <button type="button" class="primary" id="invite-manager">Да</button>
      <button type="button" id="wait-manager">Нет, подожду</button>
    </div>
    <div class="chat-topics">${['Какой статус заявки?', 'Счёт и оплата', 'Отгрузка', 'Доставка'].map(topic =>
      '<button type="button" data-topic>' + topic + '</button>').join('')}
      <button type="button" id="call-manager">Позвать менеджера</button></div>
    <form id="chat-form">
      <input id="manager-message" aria-label="Сообщение боту" maxlength="500" autocomplete="off" placeholder="Напишите вопрос">
      <button class="primary" id="send-message" aria-label="Отправить сообщение" title="Отправить">${icon('send')}</button>
    </form>
    <small class="chat-note">Демо. Сообщения остаются в этом окне и не отправляются продавцу.</small>`);
  const log = document.getElementById('chat-log');
  const input = document.getElementById('manager-message');
  const send = document.getElementById('send-message');
  const choices = document.querySelector('.manager-choice');
  const topics = document.querySelector('.chat-topics');
  function bubble(className, text) {
    const el = document.createElement('div');
    el.className = className;
    el.textContent = text;
    log.append(el);
    return el;
  }
  function render() {
    log.replaceChildren();
    bubble('bot-reply', 'Здравствуйте! Я помогу проверить, что уже подобрано, что вошло в счёт и когда ждать отгрузку.');
    for (const {question,answer,supportNotice} of history) {
      bubble('chat-question',question);
      const reply = bubble('bot-reply',answer);
      if (supportNotice) {
        reply.classList.add('support-notice','developer-comment');
        const label = document.createElement('span');
        label.className = 'developer-label';
        label.textContent = 'Комментарий разработчика';
        const heading = document.createElement('strong');
        heading.textContent = 'Данный раздел детально не прорабатывался';
        reply.prepend(label,heading);
      }
    }
    const offered = Boolean(history.at(-1)?.offerManager);
    choices.hidden = !offered;
    topics.hidden = offered;
    log.scrollTop = log.scrollHeight;
  }
  function ask(text, topic = false) {
    const question = text.trim();
    if (!question) return;
    const previous = history.at(-1);
    const repeated = topic && previous?.topic && previous.question === question;
    const managerOffered = history.some(item=>item.offerManager || (item.supportNotice && !item.topic));
    const turn = repeated ? supportNotice() : chatTurn(order,methodId,question,previous?.offerManager,managerOffered);
    history.push({question,topic,...turn});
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
  for (const button of topics.querySelectorAll('button')) {
    button.onclick = () => ask(button.textContent,button.hasAttribute('data-topic'));
  }
  for (const button of choices.querySelectorAll('button')) button.onclick = () => {
    if (!choices.hidden) ask(button.textContent);
  };
  render();
}
