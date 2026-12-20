import { channels, preference, notificationSections, notificationInbox } from './notifications.mjs';
import { paginate, pageNumbers } from './pagination.mjs';
import { normalize, attachCompletion } from './search.mjs';
import { methods, checkoutQuote, selectedDelivery, invoiceDownloadLabel, positionLabel, paidDemo, matchedDemo, settledDemo } from './delivery.mjs';
import { prepareInvoicePrint } from './invoice-print.mjs';
import { createOrderHistory } from './history.mjs';
import { openChat } from './chat.mjs';
import { createRequestImport } from './request.mjs';

const route = './api/orders/853933';
const alerts = preference('853933');
const inbox = notificationInbox();
const delivery = selectedDelivery('853933');
const chatHistory = [];
let installPrompt;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  installPrompt = e;
  const button = document.getElementById('install');
  if (button) button.hidden=false;
});

const $ = id => document.getElementById(id);
const suggest = attachCompletion($('query'), $('completion'));
const compactSearch = matchMedia('(max-width: 460px)');
function searchHint() {
  $('query').placeholder = compactSearch.matches ? 'Поиск товара' : 'Название или артикул';
}
compactSearch.addEventListener('change', searchHint);
searchHint();
const symbols = {
  plus: 'M12 4v16M4 12h16',
  upload: 'M3 16v3a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-3M12 15V3m-5 5 5-5 5 5',
  chat: 'M20 16a3 3 0 0 1-3 3H9l-5 3V6a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3ZM8 9h8m-8 4h5',
  send: 'M21 3 3 10l7 4 4 7 7-18Zm-11 11L21 3',
  info: 'M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0ZM12 11v5m0-9v.5',
  bell: 'M18 9a6 6 0 1 0-12 0c0 5-2 6-3 8h18c-1-2-3-3-3-8ZM10 20a2.5 2.5 0 0 0 4 0M12 2v1',
  store: 'M3 11v10h18V11M5 3h14l3 5a3.3 3.3 0 0 1-6.67 0 3.33 3.33 0 0 1-6.66 0A3.3 3.3 0 0 1 2 8l3-5ZM9 21v-6h6v6',
  search: 'M18 10.7a7.3 7.3 0 1 1-14.6 0 7.3 7.3 0 0 1 14.6 0ZM16 16l5 5',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  orders: 'M4.5 7h15L21 21H3L4.5 7ZM8 9V6a4 4 0 0 1 8 0v3m-7 5 2 2 4-4',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3m-12-3h12v7H6ZM17 11h1',
  share: 'M8 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM22 5a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM22 19a3 3 0 1 1-6 0 3 3 0 1 1 6 0ZM8 10.5l8-4m-8 7 8 4',
  box: 'm3 7 9-5 9 5v10l-9 5-9-5V7Zm0 0 9 5 9-5m-9 5v10M7.5 4.5l9 5V14',
  truck: 'M2 17V5h13v12H8m7-9h4l3 5v4h-2m-5 0h1M4 17H2m6 0a2 2 0 1 0-4 0 2 2 0 1 0 4 0Zm12 0a2 2 0 1 0-4 0 2 2 0 1 0 4 0Z',
  doc: 'M5 3h9l5 5v13H5ZM14 3v6h5M9 13h6M9 17h4',
  next: 'm9 6 6 6-6 6', down: 'm6 9 6 6 6-6', up: 'm5 12 7-7 7 7m-7-6v14',
  close: 'M6 6l12 12M6 18 18 6', check: 'm5 12 4.5 4.5L19 7',
  clock: 'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 1 1 19 0ZM12 7v5l3 2',
  download: 'M12 3v12m-5-5 5 5 5-5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4',
};
const icon = name => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="${symbols[name]}"/></svg>`;
document.querySelectorAll('[data-icon]').forEach(el => { el.innerHTML = icon(el.dataset.icon); });

const safe = value => String(value).replace(/[&<>"']/g, c => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[c]);
const number = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2});
const price = k => number.format(k / 100) + ' ₽';
const deliveryPrice = method => method.feeKopecks ? price(method.feeKopecks) : 'Бесплатно';
const qty = item => `${item.quantity} ${safe(item.unit)}`;
const term = group => group.shippingEta?.replace(' после оплаты', '').replace('-', '–') || 'Уточняется';
const picture = ({id}) => `<img src="./items/${id}.svg" width="64" height="64" alt="">`;
const stages = [
  ['received', 'Заявка получена', 'Список передан поставщику, цен пока нет'],
  ['partial', 'Подбор товаров · 9 из 10', 'Промежуточный счёт готов, по десятой позиции ждём цену'],
  ['paid', 'Счёт оплачен', 'Готовим к отгрузке 9 позиций, по десятой ждём цену'],
  ['matched', 'Подобраны все 10 позиций', 'Девять готовы к отгрузке, цена тройников известна'],
  ['settled', 'Заказ полностью оплачен', 'Оплачены оба счёта. Готовим к отгрузке последнюю позицию'],
  ['completed', 'Заказ получен', 'Все 10 позиций получены. Заказ завершён'],
];
let view;
let loadingStage = false;
let filter = 'all';
let pageIndex = 0;
let printState;
const dialog = $('detail');

function show(title, html) {
  $('dialog-title').textContent = title;
  $('content').innerHTML = html;
  $('content').querySelectorAll('.hint-anchor').forEach(attachHint);
  if (!dialog.open) dialog.showModal();
  else $('close').focus();
  dialog.scrollTop = 0;
}
function pairs(data) {
  return '<dl>' + data.map(([key, value]) => `<div><dt>${key}</dt><dd>${safe(value)}</dd></div>`).join('') + '</dl>';
}
function details() {
  const p = view.payer;
  show('Реквизиты покупателя', `<h3>${safe(p.name)}</h3>${pairs([
    ['ИНН',p.inn],['КПП',p.kpp],['Адрес',p.address],['Эл. почта',p.email]
  ])}<p class="note">${safe(p.note)}</p>`);
}
function updateNewsIndicator() {
  const hasUnread = inbox.unread(view) > 0;
  $('news-count').hidden = !hasUnread;
  $('news').setAttribute('aria-label',hasUnread ? 'Уведомления по заявке. Есть новые сообщения' : 'Уведомления по заявке');
}
function notifications() {
  const {fresh,seen} = notificationSections(view,inbox.unread(view));
  const list = (rows,label) => `<ol aria-label="${label}">${rows.map(([title,body,status]) =>
    `<li data-status="${status}"><span class="sr">${status==='partial'?'Этап выполнен частично.':'Этап выполнен.'}</span>
      <b>${safe(title)}</b><small>${safe(body)}</small></li>`).join('')}</ol>`;
  const only = alerts.value === 'none';
  const pending = view.invoice && view.processedCount === view.totalCount - 1;
  const installable = !window.matchMedia('(display-mode: standalone)').matches;
  show('Уведомления', `<small>Заявка № ${safe(view.number)} · В кабинете</small>
    <div class="updates">
      ${fresh.length ? list(fresh,'Новые') : ''}
      ${seen.length ? `<h3 class="viewed-divider">Просмотренные</h3>${list(seen,'Просмотренные')}` : ''}
    </div>
    <label class="channel" for="channel">Куда ещё сообщать об изменениях?</label>
    <select id="channel">${Array.from(channels, ([key,label]) =>
      `<option value="${key}" ${alerts.value===key?'selected':''}>${label}</option>`).join('')}</select>
    <small id="saved" role="status"></small>
    <div class="sample"><small id="example-label"></small><span id="example-text"></span></div>
    <small>Демо. Выбор действует в этом браузере. Сообщения за пределы кабинета не отправляются.</small>
    ${installable ? `<details class="install-help">
      <summary>Как установить кабинет на телефон?</summary>
      <p>Если браузер поддерживает установку, откройте его меню и выберите «Установить приложение» или «На экран Домой». Для просмотра достаточно ссылки.</p>
      <button class="demo" id="install" ${installPrompt?'':'hidden'}>Установить приложение</button>
    </details>` : ''}`);
  function preview(internal) {
    const completed = view.stage==='completed';
    $('example-label').textContent=(completed ? 'Пример итогового сообщения · ' : 'Пример следующего сообщения · ')+(internal?'В кабинете':channels.get(alerts.value));
    $('example-text').textContent=internal
      ? (completed ? 'Заказ получен. Спасибо за покупку!'
        : view.stage==='settled' ? 'Все 10 позиций готовы к отгрузке.'
        : view.supplementInvoice ? 'Согласован способ доставки тройников. Проверьте условия в кабинете.'
        : pending ? 'Тройник DN160/110 подобран. Проверьте цену и срок отгрузки.' : 'Есть новые предложения. Сравните их со своим списком.')
      : completed ? 'Заказ завершён. Документы доступны в кабинете.' : 'Ваша заявка обновилась. Откройте кабинет, чтобы проверить изменения.';
  }
  inbox.open(view);
  updateNewsIndicator();
  preview(only);
  $('channel').onchange=e=>{
    const saved=alerts.choose(e.target.value);
    preview(alerts.value==='none');
    $('saved').textContent=saved ? (alerts.value==='none' ? 'Дополнительный канал отключён.' : 'Выбор сохранён.') : 'Выбор действует до перезагрузки страницы.';
  };
  if ($('install')) $('install').onclick=async e=>{
    if (!installPrompt) return;
    const action = installPrompt;
    installPrompt=null;
    e.currentTarget.hidden=true;
    try { await action.prompt(); } catch { /* Остаётся инструкция по установке из меню. */ }
  };
}
function shipping() {
  if (view.proposal) {
    show('Готовность к отгрузке',`<p>Позиции № 1–9 из оплаченного счёта готовы к отгрузке. Способ получения — ${safe(checkoutQuote(view,delivery.id).method.name)}.</p>
      <p class="note">Позиция № 10 · Тройник DN160/110. Отгрузка через ${safe(term(view.proposal))} после оплаты отдельного счёта. Доставка этой позиции пока не рассчитана.</p>`);
    return;
  }
  show('Отгрузка после оплаты', `<p>Сроки отгрузки указаны в рабочих днях после оплаты для каждой группы товаров.</p>
    <dl class="shipping-summary">${view.shippingGroups.map(group=>`<div>
      <dt>${safe(term(group))}<small>Позиции № ${group.itemIds.join(', ')}</small></dt>
      <dd>${price(group.totalKopecks)}</dd></div>`).join('')}</dl>
    <p class="note">${view.processedCount === 9 ? 'Тройник DN160/110 пока подбираем. Его срок отгрузки ещё неизвестен.' : 'По остальным позициям срок отгрузки уточняется.'}</p>`);
}
function demo() {
  show('Этапы заявки', `<p>Выберите момент обработки учебной заявки. Данные поставщика при этом не меняются.</p>
    ${stages.map(([id,title,desc]) => `<button class="choice" data-stage="${id}" aria-pressed="${view.stage === id}">
    <span><b>${title}</b><small>${desc}</small></span>${icon(view.stage === id ? 'check' : 'next')}</button>`).join('')}
    ${view.stage==='partial' ? `<a id="original" class="text-link" href="${route}/invoice.pdf" download="DEMO-853933.pdf">${icon('download')}Исходный PDF без доставки</a>` : ''}`);
}

function chooseDelivery() {
  show('Способ доставки', `<p>Москва · Одна отправка для ${view.processedCount} подобранных позиций. Срок доставки отсчитывается после отгрузки.</p>
    ${methods.map(method => `<button class="choice delivery-choice" data-delivery="${method.id}" aria-pressed="${delivery.id === method.id}">
      <span><b>${method.name}</b><small>${method.eta || 'После готовности товаров'}</small></span>
      <strong>${deliveryPrice(method)}</strong>
    </button>`).join('')}
    <p class="note">Учебные тарифы. Доставка входит в итоговую сумму отдельной строкой. Заявка на доставку не отправляется.</p>`);
  $('content').querySelectorAll('[data-delivery]').forEach(button => {
    button.onclick = () => {
      const saved = delivery.choose(button.dataset.delivery);
      chatHistory.length = 0;
      dialog.close();
      overview();
      $('delivery').focus({preventScroll:true});
      const quote = checkoutQuote(view,delivery.id);
      $('live').textContent = `${quote.method.name}. Итого ${price(quote.amount)}.` +
        (saved ? '' : ' Выбор действует до перезагрузки страницы.');
    };
  });
}

async function shareInvoice() {
  // Ссылка указывает на конкретный учебный PDF, даже если у получателя выбран другой способ.
  const url = document.querySelector('.invoice .download').href;
  const { method, amount } = checkoutQuote(view,delivery.id);
  const title = view.supplementInvoice
    ? `Дополнительный учебный счёт № ${view.supplementInvoice.number} · ${price(view.supplementInvoice.totalKopecks)}`
    : `Учебный счёт № ${view.invoice.number} · ${method.name} · ${price(amount)}`;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({title, url});
      return;
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
  }
  show('Поделиться счётом', `<p>${safe(title)}</p>
    <label class="link-label" for="share-url">Ссылка на PDF</label>
    <input id="share-url" readonly type="url" value="${safe(url)}">
    <button class="primary" id="copy-url">Скопировать ссылку</button>
    <small id="copy-result" role="status"></small>`);
  const field = $('share-url');
  const message = $('copy-result');
  field.onclick = () => field.select();
  $('copy-url').onclick = async () => {
    try {
      await navigator.clipboard.writeText(url);
      message.textContent = 'Ссылка на счёт скопирована.';
    } catch {
      field.focus();
      field.select();
      message.textContent = 'Скопируйте выделенную ссылку вручную.';
    }
  };
}
function showItem(item) {
  const matched = item.status === 'matched';
  show(`Позиция № ${item.id}`, `<div class="product">${picture(item)}
    <div><small>Вы запросили</small><h3>${safe(item.clientName)}</h3><p>${qty(item)}</p></div></div>
    ${matched ? `<small>Предложение поставщика</small><h3>${safe(item.supplierName)}</h3>
      ${pairs([['Артикул',item.supplierSku],['Цена за штуку',price(item.unitPriceKopecks)],
        ['Сумма',price(item.lineTotalKopecks)],['Отгрузка',item.shippingEta?.replace('-', '–') || 'Срок уточняется']])}`
      : `<h3>${view.stage === 'received' ? 'Ожидает подбора' : 'Подбираем товар'}</h3>
        <p>Когда поставщик подтвердит товар, здесь появятся цена и срок отгрузки. Сейчас эта позиция ${view.invoice ? 'не входит в счёт' : 'не учтена в сумме'}.</p>`}
      ${!matched ? `<button id="item-alert" class="text-link">${icon('bell')}Настроить уведомления</button>` : ''}
      ${item.separateOffer ? `<p class="note">Дополнительный счёт № ${safe(view.supplementInvoice.number)} ${view.supplementInvoice.paymentStatus==='paid' ? 'оплачен. Доставка учтена, доплаты нет.' : 'выставлен только за тройники. Доставка согласуется отдельно.'} Учебный документ, не для оплаты.</p>` : ''}
      ${!matched && view.invoice && view.processedCount===9 ? simulator() : ''}
      <p class="note">Изображение схематичное. Сверяйте размеры и характеристики по названию.</p>`);
  if (!matched) $('item-alert').onclick=notifications;
}

function simulator() {
  return `<details class="estimate">
    <summary>Демо · Как изменится сумма?</summary>
    <p>Допустим, поставщик сообщил цену. Проверьте расчёт для четырёх штук без изменения счёта.</p>
    <form id="estimate">
      <label for="amount">Примерная цена за штуку, руб.</label>
      <div><input id="amount" inputmode="decimal" maxlength="13" required autocomplete="off" placeholder="Введите цену">
      <button class="primary" type="submit">Рассчитать</button></div>
      <output id="estimate-result" aria-live="polite"></output>
    </form>
  </details>`;
}

$('content').addEventListener('input',e=>{
  if (e.target.id==='amount') $('estimate-result').replaceChildren();
});
$('content').addEventListener('submit',async e=>{
  if (e.target.id!=='estimate') return;
  e.preventDefault();
  const output=$('estimate-result');
  const field=$('amount');
  const raw=field.value.trim();
  const [rub,kopecks='']=raw.split(/[,.]/);
  const unitPriceKopecks=Number(rub)*100+Number(kopecks.padEnd(2,'0'));
  if (!/^\d{1,10}([,.]\d{1,2})?$/.test(raw) || unitPriceKopecks < 1) {
    output.textContent='Укажите положительную цену в рублях с точностью до копейки.';
    return;
  }
  const button=e.target.querySelector('button');
  button.disabled=true;
  output.textContent='Рассчитываем…';
  try {
    const res=await fetch(route+'/supplement',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({unitPriceKopecks}),signal:AbortSignal.timeout(10000)});
    if (!res.ok) throw new Error('calculation');
    const data=await res.json();
    if (field.value.trim() !== raw) return;
    const quote = checkoutQuote(view, delivery.id);
    output.innerHTML=`<b>Отдельно за 4 шт. — ${price(data.proposal.amount)}</b>
      При согласии общая стоимость заявки составит ${price(data.combinedKopecks + quote.method.feeKopecks)}.
      Первый счёт на ${price(quote.amount)} останется без изменений. Дополнительная доставка не учтена.`;
  } catch {
    output.textContent='Сервер не ответил. Повторите расчёт.';
  } finally { button.disabled=false; }
});

function progress() {
  const first = view.stage === 'received';
  const matched = view.processedCount === view.totalCount;
  const balanceDue = view.supplementInvoice?.paymentStatus === 'unpaid';
  const firstPaid = view.paymentStatus === 'paid';
  const settled = view.supplementInvoice?.paymentStatus === 'paid';
  const payment = settled ? 'Оплачено полностью' : balanceDue ? 'Часть товаров не оплачена' : firstPaid ? 'Частично оплачено' : '';
  const steps = [
    {text:'Заявка принята', done:true, current:first},
    {text:matched ? 'Товары подобраны' : first ? 'Подбор товаров' : 'Идет\nподбор товаров',
      done:matched, current:!first && !matched},
    {text:'Оплата', done:firstPaid && !balanceDue, current:balanceDue, due:balanceDue,
      warn:firstPaid && !matched, note:payment},
    {text:'Отгрузка', current:settled, ready:!!view.proposal,
      note:settled ? 'Готовим к отгрузке' : view.proposal ? 'Часть товаров готова к отгрузке' : ''}
  ];
  const warning = `<span class="hint-anchor payment-warning">
    <button type="button" aria-label="Почему оплачена только часть товаров" aria-describedby="payment-hint">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M10.4 3.8a1.85 1.85 0 0 1 3.2 0L22.2 19a1.8 1.8 0 0 1-1.6 2.7H3.4A1.8 1.8 0 0 1 1.8 19Z" fill="var(--notice-yellow)" stroke="currentColor" stroke-width="1.4"/>
        <path d="M12 9v5" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"/>
        <circle cx="12" cy="17.6" r="1.35" fill="currentColor"/>
      </svg>
    </button>
    <span id="payment-hint" role="tooltip" hidden>Не все товары из заявки подобраны.</span>
  </span>`;
  return `<ol class="steps" aria-label="Ход обработки">${steps.map(({text, done, current, due, ready, warn, note}) =>
    `<li class="${done ? 'done' : due ? 'balance-due' : ready ? 'ready' : current ? 'current' : ''}" ${current?'aria-current="step"':''}>
      <span class="dot">${done ? icon('check') : ''}</span>${warn ? warning : ''}
      <span class="step-text">${text}</span>
      ${note ? `<span class="step-note">${note}</span>` : ''}
    </li>`).join('')}</ol>`;
}
function settledOverview() {
  const completed = view.stage === 'completed';
  const quote = checkoutQuote(view,delivery.id);
  const extra = view.supplementInvoice;
  const extraLabel = positionLabel(view.items.filter(item=>item.separateOffer).length);
  const receipt = (id,label,number,file,amount) => `<div class="settled-invoice">
    <div><span>${safe(label)}</span><b>${price(amount)}</b></div>
    <a id="${id}" class="receipt download" href="./${safe(file)}" download="${safe(file)}">${icon('download')}Счёт № ${safe(number)} · PDF</a>
  </div>`;
  const status = completed ? `<div class="order-complete">
    <div><h2>Заказ получен</h2>
      <p class="next-action">Вы получили все ${view.totalCount} позиций. Спасибо за покупку!</p></div>
    <svg class="completion-check" viewBox="0 0 100 100" aria-hidden="true">
      <path d="M8 51 36 79 92 21" fill="none" stroke="currentColor" stroke-width="13" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>
  </div>` : `<div><h2>Заказ полностью оплачен</h2>
    <p class="next-action">9 позиций готовы к отгрузке. Готовим ещё 1 позицию — 4 тройника. Сообщим о готовности.</p></div>
    ${progress()}`;
  $('overview').innerHTML = `<section class="status-panel" aria-label="Обработка заявки">
    ${status}
    <div class="terms">${icon('box')}<span>Все 10 позиций без доставки <b>${price(view.totalKopecks)}</b></span></div>
    <div class="delivery" id="delivery">${icon('truck')}<span>Получение 9 позиций <b>${safe(quote.method.name)}</b>
      <span class="arrival">Доставка по второму счёту без доплаты</span></span></div>
  </section>
  <section class="invoice" aria-label="Оплаченные счета">
    <div class="invoice-title">Оба счёта <span class="tag paid">${icon('check')}Оплачены</span></div>
    <div class="total bill-total"><span>Оплачено</span> ${price(quote.amount+extra.totalKopecks)}</div>
    ${receipt('paid-invoice',quote.method.feeKopecks ? '9 позиций и доставка' : '9 позиций',view.invoice.number,'invoice-'+quote.variant+'.pdf',quote.amount)}
    ${receipt('paid-supplement',extraLabel+' (доставка учтена)',extra.number,extra.filename,extra.totalKopecks)}
    <small>Учебные документы, не для оплаты</small>
  </section>`;
}
function overview() {
  if (view.supplementInvoice?.paymentStatus === 'paid') return settledOverview();
  const {stage, processedCount, totalCount, totalKopecks, invoice, supplementInvoice} = view;
  const paid = view.paymentStatus === 'paid';
  const pending = view.items.filter(item => item.status === 'pending');
  const first = stage === 'received';
  const label = first ? 'Заявка получена' : `Подобрано ${processedCount} из ${totalCount} позиций`;
  const next = view.proposal
    ? `<button class="offer-card new-offer" data-item="10">
      ${picture(view.proposal)}<span><b>Новое предложение · учебная цена</b>
      Тройник DN160/110 · 4 шт. × ${price(view.proposal.unitPriceKopecks)} = ${price(view.proposal.lineTotalKopecks)}
      <small>Отгрузка через ${safe(term(view.proposal))} после оплаты</small></span>${icon('next')}</button>`
    : invoice && pending.length===1
    ? `<button class="offer-card pending" data-item="${pending[0].id}">
         ${picture(pending[0])}<span><b>Ещё подбираем</b>
         ${safe(pending[0].clientName)} · ${qty(pending[0])}</span>${icon('next')}</button>`
    : invoice && !pending.length ? '<p class="hint">Все товары вошли в счёт. Проверьте состав и реквизиты.</p>'
    : `<p class="hint">${first ? 'Дальше подберем товары и уточним цены, ожидайте, пожалуйста.' :
        'Сравните предложения. Уточняем цены и сроки по остальным позициям.'}</p>`;
  const amount = processedCount ? price(totalKopecks) : 'Цены уточняются';
  const quote = checkoutQuote(view,delivery.id);
  const deliveryInfo = quote ? `${icon('truck')}<span>${supplementInvoice ? 'Получение 9 позиций' : 'Способ доставки'} <b>${quote.method.name}</b>${quote.method.eta ?
    `<span class="arrival">${quote.method.eta} после отгрузки</span>` : ''}</span>` : '';
  const action = supplementInvoice ? '9 оплаченных позиций готовы к отгрузке. Скачайте дополнительный счёт на тройники.' :
    paid ? 'Готовим к отгрузке 9 оплаченных позиций. Сообщим, когда появится цена остальных позиций.' :
    'Подобрали 9 из 10 позиций. Выставили счет. <span>1 позиция еще подбирается.</span>';
  const waitingAfterPayment = paid && !supplementInvoice && pending.length === 1;
  const note = 'Тройник DN160/110 не входит в счёт. После подбора сумма заявки может измениться.';
  const primaryInvoice = supplementInvoice ?? invoice;
  const downloadPath = supplementInvoice?.filename ?? (quote && `invoice-${quote.variant}.pdf`);
  const downloadName = supplementInvoice ? supplementInvoice.number + '.pdf' : invoice && `${invoice.number}-${quote.variant}.pdf`;
  const totals = supplementInvoice ? `<div class="bill-lines">
      <div><span>Тройник DN160/110</span><b>${qty(view.proposal)} × ${price(view.proposal.unitPriceKopecks)}</b></div>
      <div><span>Доставка</span><span>Согласуется отдельно</span></div>
    </div>
    <div class="total bill-total"><span>К оплате</span> ${price(supplementInvoice.totalKopecks)}</div>`
    : quote ? `<div class="bill-lines">
      <div><span>Товары · ${processedCount} позиций</span><b>${price(quote.goods)}</b></div>
      <div><span>Доставка</span><b id="delivery-cost">${deliveryPrice(quote.method)}</b></div>
    </div>
    <div class="total bill-total"><span>${paid ? 'Оплачено' : 'Итого'}</span> ${price(quote.amount)}</div>` : '';
  $('overview').innerHTML = `<section class="status-panel" aria-label="Обработка заявки">
      <div><h2>${label}</h2>${invoice && (pending.length===1 || view.proposal) ? `<p class="next-action">${action}</p>` : ''}</div>
      ${progress()}${next}
      ${view.proposal ? `<button class="terms" id="terms" aria-haspopup="dialog">${icon('box')}
        <span>Все 10 позиций без доставки <b>${amount}</b></span>${icon('info')}</button>`
        : processedCount ? `<button class="terms" id="terms" aria-haspopup="dialog">${icon('box')}
        <span>Отгрузка после оплаты <b>${view.shippingGroups.map(group=>
          `<span>${group.count} поз. за ${safe(term(group).replace(' рабочих ', ' раб. '))}</span>`).join('')}</b></span>
        ${icon('info')}</button>` : ''}
      ${paid ? `<div class="delivery" id="delivery">${deliveryInfo}</div>` :
        quote ? `<button class="delivery" id="delivery" aria-haspopup="dialog">${deliveryInfo}
        <span class="change">Изменить ${icon('next')}</span></button>` : ''}</section>
    <section class="invoice" aria-label="Сумма и оплата">
    ${invoice ? `<div class="invoice-title">Счёт № ${safe(primaryInvoice.number)} ${paid && !supplementInvoice ?
      `<span class="tag paid">${icon('check')}Оплачен</span>` : '<span class="tag">Не оплачен</span>'}</div>
      ${totals}
      ${waitingAfterPayment
        ? '<div class="payment-wait" role="status">Пока что оплачивать нечего, ожидаем подбор 1 позиции</div>'
        : pending.length ? `<p>${note}</p>` : ''}
      <a class="${waitingAfterPayment ? 'receipt' : 'primary'} download" href="./${safe(downloadPath)}" download="${safe(downloadName)}">${icon('download')}<span>${invoiceDownloadLabel(view)}</span><span class="file-type">PDF</span></a>
      ${waitingAfterPayment ? '' : `<div class="invoice-actions">
        <button id="print-invoice" aria-label="Распечатать счёт">${icon('print')}Распечатать</button>
        <button id="share-invoice" aria-label="Поделиться счётом">${icon('share')}Поделиться</button>
      </div>`}
      ${supplementInvoice ? `<div class="settled-invoice">
        <div>Оплачено за 9 позиций <b>${price(quote.amount)}</b></div>
        <a id="paid-invoice" href="./invoice-${quote.variant}.pdf" download="${safe(invoice.number)}-${quote.variant}.pdf">${icon('download')}Счёт № ${safe(invoice.number)} · PDF</a>
      </div>` : ''}
      <small>Учебный документ, не для оплаты</small>`
      : `<div class="invoice-title">Стоимость заявки</div>
        <div class="total">${amount}</div><p>Сумма появится после подбора товаров.</p>
        <div class="no-invoice">${icon('doc')}Счёт пока не выставлен</div>`}
    </section>`;
  const warning = $('overview').querySelector('.payment-warning');
  if (warning) attachHint(warning);
  if ($('terms')) $('terms').onclick=shipping;
  if (quote && !paid) $('delivery').onclick = chooseDelivery;
  if (invoice && !waitingAfterPayment) {
    $('share-invoice').onclick = shareInvoice;
    $('print-invoice').onclick = () => {
      prepareInvoicePrint(view, quote);
      document.body.classList.add('print-invoice');
      try { window.print(); }
      catch { finishInvoicePrint(); $('live').textContent = 'Печать недоступна. Скачайте PDF счёта.'; }
    };
  }
}

function state(snapshot) {
  view = snapshot;
  const addItems = $('add-items');
  addItems.disabled = view.stage==='settled' || view.stage==='completed';
  addItems.closest('.hint-anchor').hidden = addItems.disabled;
  $('add-items-hint').hidden = true;
  chatHistory.length = 0;
  $('title').textContent = 'Заявка № ' + view.number;
  $('buyer-name').textContent = view.payer.name;
  $('news').disabled=false;
  updateNewsIndicator();
  $('orders').disabled=false;
  $('eta').replaceChildren(new Option(view.stage==='settled' ? 'Все статусы отгрузки' : 'Все сроки отгрузки',''));
  $('eta').setAttribute('aria-label',view.proposal ? 'Статус и срок отгрузки' : 'Срок отгрузки после оплаты');
  view.shippingGroups.forEach((group,i) => $('eta').add(new Option(term(group),String(i))));
  $('eta').parentElement.hidden = !view.shippingGroups.length || view.stage==='completed';
  overview();
  clearFilters();
}
function clearFilters() {
  $('query').value = '';
  $('eta').value = '';
  filter = 'all';
  renderList();
}
function row(item) {
  const matched = item.status === 'matched';
  const name = safe(item.clientName);
  return `<tr data-item="${item.id}" class="${matched?'':'waiting'}">
    <th scope="row"><button class="open-item" aria-haspopup="dialog">
      <span class="item-meta"><span class="index"><span class="mobile-no">№ </span>${item.id}</span><small>Вы запросили</small></span>
      ${picture(item)}<span class="requested">${name}</span></button></th>
    <td class="offer">${matched ? `<small>Предложено</small>${safe(item.supplierName)}<span class="sku">Арт. ${safe(item.supplierSku)}${item.separateOffer ? ' · Дополнительный счёт № ' + safe(view.supplementInvoice.number) : ''}</span>`
     : `<span class="wait">${icon('clock')}${view.stage==='received'?'Ожидает подбора':'Идёт подбор'}</span><span class="sku">${view.invoice?'Не входит в счёт':'Цена пока неизвестна'}</span>`}</td>
    <td class="qty"><small>Кол-во</small>${qty(item)}</td>
    ${matched ? `<td class="unit"><small>Цена за шт.</small>${price(item.unitPriceKopecks)}</td>
    <td class="cost"><small>Сумма</small>${price(item.lineTotalKopecks)}</td>
    <td class="shipping"><small>${view.proposal ? 'Статус и срок отгрузки' : 'Отгрузка после оплаты'}</small>${safe(term(item))}</td>`
    : `<td class="unknown" colspan="3">Цена и срок уточняются${view.invoice && view.processedCount===9 ?
      `<span class="hint-anchor delay-anchor">
        <span class="delay-note" id="delay-reason" tabindex="0" aria-describedby="delay-reason-hint">(Можно указать подробнее причину задержки, если она известна, и ожидаемый срок.)</span>
        <span id="delay-reason-hint" role="tooltip" hidden></span>
      </span>` : ''}</td>`}
    <td class="arrow">${icon('next')}</td></tr>`;
}
function renderList(index = 0) {
  const group = $('eta').value === '' ? null : view.shippingGroups[Number($('eta').value)];
  const q = normalize($('query').value);
  const found = view.items.filter(item => (!group || group.itemIds.includes(item.id))
    && (!q || [item.clientName,item.supplierName,item.supplierSku].some(x=>x && normalize(x).includes(q))));
  const rows = found.filter(item => filter==='all' || item.status===filter);
  suggest(rows);
  const matched = view.processedCount;
  const total = view.totalCount;
  const waiting = view.stage==='received'?'Ожидают':'В подборе';
  const active = document.activeElement?.dataset.filter;
  // Эти три счётчика всегда описывают всю заявку, как и верхняя карточка.
  $('filters').innerHTML = [['all','Все',total],['matched','Подобраны',matched],['pending',waiting,total-matched]]
    .map(([id,title,count])=>`<button data-filter="${id}" aria-pressed="${id===filter && !(id==='all' && (group || q))}">${title} <span>${count}</span></button>`).join('');
  if (active) $('filters').querySelector(`[data-filter="${active}"]`)?.focus({preventScroll:true});
  const reasons = [
    group && (group.shippingEta?.includes('после оплаты') ? `Отгрузка через ${term(group)} после оплаты` : term(group)),
    q && `Поиск «${$('query').value.trim()}»`,
    filter==='matched' && 'Только подобранные товары',
    filter==='pending' && (view.stage==='received' ? 'Ожидают подбора' : 'В подборе'),
  ].filter(Boolean);
  const filtered = reasons.length > 0;
  $('filter-note').hidden = !filtered;
  $('eta').parentElement.classList.toggle('active',Boolean(group));
  $('filter-summary').textContent = filtered ? `${reasons.join(' · ')}. Показано ${rows.length} из ${total}` : '';
  $('clear').textContent = `Показать все ${total}`;
  const page = paginate(rows, printState ? 'all' : $('page-size').value, index);
  pageIndex = page.page;
  $('page-buttons').hidden = page.count <= 1;
  $('page-numbers').innerHTML = pageNumbers(page).map(n=>n===null
    ? '<span aria-hidden="true">…</span>'
    : `<button data-page="${n}" aria-label="Страница ${n}" aria-controls="table-data"${n===page.page+1?' aria-current="page"':''}>${n}</button>`
  ).join('');
  $('page-prev').disabled = !page.hasPrevious;
  $('page-next').disabled = !page.hasNext;
  const range = page.count > 1
    ? `${page.from}–${page.to} из ${rows.length}`
    : `Показано ${rows.length} из ${total}`;
  $('page-range').textContent = range;
  $('live').textContent = [reasons.join('. '), range].filter(Boolean).join('. ');
  // Сумма относится ко всему отбору, даже если список разбит на страницы.
  const sum = rows.reduce((n,item)=>n+(item.lineTotalKopecks ?? 0),0);
  $('subtotal-value').hidden = !rows.length;
  $('subtotal-value').innerHTML = sum
    ? `${filtered ? 'По выбранным позициям' : 'По подобранным позициям'} <b>${price(sum)}</b>`
    : 'Цены уточняются';
  $('table-data').innerHTML = rows.length ? `<table>
    <caption class="sr">Товары по заявке № ${safe(view.number)}</caption>
    <thead><tr><th scope="col">Вы запросили</th><th scope="col">Предложение поставщика</th>
    <th scope="col">Кол-во</th><th scope="col">Цена за шт.</th><th scope="col">Сумма</th>
    <th scope="col">${view.proposal ? 'Статус и срок<br>отгрузки' : 'Отгрузка<br>после оплаты'}</th><th aria-label="Подробнее"></th></tr></thead>
    <tbody>${page.visible.map(row).join('')}</tbody></table>`
    : `<div class="empty"><h3>Нет подходящих позиций</h3><p>Измените запрос или условия отбора.</p><button class="demo" id="reset">Показать все товары</button></div>`;
  $('table-data').querySelectorAll('.hint-anchor').forEach(attachHint);
}

function goToList() {
  $('goods').focus({preventScroll:true});
  $('goods').scrollIntoView({block:'start'});
}
$('search').addEventListener('submit',e=>{e.preventDefault();goToList();});
$('clear-query').onclick = ()=>{
  const input = $('query');
  input.value = '';
  input.dispatchEvent(new Event('input',{bubbles:true}));
  input.focus({preventScroll:true});
};
$('query').addEventListener('input',()=>{if (view) renderList();});
$('eta').addEventListener('change',()=>{filter='all'; renderList();});
$('page-size').addEventListener('change',()=>{
  const move = pageIndex !== 0;
  renderList();
  if (move) goToList();
});
$('page-prev').onclick = ()=>{ renderList(pageIndex-1); goToList(); };
$('page-next').onclick = ()=>{ renderList(pageIndex+1); goToList(); };
$('page-numbers').onclick = event => {
  const target=event.target.closest('[data-page]');
  if (!target) return;
  renderList(Number(target.dataset.page)-1);
  goToList();
};
function finishInvoicePrint() {
  document.body.classList.remove('print-invoice');
  $('invoice-print').replaceChildren();
}
$('print').onclick = ()=>{ finishInvoicePrint(); window.print(); };
$('store').onclick = () => show('В магазин', '<p>Здесь будет переход на главную страницу магазина «Плазма Онлайн».</p>');
$('payer').onclick = $('buyer').onclick = ()=>{if (view) details();};
$('demo').onclick = demo;
function attachHint(anchor) {
  const trigger = anchor.querySelector('[aria-describedby]');
  const hint = anchor.querySelector('[role="tooltip"]');
  const interactive = anchor.matches('.payment-warning,.demo-panel');
  if (!hint.textContent) hint.textContent = 'Предложение разработчика';
  function reveal() {
    const rect = anchor.getBoundingClientRect();
    const container = anchor.closest('.wrap, dialog');
    const bounds = container.getBoundingClientRect();
    hint.hidden = false;
    const stackedDemo = hint.id === 'demo-hint' && window.matchMedia('(max-width:735px)').matches;
    const top = container === dialog ? bounds.top : 0;
    hint.classList.toggle('below',stackedDemo || rect.top - top < hint.offsetHeight + 12);
    const center = rect.left + (rect.width - hint.offsetWidth) / 2;
    const left = Math.max(bounds.left+1,Math.min(center,bounds.right - hint.offsetWidth - 1));
    hint.style.left = (left - rect.left) + 'px';
  }
  function dismiss() { hint.hidden = true; }
  function hover(event) {
    if (event.pointerType !== 'touch' && hint.hidden) reveal();
  }
  anchor.onpointerenter = hover;
  // После стрелки курсор попадает на название, не покидая панель.
  if (anchor.matches('.demo-panel')) {
    for (const button of anchor.querySelectorAll('[aria-describedby="demo-hint"]')) {
      button.onpointerenter = hover;
    }
  }
  anchor.onpointerleave = event => { if (!interactive || event.pointerType !== 'touch') dismiss(); };
  trigger.onfocus = () => { if (trigger.matches(':focus-visible')) reveal(); };
  trigger.onblur = dismiss;
  trigger.addEventListener('click', interactive ? event => {
    if (event.detail && event.pointerType !== 'mouse' && !hint.hidden) dismiss();
    else reveal();
  } : dismiss);
}
function dismissHints() {
  for (const hint of document.querySelectorAll('.hint-anchor [role="tooltip"]:not([hidden])')) hint.hidden = true;
}
document.querySelectorAll('.hint-anchor').forEach(attachHint);
document.addEventListener('pointerdown',event => {
  if (!event.target.closest('.payment-warning') && $('payment-hint')) $('payment-hint').hidden = true;
  if (!event.target.closest('#demo-note,#demo-hint')) $('demo-hint').hidden = true;
});
document.addEventListener('keydown',event => { if (event.key === 'Escape') dismissHints(); });
window.addEventListener('resize',dismissHints);
$('manager').onclick = () => openChat({order:view,methodId:delivery.id,show,icon,history:chatHistory});
$('news').onclick = notifications;
const requests = createRequestImport({show,dialog,icon,safe,orders:() => $('orders').click()});
const openOrders = createOrderHistory({show, dialog, icon, price, picture, safe, requests});
$('start-request').onclick = () => requests.start();
$('add-items').onclick = () => requests.start({parent:view.number});
$('orders').onclick = () => openOrders(view, checkoutQuote(view, delivery.id));
$('close').onclick = ()=>dialog.close();
dialog.addEventListener('click',e=>{
  if(e.target!==dialog) return;
  const r=dialog.getBoundingClientRect();
  if(e.clientX<r.left || e.clientY<r.top || e.clientX>r.right || e.clientY>r.bottom) dialog.close();
});
document.addEventListener('click',e=>{
  const target=e.target.closest('[data-item],[data-filter],[data-stage],#clear,#reset');
  if (!target) return;
  const key=target.dataset;
  if(key.item) showItem(view.items.find(i=>i.id===Number(key.item)));
  else if(key.stage) {
    load(key.stage);
  } else if(key.filter) {
    $('eta').value='';
    if (key.filter==='all') $('query').value='';
    filter=key.filter;
    renderList();
  } else {
    clearFilters();
    $('filters').querySelector('button').focus({preventScroll:true});
  }
});
window.addEventListener('beforeprint',()=>{
  if (!view || printState || document.body.classList.contains('print-invoice')) return;
  printState = [filter, $('query').value, $('eta').value, pageIndex];
  clearFilters();
});
window.addEventListener('afterprint',()=>{
  finishInvoicePrint();
  if (!printState) return;
  [filter,$('query').value,$('eta').value,pageIndex]=printState;
  printState=null;
  renderList(pageIndex);
});
function updateStageControls() {
  const index = stages.findIndex(([id]) => id === view?.stage);
  if (index >= 0) $('stage-name').textContent = stages[index][1];
  for (const [button,step,label] of [
    [$('stage-prev'),-1,'Предыдущий этап'],
    [$('stage-next'),1,'Следующий этап'],
  ]) {
    const target = index < 0 ? null : stages[index+step];
    button.disabled = loadingStage || !target;
    button.title = target ? label + ' — ' + target[1] : label;
    button.setAttribute('aria-label',button.title);
    button.onclick = target ? () => load(target[0],button) : null;
  }
}

async function load(stage='partial',arrow) {
  if (loadingStage) return;
  loadingStage=true;
  const switching=Boolean(view);
  const fromMenu=switching && !arrow;
  const controls=fromMenu ? Array.from(dialog.querySelectorAll('[data-stage]')) : [];
  const selected=controls.find(btn=>btn.dataset.stage===stage);
  $('stage-error').textContent='';
  updateStageControls();
  if (arrow) $('demo').disabled=true;
  for (const btn of controls) btn.disabled=true;
  $('demo-hint').hidden=true;
  if (fromMenu) {
    const notice=$('content').querySelector('p');
    notice.setAttribute('role','status');
    notice.textContent='Загружаем этап…';
  }
  try {
    const sourceStage = stage==='received' ? 'received' : 'partial';
    const response=await fetch(route+'?stage='+sourceStage,{cache:'no-store',signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw new Error('order');
    const snapshot=await response.json();
    if (snapshot.stage!==sourceStage || snapshot.number!=='853933') throw new Error('stage');
    if (fromMenu && (!dialog.open || !controls[0]?.isConnected)) return;
    if (arrow && dialog.open) return;
    state(stage==='settled' || stage==='completed' ? settledDemo(snapshot,stage) :
      stage==='matched' ? matchedDemo(snapshot) : stage==='paid' ? paidDemo(snapshot) : snapshot);
    if (switching) {
      if (fromMenu) dialog.close();
      $('live').textContent = (stage==='paid' ? 'Счёт оплачен. ' : '') + $('overview').querySelector('h2').textContent;
    }
    $('cabinet').hidden=false;
    $('loading').hidden=true;
  } catch {
    if (arrow) {
      $('stage-error').textContent='Этап не загрузился. Попробуйте ещё раз.';
      return;
    }
    if (switching) {
      if (controls[0]?.isConnected) $('content').querySelector('p').textContent='Этап не загрузился. Выберите его ещё раз.';
      return;
    }
    $('loading').innerHTML='<p>Не удалось загрузить или проверить заявку.</p><button class="demo" id="retry">Повторить загрузку</button>';
    $('retry').onclick=()=>load();
  } finally {
    loadingStage=false;
    updateStageControls();
    if (!arrow) $('demo-hint').hidden=true;
    if (arrow) {
      $('demo').disabled=false;
      if (!dialog.open && document.activeElement===document.body) {
        (arrow.disabled ? $('demo') : arrow).focus({preventScroll:true});
      }
    }
    for (const btn of controls) btn.disabled=false;
    if (dialog.open && selected?.isConnected && document.activeElement===document.body) selected.focus();
  }
}
load();
