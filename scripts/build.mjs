import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { projectOrder } from '../src/order.mjs';
import { methods } from '../src/delivery.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const dist = join(root, 'site');
const folders = ['items','fonts','vendor'];
const vendorFiles = {
  'vendor/sources.txt': 'ac120e120e8db4dbd5db84fd76258b130c711697e407aaef2a02db2241f2695c',
  'vendor/pdf.min.mjs': '27fc2a057a00f92a4334ad06e17dbd7259912954e9fb7f76400bcca5fd190a9c',
  'vendor/pdf.worker.min.mjs': '1baa1844c89c80a5b2797c916e75ab29254be46d8e9cb53cb6364d7aad84be36',
  'vendor/pdf-license.txt': '0d542e0c8804e39aa7f37eb00da5a762149dc682d7829451287e11b938e94594',
  'vendor/xlsx.mjs': '1a0fb062ee9781b13f6687371b202aaefc53b6ce55b530c027e01f9c087b77db',
  'vendor/xlsx-license.txt': '4d2a38ac35cda06a555c84074a819d413339cd3691b822cae50f8f322fe01f64',
};
const sources = [
  ...Object.keys(vendorFiles),
  'src/request.mjs','src/request.css','src/import-lines.mjs','src/document-reader.mjs','src/read-worker.mjs',
  'public/index.html', 'public/icon.svg', 'public/order.json', 'public/invoice-demo.pdf', 'public/request-sample.jpg',
  ...Array.from({ length: 10 }, (_, i) => `public/items/${i + 1}.svg`),
  'public/fonts/inter-cyrillic-wght-normal.woff2', 'public/fonts/inter-latin-wght-normal.woff2',
  'public/fonts/OFL.txt', 'src/app.mjs', 'src/style.css', 'src/notifications.mjs', 'src/pagination.mjs',
  'src/search.mjs', 'src/delivery.mjs', 'src/invoice-print.mjs', 'src/invoice-print.css',
  'src/history.mjs', 'src/history.css', 'src/history-data.mjs', 'src/chat.mjs',
  'public/invoice-853710.pdf', 'public/invoice-853525.pdf',
  'public/invoice-supplement.pdf',
  'public/invoice-paid-supplement.pdf',
  'public/manifest.webmanifest',
  ...methods.map(({id}) => `public/invoice-${id}.pdf`),
  ...methods.map(({id}) => `public/invoice-paid-${id}.pdf`),
  ...methods.map(({id}) => `public/invoice-first4-${id}.pdf`),
];
const types = {
  '.html': 'text/html; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.pdf': 'application/pdf',
};

const invoiceHashes = {
  'public/invoice-paid-supplement.pdf': '167c80041f69c2b8cb333659f2c9d394b514a0b9e6e3e107515d16977e1c1897',
  'public/invoice-supplement.pdf': 'ffae45f3261db05fa5e5798a58828eba5a5296b231da4c87b4ab46957ab24bbc',
  'public/invoice-first4-pickup.pdf': '790466d29179697f65010f34a48c78622b4bf0710921f89313756175f2e14068',
  'public/invoice-first4-cdek.pdf': 'b914638ef77b184b9ff8c1468a9d52a0568dcbf10da1a7d6614d3cfa80d4dea2',
  'public/invoice-first4-express.pdf': '2130be19b40bc6c034aae3226b692114a1cb437412f67c30b17e50202da9f0ae',
  'public/invoice-paid-pickup.pdf': '287cb73953902b18b01a10593fc16e3a3b7f681d67a81e8c275dc03a0eac8268',
  'public/invoice-paid-cdek.pdf': '2ea616ed1a08cb5544b3a27db5d03f30d2f5b81a020fb32d50e17eaa5c7d1393',
  'public/invoice-paid-express.pdf': 'be9726ab212327733b882aa9b7963338fea5dd6d356ad23e81c6a49be0a62f6b',
  'public/invoice-853710.pdf': 'c71caab763fbc07b3b88cedcfcbad08c4fb7e4b117cb88e5b2c0b218c4935659',
  'public/invoice-853525.pdf': '03c912e9c0be84557c9292c126dc9a5e69e0507d758efc21219cd36541b9b675',
  'public/invoice-demo.pdf': '2ef1a0789df8505bd1e3615409a79b0af3f1978f07ba7931021730a383d8c7fd',
  'public/invoice-pickup.pdf': '59a2aa080f4e2fb93ba1ac1344c62350f32501b7478c48b9526cab0daf2e68b1',
  'public/invoice-cdek.pdf': '37ef928509c451f2e711675310627ca1a7be74a99b9ec7779f5f16762724ddce',
  'public/invoice-express.pdf': '98f1c288a060fd604c52a85ebe3bc244feec6e54823b0e7ac3966aa4655c668e',
};

function verify(name, bytes) {
  const ext = extname(name);
  const invalid = () => { throw new Error(`Проверьте содержимое файла ${name}`); };
  if (!types[ext] || !bytes.length) invalid();
  if (ext === '.jpg') {
    if (createHash('sha256').update(bytes).digest('hex') !== '9bd399e9df18bb1200e78415afcf59eb5126bca3ba956c601d324db07e346322') invalid();
    return;
  }
  if (name.startsWith('vendor/')) {
    if (createHash('sha256').update(bytes).digest('hex') !== vendorFiles[name]) invalid();
    return;
  }
  if (ext === '.pdf') {
    // Оригинал для API и каждый вариант получения имеют отдельную контрольную сумму.
    const hash = createHash('sha256').update(bytes).digest('hex');
    if (hash !== invoiceHashes[name]) invalid();
    return;
  }
  if (ext === '.woff2') {
    if (bytes.length < 48 || bytes.toString('ascii', 0, 4) !== 'wOF2' || bytes.readUInt32BE(8) !== bytes.length) invalid();
    return;
  }

  const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
  if (!text || text.includes('\0')) invalid();
  if (ext === '.webmanifest' && JSON.parse(text).start_url !== './') invalid();
  if (ext === '.json') {
    const order = projectOrder(JSON.parse(text));
    if (order.number !== '853933' || order.invoice.number !== 'DEMO-853933' ||
        order.invoice.filename !== 'invoice-demo.pdf' || order.invoice.isTraining !== true ||
        order.payer.isFictional !== true || order.paymentStatus !== 'unpaid' ||
        order.totalKopecks !== 13_178_600 || order.processedCount !== 9 || order.totalCount !== 10 ||
        order.items.some((row, i) => row.id !== i + 1) || order.items[9].status !== 'pending') {
      throw new Error('Заявка не соответствует учебному счёту');
    }
  }
  if (ext === '.svg' && (!/<svg\b/i.test(text) || /<(script|foreignObject)\b|\son\w+\s*=|javascript:/i.test(text))) invalid();
  if (ext === '.html' && !/<html\b/i.test(text)) invalid();
  if (ext === '.txt' && !/SIL Open Font License/i.test(text)) invalid();
  if (['.css', '.mjs'].includes(ext) && text.startsWith('<')) invalid();
}

// Разрешаем повторную сборку, но не удаляем и не публикуем посторонние файлы.
function checkDestination(files) {
  for (const folder of ['', ...folders]) {
    const dir = join(dist, folder);
    const entry = lstatSync(dir, { throwIfNoEntry: false });
    if (!entry) continue;
    if (!entry.isDirectory()) throw new Error('Проверьте папку site');
    for (const item of readdirSync(dir, { withFileTypes: true })) {
      if (!folder && item.isDirectory() && folders.includes(item.name)) continue;
      const path = folder ? `${folder}/${item.name}` : item.name;
      if (!files.has(path) || !item.isFile() || lstatSync(join(dist, path)).nlink !== 1) {
        throw new Error('В site обнаружены посторонние файлы или ссылки. Сборка остановлена');
      }
    }
  }
}

export function build() {
  const files = new Map();
  for (const source of sources) {
    const path = join(root, source);
    if (!lstatSync(path, { throwIfNoEntry: false })?.isFile()) throw new Error(`Отсутствует файл ${source}`);
    const body = readFileSync(path);
    verify(source, body);
    if (source === 'public/order.json' || source === 'public/invoice-demo.pdf') continue;
    const name = source.startsWith('vendor/') ? source : source.slice(source.indexOf('/') + 1);
    files.set(name, { body, type: types[extname(name)] });
  }
  checkDestination(files);
  for (const dir of folders) mkdirSync(join(dist, dir), { recursive: true });
  for (const [name, { body }] of files) writeFileSync(join(dist, name), body);
  console.log(`Сборка готова. В site записано файлов — ${files.size}.`);
  return files;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    build();
  } catch (error) {
    console.error('Ошибка сборки.', error.message);
    process.exitCode = 1;
  }
}
