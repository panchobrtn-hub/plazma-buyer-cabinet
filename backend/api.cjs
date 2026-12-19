'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');

const route = '/api/orders/853933';
const invoice = route + '/invoice.pdf';
const supplement = route + '/supplement';
const limit = 1024;
const expectedPdf = '2ef1a0789df8505bd1e3615409a79b0af3f1978f07ba7931021730a383d8c7fd';

// Единственный учебный снимок. Идентификаторы из URL никогда не превращаются в пути.
function readSnapshot() {
  const dir = path.join(__dirname, '..', 'public');
  const order = JSON.parse(fs.readFileSync(path.join(dir, 'order.json'), 'utf8'));
  const pdf = fs.readFileSync(path.join(dir, 'invoice-demo.pdf'));
  if (order.number !== '853933' || order.payer.isFictional !== true ||
      order.invoice.isTraining !== true || order.invoice.number !== 'DEMO-853933' ||
      order.items.length !== 10 || order.items[9].status !== 'pending' ||
      order.totalKopecks !== 13178600 || createHash('sha256').update(pdf).digest('hex') !== expectedPdf) {
    throw new Error('Расхождение в комплекте учебной заявки');
  }
  return {order, pdf};
}

async function readPrice(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({destroyOnReturn:false})) {
    size += chunk.length;
    if (size > limit) return {status:413};
    chunks.push(chunk);
  }
  let data;
  try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { return {status:400}; }
  if (!data || Object.keys(data).length !== 1 ||
      !Number.isSafeInteger(data.unitPriceKopecks) || data.unitPriceKopecks < 1 ||
      data.unitPriceKopecks > 999_999_999_999) return {status:400};
  return {value:data.unitPriceKopecks};
}

exports.mount = function mount() {
  const {order,pdf} = readSnapshot();
  // Площадка загружает модули синхронно. Импорты ESM разрешаются при первом запросе.
  let models;
  async function handleApi(req,res,url,ctx) {
    function respond(status,data,headers={}) {
      req.resume();
      const bytes = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data));
      res.writeHead(status,{
        'Content-Type':'application/json; charset=utf-8',
        'Content-Length':bytes.length,
        'X-Content-Type-Options':'nosniff',
        'Cache-Control':'private, no-store',
        ...headers,
      });
      res.end(req.method === 'HEAD' ? undefined : bytes);
    }
    const reject = (status,error) => respond(status,{error});
    if (!ctx?.key?.id) return reject(403,'Нет доступа к демонстрации');
    const pathname = url.pathname;
    if (![route,invoice,supplement,'/api/health'].includes(pathname)) {
      return reject(404,'Ресурс не найден');
    }
    const allowed = pathname === supplement ? ['POST'] : ['GET','HEAD'];
    if (!allowed.includes(req.method)) {
      return respond(405,{error:'Метод недоступен'},{Allow:allowed.join(', ')});
    }
    if ([...url.searchParams.keys()].some(k => k !== 'stage' || pathname !== route) ||
        url.searchParams.getAll('stage').length > 1) return reject(400,'Неверные параметры');
    try {
      models ??= Promise.all([import('../src/order.mjs'),import('../scripts/supplement.mjs')]);
      const [{projectOrder},{previewSupplement}] = await models;
      if (pathname === route) {
        const stage = url.searchParams.get('stage') ?? 'partial';
        if (!['received','selecting','partial'].includes(stage)) return reject(400,'Неизвестный этап');
        const result = projectOrder(order,stage);
        if (result.invoice) result.invoice.url = '.' + invoice;
        return respond(200,result);
      }
      if (pathname === supplement) {
        if (req.headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') {
          return reject(415,'Ожидается JSON');
        }
        if (Number(req.headers['content-length']) > limit) return reject(413,'Запрос слишком большой');
        const input = await readPrice(req);
        if (input.status) return reject(input.status,'Укажите цену за одну штуку в копейках');
        return respond(200,previewSupplement(order,10,input.value));
      }
      projectOrder(order);
      if (pathname === invoice) return respond(200,pdf,{
        'Content-Type':'application/pdf',
        'Content-Disposition':'attachment; filename="DEMO-853933.pdf"',
      });
      return respond(200,{ok:true,version:'1.1.0'});
    } catch {
      if (!res.headersSent) reject(503,'Заявка временно недоступна');
    }
  }
  return {handleApi,publicOk:()=>false};
};
