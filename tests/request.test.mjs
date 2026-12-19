import assert from 'node:assert/strict';
import test from 'node:test';
import { requestUnit, rowProblems } from '../src/request.mjs';

test('При отсутствии единицы выбраны штуки, указанные единицы сохраняются', () => {
  for (const value of ['', '  ', undefined, 'шт', 'Штуки', 'шт.', 'штук']) {
    assert.equal(requestUnit(value),'шт.');
  }
  for (const value of ['м','метры','метров','м.']) assert.equal(requestUnit(value),'м');
  for (const value of ['кг','кг.','Килограммы','kg']) assert.equal(requestUnit(value),'кг');
  for (const value of ['л','м²','компл.','уп.']) assert.equal(requestUnit(value),value);
});

test('Подсказка называет пропущенное поле и номер строки', () => {
  const row = {name:'Труба', quantity:'', unit:requestUnit()};
  assert.deepEqual(rowProblems(row,1),{quantity:'Укажите количество в строке 1.'});
  assert.match(rowProblems({...row,name:''},3).name,/название товара и количество в строке 3/);
  assert.match(rowProblems({...row,quantity:'0'},2).quantity,/строке 2.*больше нуля/);
  assert.deepEqual(rowProblems({...row,quantity:'10'},1),{});
  assert.deepEqual(rowProblems({...row,quantity:'2,5',unit:'кг'},2),{});
});
