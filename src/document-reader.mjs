// Оба формата читаются локально. Из файла возвращаются только строки текста.
const maxSize = 5 * 1024 * 1024;
const scan = 'В PDF есть страница без текстового слоя. Для скана понадобится распознавание текста.';
const invalidPDF = 'Не удалось прочитать PDF. Проверьте файл или сохраните его заново без пароля.';
const tooMuchText = 'В PDF слишком много текста. Сохраните только страницы со списком товаров.';
const workerFailure = 'Не удалось запустить чтение файла. Повторите попытку или введите позиции вручную.';

class DocumentError extends Error {}

// Позиции PDF.js задаются в точках. Допуск по высоте удерживает на одной
// строке текст разного кегля, широкие отступы отделяют столбцы таблицы.
function textRows(tokens) {
  const lines = [];
  for (const token of tokens.sort((a, b) => a.y - b.y || a.x - b.x)) {
    const line = lines.at(-1);
    if (line && token.y - line.y <= Math.max(1.5, Math.min(line.h, token.h) * 0.32)) {
      line.tokens.push(token);
    } else {
      lines.push({y: token.y, h: token.h, tokens: [token]});
    }
  }
  return lines.map(line => {
    const row = [];
    let right = 0;
    for (const {x, h, width, text} of line.tokens.sort((a, b) => a.x - b.x)) {
      const gap = x - right;
      if (!row.length || gap > Math.max(4, h * 0.65)) row.push(text);
      else row[row.length - 1] += (gap > h * 0.12 ? ' ' : '') + text;
      right = x + width;
    }
    return row;
  });
}

async function readPDF(pdfjs, port, buffer) {
  // Передаём порт своего локального worker. Не загружаем ссылки, вложения,
  // страницы в виде изображений, шрифты или сценарии документа.
  const worker = new pdfjs.PDFWorker({port, verbosity: 0});
  const task = pdfjs.getDocument({
    worker, data: new Uint8Array(buffer), isEvalSupported: false,
    enableXfa: false, disableFontFace: true, useSystemFonts: false,
    useWorkerFetch: false, disableAutoFetch: true, disableStream: true,
    disableRange: true, isOffscreenCanvasSupported: false, verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > 10) throw new DocumentError('Выберите PDF не более чем из 10 страниц.');
    if (!pdf.numPages) throw new DocumentError(invalidPDF);
    const rows = [];
    let chars = 0;
    let count = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      const viewport = page.getViewport({scale: 1});
      const reader = page.streamTextContent().getReader();
      const tokens = [];
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        for (const item of value.items) {
          const text = item.str?.trim();
          if (!text) continue;
          chars += text.length;
          count++;
          if (chars > 1_000_000 || count > 50_000) throw new DocumentError(tooMuchText);
          const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5]);
          tokens.push({x, y, text, width: item.width, h: item.height || 10});
        }
      }
      page.cleanup();
      if (!tokens.length) throw Object.assign(new DocumentError(scan), {code: 'SCAN'});
      rows.push(...textRows(tokens));
    }
    return rows;
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    if (error.name === 'PasswordException') throw new DocumentError('Для чтения нужен PDF без пароля.');
    throw new DocumentError(invalidPDF);
  } finally {
    await task.destroy();
    worker.destroy();
  }
}

function readExcel(worker, buffer) {
  return new Promise((resolve, reject) => {
    worker.onmessage = ({data}) => data.error ? reject(new DocumentError(data.error)) : resolve(data.rows);
    worker.postMessage(buffer, [buffer]);
  });
}

export async function readDocument(file) {
  const type = file?.name?.split('.').at(-1)?.toLowerCase();
  if (type !== 'xlsx' && type !== 'pdf') throw new Error('Выберите файл .xlsx или .pdf.');
  if (!file.size) throw new Error('Файл пуст. Выберите документ со списком товаров.');
  if (file.size > maxSize) throw new Error('Размер файла не должен превышать 5 МБ.');
  let worker, timer;
  try {
    const buffer = await file.arrayBuffer();
    const pdf = type === 'pdf';
    if (pdf && !new TextDecoder().decode(buffer.slice(0, 1024)).includes('%PDF-')) {
      throw new DocumentError(invalidPDF);
    }
    const pdfjs = pdf ? await import('./vendor/pdf.min.mjs') : null;
    const module = pdf ? './vendor/pdf.worker.min.mjs' : './read-worker.mjs';
    worker = new Worker(new URL(module, import.meta.url), {type: 'module'});
    const aborted = new Promise((_, reject) => {
      worker.onerror = worker.onmessageerror = () => reject(new DocumentError(workerFailure));
      timer = setTimeout(() => reject(new DocumentError(
        'Чтение заняло слишком много времени. Выберите файл поменьше или введите позиции вручную.'
      )), 20_000);
    });
    return await Promise.race([aborted, pdf ? readPDF(pdfjs, worker, buffer) : readExcel(worker, buffer)]);
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    throw new Error(workerFailure);
  } finally {
    clearTimeout(timer);
    worker?.terminate();
  }
}
