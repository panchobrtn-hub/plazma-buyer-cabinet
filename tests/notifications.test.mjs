import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { timeline, recentNotifications, notificationSections, channels, preference, notificationInbox } from '../src/notifications.mjs';
import { projectOrder } from '../src/order.mjs';
import { issueSelection, paidDemo, matchedDemo, settledDemo } from '../src/delivery.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url)));
test('Уведомления идут от новых к ранним, цвета и исходная история сохраняются',()=>{
  const issued=projectOrder(order);
  const stages=[projectOrder(order,'received'),issued,paidDemo(issued),matchedDemo(issued)];
  const newest=['Заявка получена','Выставлен счёт № DEMO-853933','Счёт № DEMO-853933 оплачен',
    'Выставлен дополнительный счёт № DEMO-853933-2'];
  for(const [index,snapshot] of stages.entries()) {
    const log=timeline(snapshot);
    const visible=recentNotifications(snapshot);
    assert.equal(visible[0][0],newest[index]);
    assert.equal(visible.at(-1)[0],'Заявка получена');
    assert.deepEqual(visible,[...log].reverse());
    assert.deepEqual(timeline(snapshot),log);
  }
});

test('История обработки идёт от раннего события к последнему и не показывает будущие события', () => {
  for (const [stage, count] of [['received',1],['selecting',2],['partial',3]]) {
    const view = projectOrder(order,stage);
    const log = timeline(view);
    assert.equal(log.length,count);
    assert.equal(log[0][0],'Заявка получена');
    if (stage==='received') assert.match(log[0][1],/Сообщим, когда появятся предложения/);
    else assert.equal(log[0][1],'Приняли заявку на 10 позиций.');
    assert.doesNotMatch(log[0][1],/проверьте|подтвердите/i);
    if (count>1) assert.equal(log[1][0],`Подобрано ${stage==='partial'?9:4} из 10`);
    if (!view.invoice) assert.doesNotMatch(JSON.stringify(log),/счёт|9 из 10|DN160/);
    else assert.equal(log.at(-1)[0],'Выставлен счёт № DEMO-853933');
  }
});

test('Выдача и оплата одного счёта завершены, даже когда подбор ещё продолжается', () => {
  const paid = paidDemo(projectOrder(order));
  const log = timeline({...paid,invoice:{...paid.invoice,number:'TEST-402'}});
  assert.deepEqual(log.map(([title,,status])=>[title,status]),[
    ['Заявка получена','done'],['Подобрано 9 из 10','partial'],
    ['Выставлен счёт № TEST-402','done'],['Счёт № TEST-402 оплачен','done']
  ]);
  const issued = issueSelection(projectOrder(order,'selecting'));
  assert.deepEqual(timeline(issued).map(event=>event[2]),['done','partial','done']);
  assert.equal(timeline({...issued,paymentStatus:'paid'}).at(-1)[0],'Счёт № DEMO-853933-4 оплачен');
});

test('Полный подбор отмечен как выполненный и не содержит сообщения об ожидании', () => {
  const complete = {...projectOrder(order),processedCount:10};
  const log = timeline(complete);
  assert.equal(log[1][0],'Подобрано 10 из 10');
  assert.equal(log[1][2],'done');
  assert.doesNotMatch(log[1][1],/продолжается|ждём/);
});

test('Счётчик учитывает обновление подбора, счёт и оплату до открытия журнала', () => {
  const inbox = notificationInbox();
  const selecting = projectOrder(order,'selecting');
  const issued = projectOrder(order);
  const paid = paidDemo(issued);
  assert.equal(inbox.unread(issued),3);
  inbox.open(issued);
  assert.equal(inbox.unread(issued),0);
  assert.equal(inbox.unread(paid),1);
  inbox.open(paid);
  assert.equal(inbox.unread(issued),0);
  assert.equal(inbox.unread(selecting),0);
  assert.equal(inbox.unread(projectOrder(order,'received')),0);
  assert.equal(inbox.unread(selecting),1);
  inbox.open(selecting);
  assert.equal(inbox.unread(issued),2);
  assert.equal(inbox.unread(paid),3);
  assert.equal(inbox.unread(paid),3);
  inbox.open(paid);
  assert.equal(inbox.unread(paid),0);
});

test('У счёта на четыре позиции отдельное событие, после сброса оно исчезает', () => {
  const inbox = notificationInbox();
  const selecting = projectOrder(order,'selecting');
  const four = issueSelection(selecting);
  inbox.open(selecting);
  assert.equal(inbox.unread(four),1);
  assert.equal(inbox.unread(selecting),0);
  inbox.open(four);
  assert.equal(inbox.unread(four),0);
  assert.equal(inbox.unread(projectOrder(order)),2);
});

test('Новая цена и готовность к отгрузке добавлены после оплаты первого счёта',()=>{
  const snapshot=projectOrder(order);
  const paid=paidDemo(snapshot);
  const matched=matchedDemo(snapshot);
  const events=timeline(matched);
  assert.deepEqual(events.slice(0,4).map(row=>row[0]),timeline(paid).map(row=>row[0]));
  assert.deepEqual(events.slice(0,4).map(row=>row[2]),['done','done','done','done']);
  assert.equal(timeline(paid)[1][2],'partial');
  assert.doesNotMatch(JSON.stringify(events),/ждём цену|ещё подбираем|Готовим товары/);
  assert.deepEqual(events.slice(4).map(([title,,state])=>[title,state]),
    [['9 позиций готовы к отгрузке','done'],['Подобрано 10 из 10','done'],
      ['Выставлен дополнительный счёт № DEMO-853933-2','done']]);
  const inbox=notificationInbox();
  inbox.open(projectOrder(order,'received'));
  assert.equal(inbox.unread(matched),6);
  inbox.open(paid);
  assert.equal(inbox.unread(matched),3);
  inbox.open(matched);
  assert.equal(inbox.unread(matched),0);
  assert.equal(inbox.unread(paid),0);
  assert.equal(inbox.unread(matched),3);
});

test('На каждом этапе отделены события этого этапа. Повторное открытие не повторяет новые',()=>{
  const issued=projectOrder(order);
  const stages=[projectOrder(order,'received'),issued,paidDemo(issued),matchedDemo(issued),settledDemo(issued,'settled'),settledDemo(issued,'completed')];
  const inbox=notificationInbox();
  for (const [index,snapshot] of stages.entries()) {
    const {fresh,seen}=notificationSections(snapshot,inbox.unread(snapshot));
    assert.equal(fresh.length,[1,2,1,3,1,1][index]);
    assert.equal(seen.length,[0,1,3,4,7,8][index]);
    assert.deepEqual([...fresh,...seen],recentNotifications(snapshot));
    if(index) assert.deepEqual(seen.map(row=>row[0]),recentNotifications(stages[index-1]).map(row=>row[0]));
    const partial=recentNotifications(snapshot).filter(row=>row[2]==='partial');
    assert.deepEqual(partial.map(row=>row[0]),index===1||index===2 ? ['Подобрано 9 из 10'] : []);
    inbox.open(snapshot);
    assert.deepEqual(notificationSections(snapshot,inbox.unread(snapshot)),{fresh:[],seen:recentNotifications(snapshot)});
  }
  for(const snapshot of stages.reverse()){
    assert.deepEqual(notificationSections(snapshot,inbox.unread(snapshot)).fresh,[]);
  }
});

test('При прямом переходе на получение восемь предыдущих событий в истории, нет старых призывов к оплате',()=>{
  const completed=settledDemo(projectOrder(order),'completed');
  const {fresh,seen}=notificationSections(completed,notificationInbox().unread(completed));
  assert.deepEqual(fresh.map(row=>row[0]),['Заказ получен']);
  assert.equal(seen.length,8);
  assert.ok(seen.every(row=>row[2]==='done'));
  assert.doesNotMatch(JSON.stringify(seen),/К оплате|согласуйте|ждём|подбираем|готовим|сообщим|согласуется отдельно/i);
});

test('В хранилище только код одного канала, отключение удаляет настройку', () => {
  const data = new Map();
  const storage = () => ({getItem:k=>data.get(k),setItem:(k,v)=>data.set(k,v),removeItem:k=>data.delete(k)});
  const start = () => preference(order.number,storage);
  assert.equal(start().value,'none');
  for (const id of ['email','push','whatsapp','max','vk']) {
    assert(channels.has(id));
    assert(start().choose(id));
    assert.equal(start().value,id);
    assert.deepEqual([...data.values()],[id]);
  }
  assert.equal(preference('other',storage).value,'none');
  assert(start().choose('none'));
  assert.equal(data.size,0);
  assert.equal(start().value,'none');
});

test('Повреждённый или недоступный localStorage не мешает посмотреть заявку', () => {
  assert.equal(preference(order.number,()=>({getItem:()=>'<html>'})).value,'none');
  const p = preference(order.number,()=>{throw Error('Нет доступа')});
  assert.equal(p.value,'none');
  assert.equal(p.choose('max'),false);
  assert.equal(p.value,'max');
  assert.throws(()=>p.choose('unexpected'),RangeError);
  assert.equal(p.value,'max');
});
