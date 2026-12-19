import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { projectOrder } from '../src/order.mjs';
import { invoiceQuote, invoiceDownloadLabel, methods, selectedDelivery } from '../src/delivery.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url)));

test('Доставка добавляется один раз к девяти товарам и не меняет заявку', () => {
  const view = projectOrder(order);
  const before = structuredClone(view);
  assert.deepEqual(methods.map(m => m.id), ['pickup','cdek','express']);
  for (const [id, fee, amount, eta] of [
    ['pickup',0,13_178_600,''], ['cdek',70_000,13_248_600,'2–4 дня'],
    ['express',120_000,13_298_600,'2–3 часа'], ['pickup',0,13_178_600,''],
  ]) {
    const quote = invoiceQuote(view,id);
    assert.equal(quote.method.feeKopecks,fee);
    assert.equal(quote.amount,amount);
    assert.equal(quote.goods,13_178_600);
    assert.equal(quote.method.eta,eta);
    assert.equal(invoiceDownloadLabel(view),'Скачать промежуточный счёт');
  }
  assert.deepEqual(view,before);
});

test('Счёт на все товары имеет обычное название, на ранних этапах скачивания нет', () => {
  const complete = {...projectOrder(order),processedCount:10};
  assert.equal(invoiceDownloadLabel(complete),'Скачать счёт');
  for (const stage of ['received','selecting']) {
    const view = projectOrder(order,stage);
    assert.equal(invoiceDownloadLabel(view),'');
    assert.equal(invoiceQuote(view,'express'),null);
  }
});

test('Сохраняется только код способа для этой заявки, ошибки хранилища не мешают выбору', () => {
  const data = new Map();
  const storage = () => ({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v)});
  const selected = () => selectedDelivery('853933',storage);
  assert.equal(selected().id,'pickup');
  assert.ok(selected().choose('cdek'));
  assert.deepEqual([...data.values()],['cdek']);
  assert.equal(selected().id,'cdek');
  assert.equal(selectedDelivery('other',storage).id,'pickup');
  assert.throws(()=>selected().choose('../other'),RangeError);
  assert.equal(selectedDelivery('853933',()=>({getItem:()=>'<html>'})).id,'pickup');
  const local = selectedDelivery('853933',()=>{throw new Error()});
  assert.equal(local.choose('express'),false);
  assert.equal(local.id,'express');
});

test('Некорректные способы и суммы не образуют счёт', () => {
  assert.throws(()=>invoiceQuote(order,'unknown'), RangeError);
  for (const totalKopecks of [null,-1,1.5,Number.MAX_SAFE_INTEGER]) {
    assert.throws(()=>invoiceQuote({...order,totalKopecks},'express'),RangeError);
  }
});
