import { historyOrders } from './history-data.mjs';
import { normalize } from './search.mjs';

export function matchesOrder(order, query) {
  const term = normalize(query);
  return !term || [order.number, 'DEMO-' + order.number, order.date, order.invoice?.number, order.supplementInvoice?.number,
    ...order.items.flatMap(item => [item.clientName, item.supplierName, item.supplierSku])]
    .some(value => value && normalize(value).includes(term));
}

// В черновиках только исходные номера строк и новые количества. Старые цены не копируются.
function validLines(order, lines) {
  return Array.isArray(lines) && lines.length > 0 && lines.length <= order.items.length &&
    lines.every(line => line && Object.keys(line).length === 2 &&
      order.items.some(item => item.id === line.id) &&
      Number.isSafeInteger(line.quantity) && line.quantity > 0 && line.quantity <= 99999) &&
    new Set(lines.map(line => line.id)).size === lines.length;
}

export function repeatDrafts(storage = () => window.localStorage) {
  const drafts = new Map();
  const key = order => 'plazma-demo:repeat:' + order.number;
  for (const order of historyOrders) {
    try {
      const lines = JSON.parse(storage().getItem(key(order)));
      if (validLines(order,lines)) drafts.set(order.number, lines);
    } catch { /* Повреждённые или недоступные записи не влияют на показ заказов. */ }
  }
  return {
    get(order) { return drafts.get(order.number); },
    save(order, lines) {
      if (!validLines(order,lines)) throw new RangeError('Проверьте товары и количество');
      drafts.set(order.number,lines);
      try {
        storage().setItem(key(order),JSON.stringify(lines));
        return true;
      } catch { return false; }
    },
  };
}

export function createOrderHistory({show, dialog, icon, price, picture, safe, requests}) {
  const drafts = repeatDrafts();
  const $ = id => document.getElementById(id);
  const back = label => `<button class="history-back" id="history-back">${icon('next')}${label}</button>`;
  const status = '<span class="order-state received">Получен</span>';
  const preview = (order, query) => {
    const supplement = order.supplementInvoice && normalize(order.supplementInvoice.number).includes(normalize(query));
    const match = (supplement && order.proposal) || order.items.find(item => matchesOrder({...order, items:[item]},query)) || order.items[0];
    const name = match.clientName || match.supplierName;
    return `<span class="order-preview">${picture(match)}<span>${safe(name)}</span></span>`;
  };

  return function openOrders(view, quote) {
    let query = '';
    const progress = view.processedCount ? `Подобрано ${view.processedCount} из ${view.totalCount}` : 'Заявка получена';
    const extra = view.supplementInvoice;
    const total = extra ? price(extra.totalKopecks) : quote ? price(quote.amount) : view.processedCount ? price(view.totalKopecks) : 'Цена уточняется';
    const currentInfo = extra ? `К оплате за ${view.proposal.quantity} тройника` :
      view.invoice ? (view.paymentStatus === 'paid' ? 'Оплачен' : 'Не оплачен') :
      (view.processedCount ? 'Предварительно' : 'Без счёта');

    function orderButton(order) {
      const active = order === view;
      return `<button class="order-card${active ? ' current-order' : ''}" data-order="${safe(order.number)}">
        <span class="order-main">
          <span class="order-id"><b>№ ${safe(order.number)}</b>
            ${active ? '<span class="order-state active">Текущая заявка</span>' : status}</span>
          <span class="order-meta">${active ? progress : order.date + ' · ' + order.items.length + ' позиции'}</span>
          ${active && extra ? `<span class="order-meta">Первые ${view.originalInvoiceOrder.processedCount} позиций оплачены и готовы к отгрузке. Сумма первого счёта — ${price(quote.amount)}.</span>
            <span class="order-meta">Выставлен дополнительный счёт № ${safe(extra.number)}. Доставка тройников в сумму не входит и согласуется отдельно.</span>` : ''}
          ${preview(order,query)}
        </span>
        <span class="order-amount"><b>${active ? total : price(order.totalKopecks)}</b>
          <small>${active ? currentInfo : 'Оплачен'}</small></span>${icon('next')}
      </button>`;
    }

    function results() {
      const active = matchesOrder(view,query);
      const previous = historyOrders.filter(order => matchesOrder(order,query));
      const imported = requests.list.filter(order => matchesOrder(order,query));
      const added = imported.map(order =>
        `<button class="saved-draft" data-imported="${order.number}">${icon('doc')}
        <span>${order.parent ? 'Дополнение' : 'Заявка'} № ${order.number}<small>Позиций — ${order.items.length} · Без отправки</small>
        <small>${safe(order.items[0].clientName)}</small></span>${icon('next')}</button>`).join('');
      const draftsHtml = historyOrders.map(order => {
        const lines = drafts.get(order);
        if (!lines || !matchesOrder({...order,items:order.items.filter(i=>lines.some(l=>l.id===i.id))},query)) return '';
        return `<button class="saved-draft" data-draft="${order.number}">${icon('doc')}
          <span>Черновик по заказу № ${order.number}<small>Позиций в черновике — ${lines.length} · Не отправлен</small></span>
          ${icon('next')}</button>`;
      }).join('');
      $('order-results').innerHTML = `${active ? orderButton(view) : ''}${added}${draftsHtml}
        ${previous.length ? '<h3>Завершённые заказы</h3>'+previous.map(orderButton).join('') : ''}
        ${active || previous.length || draftsHtml || added ? '' : '<div class="history-empty">Заказы не найдены. <button id="reset-history">Сбросить поиск</button></div>'}`;
      if ($('reset-history')) $('reset-history').onclick = () => {
        $('history-search').value=query='';
        results();
        $('history-search').focus();
      };
      $('history-count').textContent = 'Найдено заказов — '+(Number(active)+previous.length+imported.length);
    }

    function list(message = '') {
      show('Мои заказы', `<div class="history-view">
        <div class="history-top"><small>${safe(view.payer.name)} · Учебные заказы</small>
          <button class="add-request" id="new-request">${icon('plus')}Новая заявка</button></div>
        <label class="order-search">${icon('search')}<input id="history-search" type="search"
          placeholder="Номер, товар или артикул" aria-label="Поиск по заказам" autocomplete="off" maxlength="120"></label>
        <span class="sr" role="status" id="history-count"></span>
        ${message ? `<p class="draft-notice" role="status">${message}</p>` : ''}
        <div id="order-results"></div></div>`);
      $('history-search').value = query;
      $('new-request').onclick = () => requests.start();
      $('history-search').oninput = e => {query=e.target.value;results();};
      $('order-results').onclick = e => {
        const button = e.target.closest('[data-order],[data-draft],[data-imported]');
        if (!button) return;
        if (button.dataset.imported) return requests.details(button.dataset.imported);
        const {order, draft} = button.dataset;
        if (order===view.number) {
          dialog.close();
          return;
        }
        const previous = historyOrders.find(item => item.number === (order || draft));
        if (draft) edit(previous);
        else details(previous);
      };
      results();
    }

    function details(order) {
      show('Заказ № '+order.number, `<div class="history-view">
        ${back('Мои заказы')}
        <div class="past-meta">${status}<span>${order.date} · Самовывоз · Оплачен</span></div>
        <small>Учебный заказ · ${safe(view.payer.name)}</small>
        <ul class="past-items">${order.items.map(item=>`<li>${picture(item)}
          <span>${safe(item.supplierName)}<small>Арт. ${item.supplierSku} · ${item.quantity} ${item.unit} × ${price(item.unitPriceKopecks)}</small></span>
          <b>${price(item.lineTotalKopecks)}</b></li>`).join('')}</ul>
        <div class="past-total">Итого <b>${price(order.totalKopecks)}</b></div>
        <div class="past-actions">
          <a class="demo" id="history-invoice" href="./invoice-${order.number}.pdf" download="DEMO-${order.number}.pdf">${icon('download')}Скачать счёт PDF</a>
          <button class="primary" id="repeat-order">Повторить заказ</button>
        </div></div>`);
      $('history-back').onclick = () => {
        list();
        dialog.querySelector(`[data-order="${order.number}"]`).focus();
      };
      $('repeat-order').onclick = () => edit(order,true);
    }

    function edit(order, fromDetails = false) {
      const lines = drafts.get(order);
      show('Черновик заявки', `<div class="history-view">
        ${back(fromDetails ? 'К заказу' : 'Мои заказы')}
        <p>Повтор заказа № ${order.number}. Выберите товары и количество. Цены и сроки нужно подтвердить заново.</p>
        <form id="draft-form">
          <ul class="past-items draft-lines">${order.items.map(item => {
            const previous = lines?.find(line=>line.id===item.id);
            const checked = !lines || previous;
            return `<li>
              <label><input type="checkbox" data-include="${item.id}" ${checked?'checked':''}>
                <span>${safe(item.supplierName)}<small>Арт. ${item.supplierSku}</small></span>
              </label>
              <label><input type="number" inputmode="numeric" min="1" max="99999" step="1" required
                aria-label="Количество, ${item.supplierSku}" data-quantity="${item.id}" value="${previous?.quantity ?? item.quantity}" ${checked?'':'disabled'}> ${item.unit}</label>
            </li>`;
          }).join('')}</ul>
          <small>Черновик хранится только в этом браузере. Поставщику ничего не отправляется.</small>
          <div id="draft-error" role="alert"></div>
          <button class="primary" id="save-draft" type="submit">Сохранить черновик</button>
        </form></div>`);
      $('history-back').onclick = () => fromDetails ? details(order) : list();
      const form = $('draft-form');
      form.onchange = e => {
        const input = e.target;
        if (!input.dataset.include) return;
        input.closest('li').querySelector('[data-quantity]').disabled = !input.checked;
        $('draft-error').textContent = '';
      };
      form.onsubmit = e => {
        e.preventDefault();
        const selected = [...form.querySelectorAll('[data-quantity]:enabled')].map(el=>({
          id:Number(el.dataset.quantity),quantity:el.valueAsNumber,
        }));
        if (!selected.length) {
          $('draft-error').textContent = 'Выберите хотя бы один товар.';
          form.querySelector('[data-include]').focus();
          return;
        }
        const saved = drafts.save(order,selected);
        query = '';
        list(saved ? 'Черновик сохранён в этом браузере.' : 'Черновик доступен до перезагрузки страницы.');
      };
    }
    list();
  };
}
