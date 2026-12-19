// Отдельный поток для XLSX. Получает байты одного файла, возвращает текст первого листа.
import { CFB, parse_zip, utils } from './vendor/xlsx.mjs';

const maxBytes = 20 * 1024 * 1024;
const maxRows = 2000;
const maxColumns = 100;
const maxCells = 50_000;
const damaged = 'Не удалось прочитать Excel. Сохраните таблицу как обычную книгу .xlsx без пароля.';
const tooLarge = 'Большая таблица. Оставьте до 2 000 строк, 100 столбцов и 50 000 ячеек на первом листе.';
class WorkbookError extends Error {}

const crcTable = Uint32Array.from({length: 256}, (_, n) => {
  for (let i = 0; i < 8; i++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});
function crc32(data) {
  let sum = -1;
  for (const byte of data) sum = crcTable[(sum ^ byte) & 255] ^ (sum >>> 8);
  return (sum ^ -1) >>> 0;
}

// XLSX — ZIP. Читаем каталог, затем распаковываем только нужные части в
// ограниченные буферы. Заявленный размер не заменяет проверку фактического.
async function unpack(source, method, size) {
  if (method === 0 && source.length === size) return source;
  if (method !== 8) throw new WorkbookError(damaged);
  const stream = new Response(source).body.pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const data = new Uint8Array(size);
  let used = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    if (used + value.length > size) {
      await reader.cancel();
      throw new WorkbookError(damaged);
    }
    data.set(value, used);
    used += value.length;
  }
  if (used !== size) throw new WorkbookError(damaged);
  return data;
}

const parts = /^(?:\[Content_Types\]\.xml|xl\/(?:workbook\.xml|_rels\/workbook\.xml\.rels|styles\.xml|sharedStrings\.xml|worksheets\/sheet\d*\.xml|metadata\.xml))$/;
async function spreadsheetParts(buffer) {
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const u16 = offset => view.getUint16(offset, true);
  const u32 = offset => view.getUint32(offset, true);
  let end = bytes.length - 22;
  const last = Math.max(0, end - 65535);
  while (end >= last && u32(end) !== 0x06054b50) end--;
  if (end < last || end + 22 + u16(end + 20) !== bytes.length || u32(0) !== 0x04034b50 ||
      u32(end + 4) || u16(end + 8) !== u16(end + 10)) throw new WorkbookError(damaged);
  const entries = u16(end + 10);
  const directory = u32(end + 16);
  if (entries > 256 || directory + u32(end + 12) !== end) throw new WorkbookError(damaged);

  const zip = CFB.utils.cfb_new();
  const seen = new Set();
  const utf8 = new TextDecoder('utf-8', {fatal: true});
  let expanded = 0;
  let cursor = directory;
  for (let i = 0; i < entries; i++) {
    if (cursor + 46 > end || u32(cursor) !== 0x02014b50 || u16(cursor + 8) & 0x2041) {
      throw new WorkbookError(damaged);
    }
    const method = u16(cursor + 10);
    const crc = u32(cursor + 16);
    const packed = u32(cursor + 20), size = u32(cursor + 24);
    const nameSize = u16(cursor + 28);
    const local = u32(cursor + 42);
    const name = utf8.decode(bytes.subarray(cursor + 46, cursor + 46 + nameSize));
    cursor += 46 + nameSize + u16(cursor + 30) + u16(cursor + 32);
    expanded += size;
    if (expanded > maxBytes) throw new WorkbookError('После распаковки файл Excel превышает 20 МБ. Оставьте только нужную таблицу.');
    if (cursor > end || seen.has(name) || local + 30 > directory ||
        u32(local) !== 0x04034b50 || u16(local + 8) !== method) throw new WorkbookError(damaged);
    seen.add(name);
    if (/^xl\/(?:vbaProject\.bin|macrosheets\/)/i.test(name)) {
      throw new WorkbookError('Сохраните книгу в формате .xlsx без макросов.');
    }
    if (!parts.test(name)) continue;
    const start = local + 30 + u16(local + 26) + u16(local + 28);
    if (start + packed > directory || utf8.decode(bytes.subarray(local + 30, local + 30 + u16(local + 26))) !== name) {
      throw new WorkbookError(damaged);
    }
    const data = await unpack(bytes.subarray(start, start + packed), method, size);
    if (crc32(data) !== crc) throw new WorkbookError(damaged);
    const xml = utf8.decode(data);
    if (/<!DOCTYPE|<!ENTITY|\0/i.test(xml) ||
        (name === '[Content_Types].xml' && /<Override\b[^>]*macroEnabled/i.test(xml))) {
      throw new WorkbookError('Используйте обычный файл .xlsx без макросов и встроенного кода.');
    }
    if (name.startsWith('xl/worksheets/')) {
      // Гиперссылки не нужны для списка товаров. Не даём обработчику
      // разворачивать ссылку на диапазон в миллионы отдельных ячеек.
      if (/<(?:\w+:)?hyperlink\b[^>]*\bref\s*=\s*["'][^"']*:/i.test(xml)) {
        throw new WorkbookError('Уберите ссылки на диапазоны ячеек и повторите загрузку.');
      }
      let cells = 0;
      for (const _ of xml.matchAll(/<(?:\w+:)?c\b/g)) {
        if (++cells > maxCells) throw new WorkbookError(tooLarge);
      }
    }
    CFB.utils.cfb_add(zip, name, data);
  }
  if (cursor !== end || !seen.has('xl/workbook.xml') || !seen.has('[Content_Types].xml')) {
    throw new WorkbookError(damaged);
  }
  return zip;
}

async function readSheet(buffer) {
  const zip = await spreadsheetParts(buffer);
  // Читаем только значения. Для формул доступен лишь ранее сохранённый результат.
  const book = parse_zip(zip, {
    sheets: 0, sheetRows: maxRows + 1, cellFormula: false, cellHTML: false,
    cellText: false, cellStyles: false, bookVBA: false, bookDeps: false,
  });
  const sheet = book.Sheets[book.SheetNames[0]];
  if (!sheet) throw new WorkbookError(damaged);
  if (!sheet['!ref']) return [];
  const {s, e} = utils.decode_range(sheet['!fullref'] || sheet['!ref']);
  if (e.r >= maxRows || e.c >= maxColumns || (e.r - s.r + 1) * (e.c - s.c + 1) > maxCells) {
    throw new WorkbookError(tooLarge);
  }
  const output = [];
  let length = 0;
  for (let row = s.r; row <= e.r; row++) {
    const fields = [];
    for (let column = s.c; column <= e.c; column++) {
      const cell = sheet[utils.encode_cell({r: row, c: column})];
      const value = cell && cell.t !== 'e' ? String(cell.v ?? '').trim() : '';
      length += value.length;
      if (length > 1_000_000) throw new WorkbookError(tooLarge);
      fields.push(value);
    }
    if (fields.some(Boolean)) output.push(fields);
  }
  return output;
}

self.onmessage = async ({data}) => {
  try {
    const rows = await readSheet(data);
    self.postMessage(rows.length ? {rows} : {error: 'Первый лист пуст. Выберите файл с товарами на первом листе.'});
  } catch (error) {
    self.postMessage({error: error instanceof WorkbookError ? error.message : damaged});
  }
};
