import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { projectOrder } from '../src/order.mjs';
import { matchedDemo,settledDemo,checkoutQuote,positionLabel } from '../src/delivery.mjs';
import { timeline,notificationInbox } from '../src/notifications.mjs';
import { matchingPositions,matchesOrder } from '../src/history.mjs';
import { historyOrders } from '../src/history-data.mjs';
import { orderReply } from '../src/chat.mjs';

const source = projectOrder(JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url))));
const matched = matchedDemo(source);
const paid = settledDemo(source,'settled');
const received = settledDemo(source,'completed');

test('В оплатах подпись зависит от числа позиций, без перечисления товаров',()=>{
  assert.deepEqual([1,2,3,5,11,21].map(positionLabel),
    ['Одна позиция','2 позиции','3 позиции','5 позиций','11 позиций','21 позиция']);
  assert.equal(positionLabel(paid.items.filter(i=>i.separateOffer).length),'Одна позиция');
});

test('Поиск 3,2 находит по одной строке в двух заказах с разными суммами',()=>{
  const results = [source,...historyOrders].flatMap(order=>
    matchingPositions(order,'3,2').map(i=>[order.number,i.id,i.quantity,i.lineTotalKopecks]));
  assert.deepEqual(results,[['853933',1,8,1630400],['853710',1,2,390000]]);
});

test('Одна строка не дублируется при совпадении обоих названий. Поиск номера сохраняет карточку',()=>{
  assert.deepEqual(matchingPositions(source,' ТРУБА ').map(i=>i.id),[1,2,8]);
  assert.equal(matchingPositions(source,'DEMO-008').length,1);
  assert.equal(matchingPositions(source,'853933').length,0);
  assert.ok(matchesOrder(source,'853933'));
  assert.ok(matchesOrder(received,'DEMO-853933-2'));
});

test('Оплаченный дополнительный счёт не меняет исходный, доставка учитывается один раз',()=>{
  for (const stage of [paid,received]) {
    assert.deepEqual(stage.originalInvoiceOrder,matched.originalInvoiceOrder);
    assert.equal(stage.supplementInvoice.paymentStatus,'paid');
    assert.equal(stage.supplementInvoice.filename,'invoice-paid-supplement.pdf');
    for(const [id,expected] of [['pickup',13378600],['cdek',13448600],['express',13498600]]){
      assert.equal(checkoutQuote(stage,id).amount+stage.supplementInvoice.totalKopecks,expected);
      const reply=orderReply(stage,id,'Счёт и оплата');
      assert.ok(reply.includes((expected/100).toLocaleString('ru-RU')));
      assert.match(reply,/Доставка учтена, доплаты нет/);
      assert.match(orderReply(stage,id,'Доставка'),/учтена без доплаты/);
      assert.doesNotMatch(reply,/не оплачен|к оплате/i);
    }
  }
  assert.equal(matched.supplementInvoice.paymentStatus,'unpaid');
  assert.equal(source.processedCount,9);
});

test('После оплаты сохраняется готовность девяти позиций. Получение закрывает все десять',()=>{
  assert.equal(paid.items.filter(i=>i.shippingEta==='Готово к отгрузке').length,9);
  assert.equal(paid.proposal.shippingEta,'Готовим к отгрузке');
  assert.equal(received.items.filter(i=>i.shippingEta==='Получено').length,10);
  assert.match(orderReply(received,'pickup','Какой статус заявки?'),/Заказ получен/);
  assert.throws(()=>settledDemo(source,'other'),RangeError);
});

test('Для двух последних этапов есть отдельные события. Перемотка назад не показывает будущих событий',()=>{
  const inbox=notificationInbox();
  inbox.open(matched);
  assert.equal(inbox.unread(received),2);
  assert.equal(inbox.unread(paid),1);
  inbox.open(paid);
  assert.equal(inbox.unread(received),1);
  inbox.open(received);
  assert.equal(inbox.unread(matched),0);
  assert.equal(inbox.unread(paid),1);
  assert.deepEqual(timeline(received).slice(-2).map(row=>row[0]),['Счёт № DEMO-853933-2 оплачен','Заказ получен']);
  assert.deepEqual(timeline(received).slice(0,-1),timeline(paid));
});
