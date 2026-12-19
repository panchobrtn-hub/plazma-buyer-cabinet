import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { after, before, test } from 'node:test';
import api from '../backend/api.cjs';
import { projectOrder } from '../src/order.mjs';
import { previewSupplement } from '../scripts/supplement.mjs';

const source = JSON.parse(readFileSync(new URL('../public/order.json', import.meta.url), 'utf8'));
const order = '/api/orders/853933';
const invoice = order + '/invoice.pdf';
const supplement = order + '/supplement';
const pdfHash = '2ef1a0789df8505bd1e3615409a79b0af3f1978f07ba7931021730a383d8c7fd';
const price = JSON.stringify({ unitPriceKopecks: 50_000 });
const jsonType = /^application\/json(?:;|$)/i;
let server;

before(async () => {
  const { handleApi } = await api.mount();
  server = createServer(async (req, res) => {
    // Только тестовый сервер выбирает контекст, в приложении его передаёт площадка.
    const ctx = req.headers['x-test-no-context'] ? {} : { key: { id: 'demo', open: true } };
    try {
      await handleApi(req, res, new URL(req.url, 'http://localhost'), ctx);
    } catch (error) {
      res.destroy(error);
    }
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
});

after(async () => {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
});

// Адрес фиксирован, порт выдаёт ОС. Клиент не следует за перенаправлениями.
async function call(path, status, { method = 'GET', body, type, denied = false } = {}) {
  const headers = {};
  if (denied) headers['x-test-no-context'] = '1';
  if (type) headers['content-type'] = type;
  if (body !== undefined) headers['content-length'] = Buffer.byteLength(body);
  const req = request({
    host: '127.0.0.1', port: server.address().port, path, method, headers,
    agent: false, signal: AbortSignal.timeout(5000),
  });
  const response = once(req, 'response');
  req.end(body);
  const [res] = await response;
  const chunks = [];
  for await (const chunk of res) chunks.push(chunk);
  const data = Buffer.concat(chunks);
  assert.equal(res.statusCode, status, method + ' ' + path);
  assert.match(res.headers['cache-control'] ?? '', /(?:^|,)\s*no-store\s*(?:,|$)/i);
  if (method === 'HEAD') assert.equal(data.length, 0);
  return { headers: res.headers, data };
}

async function json(path, options) {
  const { headers, data } = await call(path, 200, options);
  assert.match(headers['content-type'] ?? '', jsonType);
  return JSON.parse(data.toString('utf8'));
}

const post = (body, type = 'application/json') => ({ method: 'POST', body, type });

test('GET и HEAD подтверждают готовность сервера и версию API', async () => {
  assert.deepEqual(await json('/api/health'), { ok: true, version: '1.1.0' });
  const { headers } = await call('/api/health', 200, { method: 'HEAD' });
  assert.match(headers['content-type'] ?? '', jsonType);
});

test('Заявка по умолчанию и три этапа совпадают с расчётом, предыдущие состояния не влияют на результат', async () => {
  for (const stage of [undefined, 'received', 'selecting', 'partial']) {
    const expected = projectOrder(source, stage);
    if (expected.invoice) expected.invoice.url = '.' + invoice;
    const path = stage ? order + '?stage=' + stage : order;
    assert.deepEqual(await json(path), expected);
  }
});

test('Счёт скачивается как PDF, содержимое совпадает с выданным учебным документом', async () => {
  for (const method of ['HEAD', 'GET']) {
    const { headers, data } = await call(invoice, 200, { method });
    assert.match(headers['content-type'] ?? '', /^application\/pdf(?:;|$)/i);
    assert.match(headers['content-disposition'] ?? '', /^attachment(?:;|$)/i);
    if (method === 'GET') assert.equal(createHash('sha256').update(data).digest('hex'), pdfHash);
  }
});

test('Повторные расчёты независимы и не меняют статус, исходную заявку и PDF', async () => {
  const original = await json(order);
  const first = await json(supplement, post(price));
  assert.deepEqual(first, previewSupplement(source, 10, 50_000));
  assert.equal(first.proposal.amount, 200_000);
  assert.equal(first.combinedKopecks, 13_378_600);
  assert.equal(first.needsConfirmation, true);
  const other = await json(supplement, post('{"unitPriceKopecks":50001}'));
  assert.deepEqual(other, previewSupplement(source, 10, 50_001));
  assert.deepEqual(await json(supplement, post(price)), first);
  assert.deepEqual(await json(order), original);
  const { data } = await call(invoice, 200);
  assert.equal(createHash('sha256').update(data).digest('hex'), pdfHash);
});

test('Без контекста демо заявка, счёт и расчёт недоступны', async () => {
  await call(order, 403, { denied: true });
  await call(invoice, 403, { denied: true });
  await call(supplement, 403, { ...post(price), denied: true });
});

test('Неизвестный адрес, недопустимый этап и неправильный метод различаются', async () => {
  await call('/api/orders/853934', 404);
  await call(order + '/unknown', 404);
  await call(order + '?stage=unknown', 400);
  await call(order, 405, post(price));
  await call(invoice, 405, post(price));
  await call(supplement, 405);
  await call('/api/health', 405, post(price));
});

test('В расчёте принимается только заданное поле с положительной целой ценой в копейках', async () => {
  for (const body of [
    '', '{', 'null', '[]', '{}', '50000', '{"itemId":1,"unitPriceKopecks":50000}',
    ...[null, true, '50000', 0, -1, 1.5, Number.MAX_SAFE_INTEGER]
      .map(unitPriceKopecks => JSON.stringify({ unitPriceKopecks })),
  ]) {
    await call(supplement, 400, post(body));
  }
  await call(supplement, 415, { method: 'POST', body: price });
  await call(supplement, 415, post(price, 'text/plain'));
});

test('Ограничение тела запроса составляет 1024 байта включительно', async () => {
  const atLimit = price.padEnd(1024);
  assert.deepEqual(await json(supplement, post(atLimit)), previewSupplement(source, 10, 50_000));
  await call(supplement, 413, post(atLimit + ' '));
  assert.deepEqual(await json(supplement, post(price)), previewSupplement(source, 10, 50_000));
});
