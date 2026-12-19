import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { projectOrder } from '../src/order.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json', import.meta.url), 'utf8'));
const early = {
  shippingEta: '2-3 рабочих дня после оплаты',
  count: 7, totalKopecks: 6_584_400, itemIds: [1, 2, 3, 4, 5, 6, 7],
};
const late = {
  shippingEta: '5-7 рабочих дней после оплаты',
  count: 2, totalKopecks: 6_594_200, itemIds: [8, 9],
};

test('Основной пример полностью сохраняет заявку и обе группы сроков', () => {
  const view = projectOrder(order);
  assert.deepEqual(view, { ...order, stage: 'partial', shippingGroups: [early, late] });
  assert.equal(view.processedCount, 9);
  assert.equal(view.totalCount, 10);
  assert.equal(view.totalKopecks, 13_178_600);
  assert.equal(view.invoice.number, 'DEMO-853933');
  assert.equal(view.paymentStatus, 'unpaid');
  assert.equal(view.items[9].status, 'pending');
  assert.equal(view.items[9].quantity, 4);
  assert.equal(view.items[9].lineTotalKopecks, null);
});

for (const [stage, matched, total] of [['received', 0, 0], ['selecting', 4, 5_473_400]]) {
  test(`Этап ${stage} сохраняет запрос и скрывает ещё не готовые предложения`, () => {
    const view = projectOrder(order, stage);
    assert.equal(view.stage, stage);
    assert.equal(view.processedCount, matched);
    assert.equal(view.totalCount, 10);
    assert.equal(view.totalKopecks, total);
    assert.equal(view.invoice, null);
    assert.equal(view.paymentStatus, null);
    assert.notEqual(view.processingNote, order.processingNote);
    assert.deepEqual(view.shippingGroups, matched
      ? [{ shippingEta: early.shippingEta, count: 4, totalKopecks: total, itemIds: [1, 2, 3, 4] }]
      : []);
    assert.deepEqual(view.items.slice(0, matched), order.items.slice(0, matched));
    for (const [index, row] of view.items.entries()) {
      if (index < matched) continue;
      const { id, clientName, quantity, unit } = order.items[index];
      assert.deepEqual(row, {
        id, clientName, quantity, unit, status: 'pending',
        supplierName: null, supplierSku: null, shippingEta: null,
        unitPriceKopecks: null, lineTotalKopecks: null,
      });
    }
  });
}

test('Повторное переключение и изменение копии не затрагивают исходную заявку', () => {
  const source = structuredClone(order);
  const first = projectOrder(source);
  first.payer.name = 'Другой покупатель';
  first.invoice.number = 'X';
  first.items[0].quantity = 100;
  first.shippingGroups[0].itemIds.pop();
  projectOrder(source, 'selecting');
  projectOrder(source, 'received');
  assert.deepEqual(source, order);
  assert.deepEqual(projectOrder(source), projectOrder(order));
});

test('Копейки не округляются, неизвестный срок не исключает цену из итога', () => {
  const source = structuredClone(order);
  const item = source.items[0];
  item.shippingEta = null;
  item.unitPriceKopecks += 1;
  item.lineTotalKopecks += item.quantity;
  source.totalKopecks += item.quantity;
  const view = projectOrder(source);
  assert.equal(view.totalKopecks, 13_178_608);
  assert.deepEqual(view.shippingGroups[0], {
    shippingEta: null, count: 1, totalKopecks: 1_630_408, itemIds: [1],
  });
});

test('Этап, реквизиты, состав и финансовые итоги проверяются до показа', () => {
  assert.throws(() => projectOrder(order, 'unknown'), RangeError);
  assert.throws(() => projectOrder(null));
  for (const override of [
    { currency: 'EUR' }, { items: [] }, { payer: null }, { invoice: null },
    { paymentStatus: 'invalid' }, { totalCount: 11 }, { processedCount: 10 },
    { totalKopecks: order.totalKopecks + 1 },
  ]) {
    assert.throws(() => projectOrder({ ...order, ...override }, 'received'));
  }
});

test('Строка без предложения не может иметь цену, а подобранная требует корректной суммы', () => {
  for (const [index, override] of [
    [9, { unitPriceKopecks: 0 }], [9, { lineTotalKopecks: 0 }], [9, { supplierName: 'Товар' }],
    [1, { id: 1 }], [1, { status: 'missing' }], [1, { supplierSku: null }],
    [1, { quantity: -1 }], [1, { quantity: '32' }], [1, { unitPriceKopecks: 90_500.5 }],
    [1, { lineTotalKopecks: 1 }], [1, { unitPriceKopecks: Number.MAX_SAFE_INTEGER }],
  ]) {
    const source = structuredClone(order);
    Object.assign(source.items[index], override);
    assert.throws(() => projectOrder(source));
  }
});
