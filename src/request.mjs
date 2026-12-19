import { parseLines, textRows } from './import-lines.mjs';

const $ = id => document.getElementById(id);
const limit = 100;
const blank = () => ({name:'',quantity:'',unit:'шт.'});
const units = [['шт.','шт.'],['м','м.'],['кг','кг.']];
const unitLabel = value => units.find(([unit]) => unit===value)?.[1] ?? value;
const maxSize = 5 * 1024 * 1024;
const photo = '<img src="./request-sample.jpg" alt="Рукописная заявка на муфту, трубу и тройник. Четвёртая строка размыта." width="900" height="600" draggable="false">';
const sample = [
  ['Наименование','Количество','Ед. изм.'],
  ['Муфта DN110','8','шт.'],
  ['Труба DN160','2','м'],
  ['Тройник DN160/110 45°','4','шт.'],
];

// Из файла могут прийти и другие единицы, например литры. Не меняем их на штуки.
export function requestUnit(raw) {
  const value = String(raw ?? '').trim();
  const key = value.toLowerCase().replace(/\.$/,'');
  if (!key || /^(шт|штук[аи]?|pcs?)$/.test(key)) return 'шт.';
  if (/^(м|m|метр(а|ы|ов)?)$/.test(key)) return 'м';
  if (/^(кг|kg|килограмм(а|ы|ов)?)$/.test(key)) return 'кг';
  return value;
}

export function rowProblems({name,quantity,unit}, index) {
  const errors = {};
  const amount = quantity.trim().replace(',','.');
  if (!name.trim()) errors.name = 'Укажите наименование товара в строке ' + index + '.';
  else if (name.trim().length > 300) errors.name = 'Сократите наименование в строке ' + index + ' до 300 символов.';
  if (!amount) errors.quantity = 'Укажите количество в строке ' + index + '.';
  else if (!/^\d{1,7}(\.\d{1,4})?$/.test(amount)) {
    errors.quantity = 'Проверьте количество в строке ' + index + '. Введите до 7 цифр до запятой и до 4 после.';
  } else if (Number(amount) <= 0) {
    errors.quantity = 'В строке ' + index + ' укажите количество больше нуля.';
  }
  if (!unit || unit.length > 20) errors.unit = 'Выберите единицу измерения в строке ' + index + '.';
  if (!name.trim() && !amount) errors.name = errors.quantity = 'Укажите название товара и количество в строке ' + index + '.';
  return errors;
}

async function extract(file) {
  if (!file?.size) throw new Error('Файл пуст. Выберите документ с товарами.');
  if (file.size > maxSize) throw new Error('Размер файла больше 5 МБ. Выберите файл меньшего размера.');
  const ext = file.name.toLowerCase().split('.').pop();
  if (['png','jpg','jpeg','webp','tif','tiff','heic','bmp'].includes(ext)) return null;
  let rows;
  if (ext === 'pdf' || ext === 'xlsx') {
    const {readDocument} = await import('./document-reader.mjs');
    try { rows = await readDocument(file); }
    catch (e) {
      if (e.code === 'SCAN') return null;
      throw e;
    }
  } else if (['csv','txt','tsv'].includes(ext)) {
    const bytes = await file.arrayBuffer();
    let text;
    try { text = new TextDecoder('utf-8',{fatal:true}).decode(bytes); }
    catch { text = new TextDecoder('windows-1251').decode(bytes); }
    if (text.includes('\0') || text.length > 250000) throw new Error('Нужен текстовый список до 100 позиций.');
    rows = textRows(text);
  } else throw new Error('Этот формат пока не поддерживается. Выберите XLSX, PDF, CSV или TXT.');
  const lines = parseLines(rows);
  if (!lines.length) throw new Error('Не удалось найти позиции. Проверьте, есть ли названия товаров и количества, или введите их вручную.');
  if (lines.length > limit) throw new Error('Разделите список на части до 100 позиций.');
  return lines;
}

// Данные файла остаются в этой вкладке. Для распознавания сканов в демо используются только примеры.
export function createRequestImport({show,dialog,icon,safe,orders}) {
  const list = [];
  function attachNotice(trigger, id, closeId, title, message) {
    const notice = document.createElement('dialog');
    notice.id = id;
    notice.setAttribute('aria-labelledby',id + '-title');
    notice.setAttribute('aria-describedby',id + '-text');
    notice.innerHTML = `<div class="dialog-head"><h2 id="${id}-title">${safe(title)}</h2>
      <button class="close-notice" id="${closeId}" aria-label="Закрыть уведомление">${icon('close')}</button></div>
      <p id="${id}-text">${safe(message)}</p>`;
    $('content').append(notice);
    $(trigger).onclick = () => notice.showModal();
    $(closeId).onclick = () => notice.close();
  }

  function start({parent = '',file} = {}) {
    const title = parent ? 'Добавить позиции' : 'Новая заявка';
    const intro = parent
      ? 'Дополнение к заявке № ' + parent + '. Текущий счёт и исходный список не изменятся. Перетащите свой список или нажмите «Выбрать файл» для примера с фото.'
      : 'Перетащите свой список или нажмите «Выбрать файл», чтобы попробовать на примере рукописной заявки.';
    const back = label => '<button type="button" class="history-back" id="import-back">' + icon('next') + label + '</button>';
    const exampleButtons = `<div class="request-examples"><small>Учебные примеры</small>
      <button id="complete-sample">Распознано полностью</button><button id="check-sample">Нужно уточнение</button></div>`;

    function choose() {
      show(title, `<div class="request-view">
        <p>${intro}</p>
        <div id="drop-zone">
          ${icon('upload')}<b>Перетащите файл сюда</b>
          <small>Excel (.xlsx), PDF, CSV, TXT · До 5 МБ и 100 позиций</small>
          <div class="file-actions">
            <button class="primary" id="choose-file">Выбрать файл</button>
            ${parent ? '<span>Или</span><button class="primary" id="buy-on-site" aria-haspopup="dialog">Купить на сайте</button>' : ''}
          </div>
          <input hidden type="file" id="import-file" accept=".xlsx,.pdf,.csv,.txt,.tsv,.png,.jpg,.jpeg,.webp,.tif,.tiff,.heic,.bmp">
        </div>
        <small>Читаем первый лист Excel или до 10 страниц PDF с текстом. Для фото и сканов доступен пример проверки. Цены не переносим. Файл остаётся в браузере.</small>
        <div id="import-progress" role="status"></div><div id="import-error" role="alert"></div>
        <div id="scan-info" hidden>
          <b>Для этого документа нужно онлайн-распознавание</b>
          <p>Для фото, сканов и рукописных заявок есть проверенные на практике инструменты. В демо они не подключены. Документ не отправлен. Введите позиции вручную или посмотрите пример проверки.</p>
        </div>
        <button class="add-request" id="manual-items">${icon('plus')}Ввести вручную</button>
        ${exampleButtons}
        ${parent ? `<aside class="developer-comment">
          <strong class="developer-label">Комментарий разработчика</strong>
          Если часть заказа уже оплачена, нужно уточнить, как учитывать новые позиции и выставлять счёт. Возможно, для них достаточно создать отдельную заявку.
        </aside>` : ''}</div>`);
      if (parent) {
        attachNotice('buy-on-site','shop-notice','close-shop-notice','Купить на сайте',
          'В рабочей версии покупатель перейдет в каталог магазина и сможет добавить выбранные товары в эту заявку.');
      }
      const input = $('import-file');
      const zone = $('drop-zone');
      const upload = async files => {
        if (input.disabled || !files.length) return;
        $('import-error').textContent = '';
        $('scan-info').hidden = true;
        if (files.length > 1) {
          $('import-error').textContent = 'Выберите один файл для одной заявки.';
          return;
        }
        input.disabled = $('choose-file').disabled = true;
        if (parent) $('buy-on-site').disabled = true;
        $('import-progress').textContent = 'Проверяем документ…';
        try {
          const lines = await extract(files[0]);
          if (!dialog.open || !input.isConnected) return;
          if (lines) review(lines,'Сверьте строки с документом. ' + (lines.some(line=>!line.unit)
            ? 'Для строк без единицы измерения выбрано «шт.». Проверьте этот выбор.'
            : 'При необходимости исправьте или добавьте позиции.'));
          else {
            $('import-error').textContent = 'В демо распознаются только документы с текстом.';
            $('scan-info').hidden = false;
            $('scan-info').scrollIntoView({block:'nearest'});
          }
        } catch (error) {
          if (dialog.open && input.isConnected) {
            $('import-error').textContent = /[а-яё]/i.test(error.message) ? error.message : 'Не удалось прочитать файл. Проверьте формат или введите товары вручную.';
          }
        } finally {
          if (input.isConnected) {
            input.value = '';
            input.disabled = $('choose-file').disabled = false;
            if (parent) $('buy-on-site').disabled = false;
            $('import-progress').textContent = '';
          }
        }
      };
      $('choose-file').onclick = sampleFolder;
      input.onchange = () => upload(input.files);
      zone.ondragover = event => {event.preventDefault(); zone.classList.add('over');};
      zone.ondragleave = () => zone.classList.remove('over');
      zone.ondrop = event => {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.remove('over');
        upload(event.dataTransfer.files);
      };
      $('manual-items').onclick = () => review([blank()],'По умолчанию выбрано «шт.». Для каждой строки доступны также «м.» и «кг.».');
      $('complete-sample').onclick = () => review(parseLines(sample),'Учебный пример. Все поля распознаны. Проверьте список.');
      $('check-sample').onclick = () => {
        const lines = parseLines(sample);
        lines[1].quantity = '';
        review(lines,'Учебный пример. Уточните количество трубы. В исходном документе указано 2 м.');
      };
      if (file) {upload([file]);file = null;}
    }

    function sampleFolder() {
      show(title,`<div class="request-view">
        <section id="sample-folder" aria-label="Учебная папка с одной фотографией">
          <div class="folder-title"><span aria-hidden="true"></span>Заявки
            <button id="close-folder" aria-label="Закрыть папку">${icon('close')}</button>
          </div>
          <div class="folder-path">Документы ${icon('next')} Заявки</div>
          <button id="sample-file" draggable="true" aria-describedby="sample-guide">${photo}Заявка.jpg</button>
          <div class="folder-foot">1 элемент</div>
        </section>
        <div id="drop-zone" class="sample-target">
          ${icon('upload')}
          <b id="sample-guide">Перемести файл в эту область</b>
          <small>Или нажмите на фото заявки</small>
        </div>
        <small>Демо с готовым фото. Файлы на вашем устройстве не открываются.</small>
        <svg class="transfer-arrow" aria-hidden="true" viewBox="0 0 160 114" preserveAspectRatio="none">
          <path d="M6 8 C78 8 58 92 151 92 M132 75 L152 92 L131 108" vector-effect="non-scaling-stroke"/>
        </svg></div>`);
      const source = $('sample-file');
      const target = $('drop-zone');
      $('close-folder').onclick = () => {choose(); $('choose-file').focus();};
      source.onclick = recognize;
      let dragging = false;
      source.ondragstart = event => {
        dragging = true;
        event.dataTransfer.setData('text/plain','Заявка.jpg');
        event.dataTransfer.effectAllowed = 'copy';
      };
      source.ondragend = () => {dragging = false; target.classList.remove('over');};
      target.ondragover = event => {
        if (!dragging) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'copy';
        target.classList.add('over');
      };
      target.ondragleave = event => {
        if (!target.contains(event.relatedTarget)) target.classList.remove('over');
      };
      target.ondrop = event => {
        event.preventDefault();
        if (dragging) recognize();
      };
      source.focus({preventScroll:true});
    }

    // Только демонстрация на известном образце. Нет доступа к диску и отправки в OCR.
    function recognize() {
      show(title,`<div class="request-view" id="recognizing" role="status">
        ${photo}<b>Распознаю текст</b><small>Учебный пример</small>
      </div>`);
      const progress = $('recognizing');
      setTimeout(() => {
        if (dialog.open && progress.isConnected) review(parseLines(sample),'Распознано 3 из 4 позиций. Просим проверить.',true);
      },2000);
    }

    function review(lines, hint, fromPhoto = false) {
      show(title,`<div class="request-view">${back('Выбрать другой файл')}
        ${fromPhoto ? `<div id="recognized" role="status">${icon('info')}
          <div><b>Частично распознано</b><span>${safe(hint)}</span>
          <span>Четвёртая строка на фото размыта. Её можно вписать вручную.</span></div></div>
          <details class="sample-compare"><summary>Сверить с фото заявки</summary>${photo}</details>`
          : `<p>${safe(hint)}</p>`}
        <form id="review-items" novalidate>
          <div id="import-lines"></div>
          <button class="add-request" id="more-items" type="button">${icon('plus')}${fromPhoto ? 'Вписать позицию вручную' : 'Добавить строку'}</button>
          <div id="review-status" role="status"></div>
          <small>${parent ? 'Дополнение сохранится отдельно. Состав заявки и суммы счетов не изменятся.' : fromPhoto ? 'Учебная отправка. В заявку войдут только строки из списка. Продавец их не получит.' : 'Только в «Моих заказах» до обновления страницы. Продавцу ничего не отправляется.'}</small>
          <button class="primary" id="create-request">${parent ? 'Сохранить дополнение' : fromPhoto ? 'Отправить заявку' : 'Создать заявку'}</button>
        </form></div>`);
      const container = $('import-lines');
      const form = $('review-items');
      $('import-back').onclick = choose;
      function update() {
        let hint = '';
        const rows = [...container.children];
        rows.forEach((row,i) => {
          row.querySelector('.line-index').textContent = i+1;
          const remove = row.querySelector('button');
          remove.setAttribute('aria-label','Убрать строку ' + (i+1));
          remove.disabled = rows.length === 1;
          const fields = [...row.querySelectorAll('input,select')];
          const errors = rowProblems(Object.fromEntries(fields.map(field=>[field.className,field.value])), i+1);
          for (const field of fields) {
            const problem = errors[field.className];
            field.setAttribute('aria-invalid',String(!!problem));
            if (problem && !hint) hint = problem;
          }
        });
        $('more-items').disabled = rows.length >= limit;
        $('review-status').textContent = hint || 'Позиций — ' + rows.length + '. Все поля заполнены.';
        $('review-status').classList.toggle('missing', !!hint);
        $('create-request').disabled = !!hint || !rows.length;
      }
      function append(line) {
        const row = document.createElement('div');
        row.className = 'import-row';
        row.innerHTML = `<span class="line-index"></span>
          <label>Наименование<input class="name" maxlength="300" autocomplete="off"></label>
          <label>Количество<input class="quantity" inputmode="decimal" maxlength="12" autocomplete="off"></label>
          <label>Ед. измерения<select class="unit"></select></label>
          <button type="button">${icon('close')}</button>`;
        for (const field of row.querySelectorAll('input')) field.value = line[field.className] ?? '';
        const picker = row.querySelector('.unit');
        const unit = requestUnit(line.unit);
        for (const [value,label] of units) picker.add(new Option(label,value));
        if (!units.some(([value])=>value===unit)) picker.add(new Option(unit,unit));
        picker.value = unit;
        row.querySelector('button').onclick = () => {row.remove();update();};
        container.append(row);
        return row;
      }
      lines.forEach(append);
      $('more-items').onclick = () => {append(blank()).querySelector('.name').focus();update();};
      form.oninput = update;
      form.onsubmit = event => {
        event.preventDefault();
        if (!form.isConnected) return;
        update();
        if ($('create-request').disabled) return;
        const items = [...container.children].map((row,i)=>({
          id:i+1,clientName:row.querySelector('.name').value.trim(),
          quantity:row.querySelector('.quantity').value.trim().replace('.',','),
          unit:row.querySelector('.unit').value.trim(),
        }));
        const number = 'ДЕМО-' + String(list.length + 1).padStart(3,'0');
        list.unshift({number,parent,items,fromPhoto});
        if (parent) renderSupplements();
        details(number);
      };
      update();
    }
    choose();
  }

  function details(number) {
    const order = list.find(item => item.number === number);
    if (!order) return;
    show((order.parent ? 'Дополнение № ' : 'Заявка № ') + order.number,`<div id="created-request" class="request-view">
      ${order.fromPhoto && !order.parent ? `<div class="sample-sent" role="status">${icon('check')}Заявка отправлена, мы скоро вам ответим</div>
        <p>Учебная отправка. Заявка осталась в этом браузере. Продавец её не получит.</p>`
        : `<b>${order.parent ? 'К заявке № ' + order.parent : 'Учебная заявка создана'} · ${order.number}</b>
        <p>${order.parent ? 'Новые позиции не входят в исходный счёт.' : 'Цены и сроки появятся после подбора.'} Продавцу ничего не отправлено.</p>`}
      <ol>${order.items.map(item=>`<li><span>${safe(item.clientName)}</span><b>${safe(item.quantity)} ${safe(unitLabel(item.unit))}</b></li>`).join('')}</ol>
      <small>Доступно до обновления страницы в разделе «Мои заказы».</small>
      <div class="created-actions">
        ${order.parent ? '<button class="primary" id="back-orders">Мои заказы</button>'
          : '<button class="primary" id="open-request" aria-haspopup="dialog">Перейти в заявку</button>'}
      </div></div>`);
    if (order.parent) $('back-orders').onclick = orders;
    else {
      attachNotice('open-request','request-notice','close-notice','Заявка № ' + order.number,
        'В рабочей версии покупатель перейдет на страницу этой заявки');
    }
  }

  function renderSupplements() {
    const node = $('supplements');
    node.hidden = false;
    node.innerHTML = list.filter(order=>order.parent).map(order=>
      `<button data-supplement="${order.number}">${icon('doc')}<span>Дополнение № ${order.number} · Позиций — ${order.items.length}
        <small>Не отправлено. В исходный список и счёт не входит.</small></span>${icon('next')}</button>`).join('');
    node.onclick = e => {
      const btn = e.target.closest('[data-supplement]');
      if (btn) details(btn.dataset.supplement);
    };
  }

  const overlay = $('file-drop');
  window.addEventListener('dragover',event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    if (!dialog.open && !$('cabinet').hidden) overlay.hidden = false;
  });
  window.addEventListener('dragleave',event => {if (!event.relatedTarget) overlay.hidden=true;});
  window.addEventListener('drop',event => {
    if (!event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    overlay.hidden = true;
    if (!dialog.open && !$('cabinet').hidden) {
      if (event.dataTransfer.files.length === 1) start({file:event.dataTransfer.files[0]});
      else { start(); $('import-error').textContent = 'Перетащите один файл.'; }
    }
  });
  return { list, start, details };
}
