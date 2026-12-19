import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { completionFor, normalize } from '../src/search.mjs';
import { projectOrder } from '../src/order.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json',import.meta.url)));
const {items} = order;

test('Одно продолжение по частоте среди строк заявки, с учётом регистра',()=>{
  assert.equal(completionFor('т',items),'руба');
  assert.equal(completionFor('тр',items),'уба');
  assert.equal(completionFor('тро',items),'йник');
  assert.equal(completionFor('Тро',items),'йник');
  assert.equal(completionFor('ТРО',items),'ЙНИК');
  assert.equal(completionFor('к',items),'лапан');
  assert.equal(completionFor('от',items),'вод');
});

test('Два названия в одной позиции не удваивают частоту. Учитываются текущие фильтры',()=>{
  const rows=[
    {clientName:'Труба',supplierName:'Труба ПВХ'},
    {clientName:'Тройник малый'},
    {clientName:'Тройник большой'},
  ];
  assert.equal(completionFor('тр',rows),'ойник');
  assert.equal(completionFor('тр',items.filter(row=>row.status==='pending')),'ойник');
  assert.equal(completionFor('с',[]),'');
});

test('Подсказки учитывают фразу, поля поставщика, запись артикула и этап',()=>{
  assert.equal(completionFor('клапан об',items),'ратный');
  assert.equal(completionFor('труба нп',items),'вх');
  assert.equal(completionFor('sin',items),'ikon');
  assert.equal(completionFor('DEMO-00',items),'1');
  assert.equal(completionFor('demo 00',items),'1');
  assert.equal(completionFor('DN160/',items),'110');
  const early=projectOrder(order,'received');
  assert.equal(completionFor('sin',early.items),'');
  assert.equal(completionFor('demo',early.items),'');
  assert.equal(normalize('DEMO-001'),normalize('demo 001'));
});

test('Пустое поле, завершённое слово, нет совпадений или новый пробел не дают продолжения',()=>{
  for (const value of ['',' ','труба','муфта','тройник ','труба об','чужой артикул','---','т-']) {
    assert.equal(completionFor(value,items),'',value);
  }
});
