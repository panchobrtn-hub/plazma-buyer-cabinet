import {projectOrder} from './order.mjs';

const $ = id => document.getElementById(id);
const symbols = {
  list: 'M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1',
  search: 'M18 10.7a7.3 7.3 0 1 1-14.6 0 7.3 7.3 0 0 1 14.6 0ZM16 16l5 5',
  user: 'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21v-2a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v2',
  print: 'M6 8V3h12v5M6 17H3V8h18v9h-3m-12-3h12v7H6ZM17 11h1',
  switch: 'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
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
const qty = item => `${item.quantity} ${safe(item.unit)}`;
const term = group => group.shippingEta?.replace(' после оплаты', '').replace('-', '–') || 'Уточняется';
const picture = ({id}) => `<img src="./items/${id}.svg" width="64" height="64" alt="">`;
const stages = [
  ['received', 'Заявка получена', 'Список передан поставщику, цен пока нет'],
  ['selecting', 'Подбор товаров', 'Подобраны 4 позиции, счёт ещё не выставлен'],
  ['partial', 'Счёт на 9 позиций', 'Исходная заявка · один товар ещё подбирают'],
];
let order, view;
let filter = 'all';
let printState;
const dialog = $('detail');

function show(title, html) {
  $('dialog-title').textContent = title;
  $('content').innerHTML = html;
  dialog.showModal();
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
function demo() {
  show('Этапы заявки', `<p>Выберите момент обработки учебной заявки. Данные поставщика при этом не меняются.</p>
    ${stages.map(([id,title,desc]) => `<button class="choice" data-stage="${id}" aria-pressed="${view.stage === id}">
    <span><b>${title}</b><small>${desc}</small></span>${icon(view.stage === id ? 'check' : 'next')}</button>`).join('')}`);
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
      <p class="note">Изображение схематичное. Сверяйте размеры и характеристики по названию.</p>`);
}

function progress() {
  const first = view.stage === 'received';
  const labels = ['Получена', 'Подбор товаров', 'Предложение готово'];
  const current = first ? 0 : 1;
  return `<ol class="steps" aria-label="Ход обработки">${labels.map((text,i) =>
    `<li class="${i < current ? 'done' : i === current ? 'current' : ''}" ${i===current?'aria-current="step"':''}>
      <span class="dot">${i < current ? icon('check') : ''}</span>${text}</li>`).join('')}</ol>`;
}
function overview() {
  const {stage, processedCount, totalCount, totalKopecks, invoice} = view;
  const pending = view.items.filter(item => item.status === 'pending');
  const first = stage === 'received';
  const label = first ? 'Заявка получена' : `Подобрано ${processedCount} из ${totalCount} позиций`;
  const next = invoice
    ? `<button class="pending" data-item="${pending[0].id}">
         ${picture(pending[0])}<span><b>Ещё подбираем</b>
         ${safe(pending[0].clientName)} · ${qty(pending[0])}</span>${icon('next')}</button>`
    : `<p class="hint">${first ? 'Проверьте список и реквизиты. Дальше подберём товары и уточним цены у поставщиков.' :
        'Вы уже можете сравнить первые предложения. Уточняем цены и сроки ещё по шести позициям.'}</p>`;
  const amount = processedCount ? price(totalKopecks) : 'Цены уточняются';
  $('overview').innerHTML = `<section class="status-panel" aria-label="Обработка заявки">
      <div><h2>${label}</h2>${invoice ? '<p class="next-action">Проверьте товары и реквизиты. По последней позиции пока ничего делать не нужно.</p>' : ''}</div>
      ${progress()}${next}</section>
    <section class="invoice" aria-label="Сумма и оплата">
    ${invoice ? `<div class="invoice-title">Счёт № ${safe(invoice.number)} <span class="tag">${view.paymentStatus==='paid'?'Оплачен':'Не оплачен'}</span></div>
      <div class="total">${amount} <span>за ${processedCount} позиций</span></div>
      <p>Тройник DN160/110 не входит в счёт. После подбора сумма заявки может измениться.</p>
      <a class="primary download" href="./invoice-demo.pdf" download="DEMO-853933.pdf">${icon('download')}Скачать счёт <span>PDF</span></a>
      <small>Учебный документ, не для оплаты</small>`
      : `<div class="invoice-title">${first?'Стоимость заявки':'Предварительная сумма'}</div>
        <div class="total">${amount}</div><p>${first?'Сумма появится после подбора товаров.':'Учтены только 4 позиции. Сумма может измениться.'}</p>
        <div class="no-invoice">${icon('doc')}Счёт пока не выставлен</div>`}
    </section>`;
}

function state(stage) {
  view = projectOrder(order,stage);
  $('title').textContent = 'Заявка № ' + view.number;
  $('buyer-name').textContent = view.payer.name;
  $('eta').replaceChildren(new Option('Все сроки отгрузки',''));
  view.shippingGroups.forEach((group,i) => $('eta').add(new Option(term(group),String(i))));
  $('eta').parentElement.hidden = !view.shippingGroups.length;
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
      <span class="index">${item.id}</span>${picture(item)}<span class="requested"><small>Вы запросили</small>${name}</span></button></th>
    <td class="offer">${matched ? `<small>Предложено</small>${safe(item.supplierName)}<span class="sku">Арт. ${safe(item.supplierSku)}</span>`
     : `<span class="wait">${icon('clock')}${view.stage==='received'?'Ожидает подбора':'Идёт подбор'}</span><span class="sku">${view.invoice?'Не входит в счёт':'Цена пока неизвестна'}</span>`}</td>
    <td class="qty"><small>Кол-во</small>${qty(item)}</td>
    ${matched ? `<td class="unit"><small>Цена за шт.</small>${price(item.unitPriceKopecks)}</td>
    <td class="cost"><small>Сумма</small>${price(item.lineTotalKopecks)}</td>
    <td class="shipping"><small>Отгрузка после оплаты</small>${safe(term(item))}</td>`
    : `<td class="unknown" colspan="3">Цена и срок уточняются</td>`}
    <td class="arrow">${icon('next')}</td></tr>`;
}
function normalize(text) {
  return text.toLowerCase().replaceAll('ё','е').replace(/[\s\-–—.№/×]/gu,'');
}
function renderList() {
  const group = $('eta').value === '' ? null : view.shippingGroups[Number($('eta').value)];
  const q = normalize($('query').value);
  const found = view.items.filter(item => (!group || group.itemIds.includes(item.id))
    && (!q || [item.clientName,item.supplierName,item.supplierSku].some(x=>x && normalize(x).includes(q))));
  const rows = found.filter(item => filter==='all' || item.status===filter);
  const matched = found.filter(item => item.status==='matched').length;
  const active = document.activeElement?.dataset.filter;
  $('filters').innerHTML = [['all','Все',found.length],['matched','Подобраны',matched],['pending','В подборе',found.length-matched]]
    .map(([id,title,count])=>`<button data-filter="${id}" aria-pressed="${id===filter}">${title} <span>${count}</span></button>`).join('')
    + (q || group || filter!=='all' ? '<button id="clear">Сбросить</button>' : '');
  if (active) $('filters').querySelector(`[data-filter="${active}"]`)?.focus({preventScroll:true});
  const sum = rows.reduce((n,item)=>n+(item.lineTotalKopecks ?? 0),0);
  const text = `Показано ${rows.length} из ${view.totalCount}`;
  $('live').textContent = text;
  $('results').innerHTML = rows.length ? `<table>
    <caption class="sr">Товары по заявке № ${safe(view.number)}</caption>
    <thead><tr><th scope="col">Вы запросили</th><th scope="col">Предложение поставщика</th>
    <th scope="col">Кол-во</th><th scope="col">Цена за шт.</th><th scope="col">Сумма</th>
    <th scope="col">Отгрузка<br>после оплаты</th><th aria-label="Подробнее"></th></tr></thead>
    <tbody>${rows.map(row).join('')}</tbody></table>
    <div class="subtotal"><span>${text}</span>${sum ? `<strong>${rows.length===view.totalCount ? 'По подобранным позициям' : 'По выбранным позициям'} <b>${price(sum)}</b></strong>`:'<strong>Цены уточняются</strong>'}</div>`
    : `<div class="empty"><h3>Нет подходящих позиций</h3><p>Измените запрос или условия отбора.</p><button class="demo" id="reset">Показать все товары</button></div>`;
}

function goToList() {
  $('goods').focus({preventScroll:true});
  $('goods').scrollIntoView({block:'start'});
}
$('search').addEventListener('submit',e=>{e.preventDefault();goToList();});
$('query').addEventListener('input',()=>{if (view) renderList();});
$('eta').addEventListener('change',()=>{filter='all'; renderList();});
$('print').onclick = ()=>window.print();
$('payer').onclick = $('buyer').onclick = ()=>{if (view) details();};
$('demo').onclick = demo;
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
    dialog.close();
    state(key.stage);
    $('live').textContent = $('overview').querySelector('h2').textContent;
  } else if(key.filter) {
    filter=key.filter;
    renderList();
  } else {
    clearFilters();
    $('filters').querySelector('button').focus({preventScroll:true});
  }
});
window.addEventListener('beforeprint',()=>{
  if (!view || printState) return;
  printState = [filter, $('query').value, $('eta').value];
  clearFilters();
});
window.addEventListener('afterprint',()=>{
  if (!printState) return;
  [filter,$('query').value,$('eta').value]=printState;
  printState=null;
  renderList();
});
async function load() {
  try {
    const response=await fetch('./order.json');
    if (!response.ok) throw new Error('order');
    order=await response.json();
    state('partial');
    $('cabinet').hidden=false;
    $('loading').hidden=true;
  } catch {
    $('loading').innerHTML='<p>Не удалось загрузить или проверить заявку.</p><button class="demo" id="retry">Повторить загрузку</button>';
    $('retry').onclick=load;
  }
}
load();
