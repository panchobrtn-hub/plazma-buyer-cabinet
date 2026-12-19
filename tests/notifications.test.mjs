import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { timeline, channels, preference } from '../src/notifications.mjs';
import { projectOrder } from '../src/order.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url)));
test('Журнал идёт от раннего события к последнему и не показывает будущие события', () => {
  for (const [stage, count] of [['received',1],['selecting',2],['partial',3]]) {
    const view = projectOrder(order,stage);
    const log = timeline(view);
    assert.equal(log.length,count);
    assert.equal(log[0][0],'Заявка получена');
    if (count>1) assert.equal(log[1][0],`Подобрано ${stage==='partial'?9:4} из 10`);
    if (!view.invoice) assert.doesNotMatch(JSON.stringify(log),/счёт|9 из 10|DN160/);
    else assert.equal(log.at(-1)[0],'Выставлен счёт № DEMO-853933');
  }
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
