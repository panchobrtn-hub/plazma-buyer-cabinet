const clean = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const number = /^\d+(?:[.,]\d+)?$/;
const unitLabel = /^(?:шт(?:ук[аи]?)?|ед|компл(?:ект)?|набор|пар[аы]?|уп(?:ак(?:овка)?)?|кор(?:обка)?|пач(?:ка)?|рул(?:он)?|лист|меш(?:ок)?|катушка|баллон|бут|т|кг|г|мг|л|мл|(?:кв\.? |пог\.? |куб\.? )?[ксдм]?м[²³23]?|pcs?|kg|m[²³23]?)\.?$/i;

function columns(row) {
  const keys = row.map(value => value.toLowerCase().replace(/[^a-zа-яё]/g, ''));
  const name = keys.findIndex(key => /^(?:clientname|name|наименование(?:товара|товаров|продукции|позиции|номенклатуры)?|название(?:товара)?|товар(?:ы|поставщика|ыработыуслуги)?|номенклатура)$/.test(key));
  const quantity = row.findIndex(value => /^(?:quantity|qty|количество|кол[-‐‑– ]?во|кол\.?|к-?во)(?:$|[ ,(/])/i.test(value));
  const unit = keys.findIndex(key => /^(?:unit|ед|едизм|едизмерения|единица(?:измерения)?)$/.test(key));
  if (name >= 0 && (quantity >= 0 || unit >= 0 || keys.some(key => /^(?:цена|сумма|price|total)/.test(key)))) {
    const suffix = row[quantity]?.split(/[ ,(/]+/).pop().replace(/\)$/, '');
    return { name, quantity, unit, impliedUnit: unitLabel.test(suffix) ? suffix : '' };
  }
  return null;
}

function delimiter(text) {
  // Запятая внутри размера или описания трубы не обязательно разделяет колонки.
  const lines = text.split('\n', 24).filter(line => line.trim());
  for (const sep of ['\t', ';', ',']) {
    if (lines.some(line => line.includes(sep) && columns(line.split(sep)))) return sep;
  }
  const sample = lines[0] ?? '';
  if (sample.includes('\t')) return '\t';
  if (sample.includes(';')) return ';';
  const parts = sample.split(',').map(clean);
  if (/^"(?:[^"]|"")*",/.test(sample) || /^[^,]*\p{L}, *\d+(?:\.\d+)?$/u.test(sample) ||
      (parts.length >= 3 && (unitLabel.test(parts[1]) || unitLabel.test(parts[2])))) return ',';
  return '';
}

// CSV и TSV с удвоенными кавычками и переносами строк внутри ячейки.
export function textRows(text) {
  const source = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const separator = delimiter(source);
  const rows = [];
  let row = [], cell = '', quoted = false;
  for (let i = 0; i <= source.length; i++) {
    const c = source[i];
    if (!quoted && !cell && c === ' ') continue;
    if (c === '"' && (quoted || !cell)) {
      if (quoted && source[i + 1] === '"') { cell += '"'; i++; }
      else quoted = !quoted;
    } else if (c === undefined || (!quoted && (c === '\n' || c === separator))) {
      row.push(clean(cell));
      cell = '';
      if (c !== separator) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else cell += c;
  }
  if (quoted) throw new Error('В таблице не закрыты кавычки. Проверьте файл.');
  return rows;
}

function line(name, quantity = '', unit = '') {
  // В счёте количество и единица часто находятся в общей ячейке.
  if (/^\d{1,3}(?: \d{3})+(?:[.,]\d+)?$/.test(quantity)) quantity = quantity.replaceAll(' ', '');
  const pair = quantity.match(/^(\d+(?:[.,]\d+)?)\s*(\p{L}[\p{L}.²³23 ]{0,15})$/u);
  if (pair && unitLabel.test(pair[2])) {
    quantity = pair[1];
    unit ||= pair[2];
  }
  return { name, quantity: number.test(quantity) ? quantity.replace(',', '.') : '', unit };
}

function freeLine(text) {
  const name = text.replace(/^(?:\d{1,4}[.)]|[•–—-])\s+/, '');
  const suffix = name.match(/([ –—:])(\d{1,12}(?:[.,]\d{1,8})?) *([\p{L}. ]{0,15}[²³23]?)$/u);
  if (!suffix) return line(name);
  const [, separator, count, unit] = suffix;
  if (unit && !unitLabel.test(unit)) return line(name);
  const prefix = name.slice(0, suffix.index);
  const product = prefix.replace(/(?: -|[–—:]|кол-?во|количество)$/i, '').trim();
  // Без явного разделителя «Труба DN110, 3 м» описывает габарит, а не заказ трёх метров.
  if (separator === ' ' && prefix === product && (!unit || /^[ксдм]?м[²³23]?\.?$/i.test(unit))) return line(name);
  return line(product.replace(/,$/, ''), count, unit);
}

function unlabelled(row) {
  const index = row.findIndex(Boolean);
  const skip = /^\d+[.)]?$/.test(row[index]) ? 1 : 0;
  const [name, second = '', third = ''] = row.slice(index + skip);
  if (!name) return null;
  if (!second && !third) return freeLine(name);
  if (unitLabel.test(second)) return line(name, third, second);
  return line(name, second, unitLabel.test(third) ? third : '');
}

const summary = /^(?:итого?|всего|подытог|сумма|к оплате|в том числе|в т\. ч\.|ндс|товары [·:])(?:[ :]|$)/i;
const service = /^(?:доставка|самовывоз|услуги? (?:по )?доставк[еи]|транспортные услуги|перевозка|отгрузка|арт\.|учебный вариант|позиция №|отдельное начисление|срок после отгрузки)(?:[ :·]|$)/i;
const details = /^(?:заявка|сч[её]т|ведомость|поставщик|покупатель|плательщик|получатель|грузополучатель|реквизиты|банк|банковские|инн|кпп|бик|огрн|расч[её]тный сч[её]т|[рк]\s*\/\s*с|сч\.|ооо|ип|пао|оао|ао|зао|адрес|телефон|тел\.|e-?mail|руководитель|подпись|директор)(?:[ .:№-]|$)/i;
const flatHeader = /(?:наименование|товар).{0,80}(?:кол-?во|количество).{0,32}(?:цена|сумма)/i;
// У плоского текста PDF две последние колонки — денежные значения, их не импортируем.
const prices = /(?:^| )\d[\d ]{0,15}[.,]\d{2} \d[\d ]{0,15}[.,]\d{2}(?: ₽)?$/;

export function parseLines(rows) {
  const items = [];
  let header = null, flat = false, ended = false, previousName = '';
  for (const cells of rows) {
    const row = cells.map(clean);
    const first = row.find(Boolean);
    if (!first) continue;
    const nextHeader = columns(row);
    if (nextHeader || (row.length === 1 && flatHeader.test(first))) {
      if (!header && !flat) items.length = 0; // Служебная шапка документа до таблицы.
      header = nextHeader;
      flat = !header;
      ended = false;
      previousName = '';
      continue;
    }
    const label = header ? row[header.name] || first : first;
    if (summary.test(first) || summary.test(label)) {
      ended = Boolean(header || flat);
      continue;
    }
    if (ended || service.test(first) || details.test(first) || first.includes('@')) continue;
    // В узкой колонке PDF маркировка диаметра иногда переносится под строку товара.
    if ((flat || header?.name > 0) && row.length === 1 && items.length && /^(?:DN|Д[ун]|Ø) *\d+(?:[×хx/,]\d+)*$/i.test(first)) {
      items.at(-1).name += ' ' + first;
      continue;
    }
    let item;
    if (header) {
      if (!row[header.name]) continue;
      item = line(row[header.name], row[header.quantity], row[header.unit] || header.impliedUnit);
    } else if (flat) {
      const text = first.replace(/^\d+[.)]? +/, '');
      if (!prices.test(first)) {
        if (/^\d+[.)]? /.test(first)) previousName = text;
        continue;
      }
      // Извлечение PDF может перенести количество и цены на строку после артикула.
      item = previousName ? line(previousName, first.replace(prices, '')) : freeLine(text.replace(prices, ''));
      previousName = '';
    } else item = unlabelled(row);
    if (!item || !/\p{L}/u.test(item.name) || service.test(item.name) || details.test(item.name)) continue;
    if (items.length >= 100) throw new RangeError('В одной заявке можно распознать до 100 позиций. Разделите список на части.');
    items.push(item);
  }
  return items;
}
