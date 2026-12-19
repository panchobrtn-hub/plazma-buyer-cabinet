import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { projectOrder } from '../src/order.mjs';
import { invoiceQuote, invoiceDownloadLabel, methods, selectedDelivery, checkoutQuote, issueSelection, paidDemo, matchedDemo } from '../src/delivery.mjs';
import { timeline } from '../src/notifications.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url)));

test('После подбора тройника оплаченный счёт по-прежнему содержит только девять позиций',()=>{
  const original=projectOrder(order);
  const baseline=structuredClone(original);
  const complete=matchedDemo(original);
  assert.deepEqual(original,baseline);
  assert.deepEqual(complete.originalInvoiceOrder,paidDemo(original));
  assert.equal(complete.processedCount,10);
  assert.equal(complete.items.filter(item=>item.status==='matched').length,10);
  assert.equal(complete.items[9].supplierSku,'DEMO-010');
  assert.equal(complete.proposal.lineTotalKopecks,200_000);
  assert.equal(complete.totalKopecks,13_378_600);
  assert.deepEqual(complete.shippingGroups.map(group=>group.itemIds),[[1,2,3,4,5,6,7,8,9],[10]]);
  assert.equal(invoiceDownloadLabel(complete),'Скачать дополнительный счёт на 1 позицию');
  assert.equal(complete.supplementInvoice.number,'DEMO-853933-2');
  assert.equal(complete.supplementInvoice.paymentStatus,'unpaid');
  assert.equal(complete.supplementInvoice.filename,'invoice-supplement.pdf');
  assert.equal(complete.supplementInvoice.totalKopecks,200_000);
  assert.equal(complete.supplementInvoice.totalKopecks+original.totalKopecks,complete.totalKopecks);
  assert.equal(complete.originalInvoiceOrder.supplementInvoice,undefined);
  for(const {id} of methods) {
    assert.deepEqual(checkoutQuote(complete,id),invoiceQuote(paidDemo(original),id));
    assert.equal(invoiceQuote(complete,id).goods,13_178_600);
  }
  assert.throws(()=>matchedDemo(projectOrder(order,'received')));
});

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

test('Предварительная сумма и счёт на четыре позиции включают выбранную доставку один раз',()=>{
  const draft = projectOrder(order,'selecting');
  const issued = issueSelection(draft);
  assert.equal(issued.invoice.number,'DEMO-853933-4');
  assert.equal(issued.paymentStatus,'unpaid');
  assert.equal(invoiceDownloadLabel(issued),'Скачать промежуточный счёт');
  assert.deepEqual(issued.items,draft.items);
  assert.equal(draft.invoice,null);
  assert.equal(draft.paymentStatus,null);
  assert.equal(timeline(draft).length,2);
  assert.equal(timeline(issued).at(-1)[0],'Выставлен счёт № DEMO-853933-4');
  assert.doesNotMatch(JSON.stringify(timeline(issued)),/DN160|9 из 10/);
  for(const [id,amount] of [['pickup',5473400],['cdek',5543400],['express',5593400]]) {
    const preview = checkoutQuote(draft,id);
    assert.equal(preview.goods,5473400);
    assert.equal(preview.variant,'first4-'+id);
    assert.equal(preview.amount,amount);
    assert.deepEqual(preview,invoiceQuote(issued,id));
    assert.notEqual(preview.variant,invoiceQuote(projectOrder(order),id).variant);
  }
});

test('Запрос доступен только до выдачи документа на первые четыре предложения',()=>{
  const draft = projectOrder(order,'selecting');
  const received = projectOrder(order,'received');
  assert.equal(checkoutQuote(received,'cdek'),null);
  for(const snapshot of [received,issueSelection(draft),projectOrder(order),
    {...draft,totalKopecks:0},{...draft,processedCount:9},{...draft,items:draft.items.slice(1)}]) {
    assert.throws(()=>issueSelection(snapshot));
  }
});
