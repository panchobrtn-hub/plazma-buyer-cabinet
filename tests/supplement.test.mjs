import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {previewSupplement} from '../scripts/supplement.mjs';

const source = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url),'utf8'));

test('Отдельное предложение сохраняет счёт и не удваивает уже выставленные суммы', () => {
  for (const status of ['paid','unpaid']) {
    const order = {...structuredClone(source),paymentStatus:status};
    const before = structuredClone(order);
    const result = previewSupplement(order,10,50_000);
    assert.deepEqual(order,before);
    assert.deepEqual(result.original,{number:'DEMO-853933',amount:13_178_600,status});
    assert.equal(result.proposal.amount,200_000);
    assert.equal(result.combinedKopecks,13_378_600);
    assert.equal(result.needsConfirmation,true);
    assert.deepEqual(previewSupplement(order,10,50_000),result);
  }
});

test('Четыре единицы по 500,01 ₽ дают 2 000,04 ₽', () => {
  assert.equal(previewSupplement(source,10,50_001).proposal.amount,200_004);
});

test('Цену нельзя добавить к строке исходного счёта или неизвестному товару', () => {
  for (const id of [1,9,11]) assert.throws(()=>previewSupplement(source,id,100),/позиция/);
  for (const price of [0,-1,0.1,Infinity,Number.MAX_SAFE_INTEGER,null]) {
    assert.throws(()=>previewSupplement(source,10,price));
  }
});
