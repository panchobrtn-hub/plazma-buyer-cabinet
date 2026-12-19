import { parseLines, textRows } from './import-lines.mjs';

const $ = id => document.getElementById(id);
const limit = 100;
const blank = () => ({name:'',quantity:'',unit:''});
const maxSize = 5 * 1024 * 1024;
const sample = [
  ['Наименование','Количество','Ед. изм.'],
  ['Муфта DN110','8','шт.'],
  ['Труба DN160','2','м'],
  ['Тройник DN160/110 45°','4','шт.'],
];

function valid(field, raw) {
  const value = raw.trim();
  if (field === 'name') return value.length > 0 && value.length <= 300;
  if (field === 'unit') return value.length > 0 && value.length <= 20;
  return /^\d{1,7}([.,]\d{1,4})?$/.test(value) && Number(value.replace(',','.')) > 0;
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
  function start({parent = '',file} = {}) {
    const title = parent ? 'Добавить позиции' : 'Новая заявка';
    const intro = parent
      ? 'Дополнение к заявке № ' + parent + '. Новые товары пока без цены. Текущий счёт и исходный список не изменятся.'
      : 'Загрузите список партнёра. Проверьте товары и количество перед созданием заявки.';
    const back = label => '<button type="button" class="history-back" id="import-back">' + icon('next') + label + '</button>';
    const exampleButtons = `<div class="request-examples"><small>Учебные примеры</small>
      <button id="complete-sample">Распознано полностью</button><button id="check-sample">Нужно уточнение</button></div>`;

    function choose() {
      show(title, `<div class="request-view">
        <p>${intro}</p>
        <div id="drop-zone">
          ${icon('upload')}<b>Перетащите файл сюда</b>
          <small>Excel (.xlsx), PDF, CSV, TXT · До 5 МБ и 100 позиций</small>
          <button class="primary" id="choose-file">Выбрать файл</button>
          <input hidden type="file" id="import-file" accept=".xlsx,.pdf,.csv,.txt,.tsv,.png,.jpg,.jpeg,.webp,.tif,.tiff,.heic,.bmp">
        </div>
        <small>Читаем первый лист Excel или до 10 страниц PDF с текстом. Для фото и сканов доступен пример проверки. Цены не переносим. Файл остаётся в браузере.</small>
        <div id="import-progress" role="status"></div><div id="import-error" role="alert"></div>
        <div id="scan-info" hidden>
          <b>Для этого документа нужно онлайн-распознавание</b>
          <p>Для фото, сканов и рукописных заявок есть проверенные на практике инструменты. В демо они не подключены. Документ не отправлен. Введите позиции вручную или посмотрите пример проверки.</p>
        </div>
        <button class="add-request" id="manual-items">${icon('plus')}Ввести вручную</button>
        ${exampleButtons}</div>`);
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
        $('import-progress').textContent = 'Проверяем документ…';
        try {
          const lines = await extract(files[0]);
          if (!dialog.open || !input.isConnected) return;
          if (lines) review(lines,'Сверьте строки с документом. При необходимости исправьте или добавьте позиции.');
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
            $('import-progress').textContent = '';
          }
        }
      };
      $('choose-file').onclick = () => input.click();
      input.onchange = () => upload(input.files);
      zone.ondragover = event => {event.preventDefault(); zone.classList.add('over');};
      zone.ondragleave = () => zone.classList.remove('over');
      zone.ondrop = event => {
        event.preventDefault();
        event.stopPropagation();
        zone.classList.remove('over');
        upload(event.dataTransfer.files);
      };
      $('manual-items').onclick = () => review([blank()],'Укажите название, количество и единицу измерения.');
      $('complete-sample').onclick = () => review(parseLines(sample),'Учебный пример. Все поля распознаны. Проверьте список.');
      $('check-sample').onclick = () => {
        const lines = parseLines(sample);
        lines[1].quantity = '';
        review(lines,'Учебный пример. Уточните количество трубы. В исходном документе указано 2 м.');
      };
      if (file) {upload([file]);file = null;}
    }

    function review(lines, hint) {
      show(title,`<div class="request-view">${back('Выбрать другой файл')}
        <p>${safe(hint)}</p>
        <form id="review-items" novalidate>
          <div id="import-lines"></div>
          <button class="add-request" id="more-items" type="button">${icon('plus')}Добавить строку</button>
          <div id="review-status" role="status"></div>
          <small>Только в «Моих заказах» до обновления страницы. Продавцу ничего не отправляется.</small>
          <button class="primary" id="create-request">${parent ? 'Сохранить дополнение' : 'Создать заявку'}</button>
        </form></div>`);
      const container = $('import-lines');
      const form = $('review-items');
      $('import-back').onclick = choose;
      function update() {
        let count = 0;
        const rows = [...container.children];
        rows.forEach((row,i) => {
          row.querySelector('.line-index').textContent = i+1;
          const remove = row.querySelector('button');
          remove.setAttribute('aria-label','Убрать строку ' + (i+1));
          remove.disabled = rows.length === 1;
          let check = false;
          for (const field of row.querySelectorAll('input')) {
            const invalid = !valid(field.className,field.value);
            field.setAttribute('aria-invalid',String(invalid));
            if (invalid) check = true;
          }
          if (check) count++;
        });
        $('more-items').disabled = rows.length >= limit;
        $('review-status').textContent = count ? 'Проверьте выделенные поля. Строк для уточнения — ' + count :
          'Позиций — ' + rows.length + '. Все поля заполнены.';
        $('review-status').classList.toggle('missing', !!count);
        $('create-request').disabled = !!count || !rows.length;
      }
      function append(line) {
        const row = document.createElement('div');
        row.className = 'import-row';
        row.innerHTML = `<span class="line-index"></span>
          <label>Наименование<input class="name" maxlength="300" autocomplete="off"></label>
          <label>Кол-во<input class="quantity" inputmode="decimal" maxlength="12" autocomplete="off"></label>
          <label>Ед. изм.<input class="unit" maxlength="20" placeholder="шт." autocomplete="off"></label>
          <button type="button">${icon('close')}</button>`;
        for (const field of row.querySelectorAll('input')) field.value = line[field.className] ?? '';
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
        list.unshift({number,parent,items});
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
      <b>${order.parent ? 'К заявке № ' + order.parent : 'Учебная заявка создана'} · ${order.number}</b>
      <p>${order.parent ? 'Новые позиции не входят в исходный счёт.' : 'Цены и сроки появятся после подбора.'} Продавцу ничего не отправлено.</p>
      <ol>${order.items.map(item=>`<li><span>${safe(item.clientName)}</span><b>${safe(item.quantity)} ${safe(item.unit)}</b></li>`).join('')}</ol>
      <small>Доступно до обновления страницы в разделе «Мои заказы».</small>
      <button class="primary" id="back-orders">Мои заказы</button></div>`);
    $('back-orders').onclick = orders;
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
