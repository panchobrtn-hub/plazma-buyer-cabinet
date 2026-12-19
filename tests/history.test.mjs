import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { historyOrders } from '../src/history-data.mjs';
import { matchesOrder, repeatDrafts } from '../src/history.mjs';
import { projectOrder } from '../src/order.mjs';
import { invoiceQuote, invoiceDownloadLabel, paidDemo, methods } from '../src/delivery.mjs';
import { timeline } from '../src/notifications.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url)));
const [first,second] = historyOrders;

test('Предыдущие заказы имеют собственные даты, суммы и зафиксированные цены',()=>{
  assert.deepEqual(historyOrders.map(o=>[o.number,o.date,o.totalKopecks]),[
    ['853710','12.11.2026',695600],['853525','21.10.2026',2200000],
  ]);
  for (const archive of historyOrders) {
    assert.notEqual(archive.number,order.number);
    for (const item of archive.items) {
      const product = order.items.find(row=>row.id===item.id);
      assert.equal(product.supplierSku,item.supplierSku);
      assert.equal(product.supplierName,item.supplierName);
      assert.equal(item.quantity*item.unitPriceKopecks,item.lineTotalKopecks);
      assert.notEqual(item.unitPriceKopecks,product.unitPriceKopecks);
    }
    assert.equal(archive.items.reduce((sum,row)=>sum+row.lineTotalKopecks,0),archive.totalKopecks);
  }
});

test('История ищет по дате, номеру, артикулу и названию товара',()=>{
  for(const word of ['12.11.2026','№ 853710','МУФТА','demo 003']) {
    assert.ok(matchesOrder(first,word));
    assert.equal(matchesOrder(second,word),false);
  }
  assert.ok(matchesOrder(second,'клапан'));
  assert.ok(matchesOrder(order,'тройник'));
  assert.equal(matchesOrder(first,'<img>'),false);
});

test('Повтор хранит только номера позиций и количества для выбранного заказа',()=>{
  const data = new Map();
  const open = ()=>repeatDrafts(()=>({getItem:k=>data.get(k), setItem:(k,v)=>data.set(k,v)}));
  const lines = [{id:1,quantity:5}];
  assert.equal(open().save(first,lines),true);
  assert.deepEqual(open().get(first),lines);
  assert.equal(open().get(second),undefined);
  assert.deepEqual([...data.values()],[JSON.stringify(lines)]);
  for(const invalid of [[],[...lines,...lines],[{id:8,quantity:1}],[{id:1,quantity:0}],[{id:1,quantity:2.5}],
    [{id:1,quantity:5,price:2000}],[{id:1,quantity:100000}]]) {
    assert.throws(()=>open().save(first,invalid),RangeError);
  }
  assert.equal(first.items[0].quantity,2);
});

test('Ошибки локального хранения не блокируют просмотр и повтор заказа',()=>{
  const restricted = repeatDrafts(()=>{throw new Error('Хранилище отключено')});
  const lines = [{id:9,quantity:2}];
  assert.equal(restricted.save(second,lines),false);
  assert.deepEqual(restricted.get(second),lines);
  for (const value of ['{','[{"id":1,"quantity":"<html>"}]','[{"id":9,"quantity":2}]']) {
    assert.equal(repeatDrafts(()=>({getItem:()=>value})).get(first),undefined);
  }
});

test('Демо оплаты сохраняет состав, сумму и позицию в подборе. Исходный статус не меняется',()=>{
  const original = projectOrder(order);
  const paid = paidDemo(original);
  assert.equal(paid.stage,'paid');
  assert.equal(paid.paymentStatus,'paid');
  assert.equal(original.paymentStatus,'unpaid');
  assert.equal(paid.processedCount,9);
  assert.equal(paid.items[9].lineTotalKopecks,null);
  assert.equal(invoiceDownloadLabel(paid),'Скачать промежуточный счёт');
  assert.equal(timeline(paid).length,4);
  assert.equal(timeline(paid).at(-1)[0],'Счёт № DEMO-853933 оплачен');
  assert.deepEqual(timeline(paid).slice(0,3),timeline(original));
  for(const {id} of methods) {
    const quote=invoiceQuote(paid,id);
    assert.equal(quote.amount,invoiceQuote(original,id).amount);
    assert.equal(quote.variant,'paid-'+id);
  }
  for (const stage of ['received','selecting']) assert.throws(()=>paidDemo(projectOrder(order,stage)));
  assert.throws(()=>paidDemo({...original,invoice:{isTraining:false}}));
});
