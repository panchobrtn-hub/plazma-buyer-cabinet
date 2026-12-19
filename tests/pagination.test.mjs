import assert from 'node:assert/strict';
import test from 'node:test';
import { paginate } from '../src/pagination.mjs';

const ids = Array.from({length:57},(_,i)=>i+1);

test('Для 10 учебных строк все размеры дают ровно одну полную страницу',()=>{
  const ten=ids.slice(0,10);
  for (const size of ['10','20','50','all']) {
    const p=paginate(ten,size);
    assert.deepEqual(p.visible,ten);
    assert.deepEqual([p.from,p.to,p.count,p.hasPrevious,p.hasNext],[1,10,1,false,false]);
  }
});

test('Переходы на длинном списке сохраняют порядок и остаток без повторов',()=>{
  for (const [size,count,begin] of [['10',6,51],['20',3,41],['50',2,51],['all',1,1]]) {
    const pages=Array.from({length:count},(_,i)=>paginate(ids,size,i));
    assert.deepEqual(pages.flatMap(p=>p.visible),ids);
    assert.equal(pages[0].count,count);
    assert.equal(pages[0].hasNext,count>1);
    assert.deepEqual([pages.at(-1).from,pages.at(-1).to],[begin,57]);
    assert.equal(pages.at(-1).hasNext,false);
    assert.equal(pages.at(-1).hasPrevious,count>1);
  }
});

test('После отбора нельзя попасть за последнюю строку или потерять строки в режиме «Все»',()=>{
  const filtered=ids.filter(id=>id%2===0);
  assert.deepEqual(paginate(filtered,'10',5).visible,filtered.slice(20));
  assert.deepEqual(paginate(filtered,'all',5).visible,filtered);
  assert.equal(paginate(filtered,'10',-1).from,1);
  const empty=paginate([],'all',2);
  assert.deepEqual([empty.from,empty.to,empty.count,empty.hasNext,empty.hasPrevious],[0,0,0,false,false]);
  assert.throws(()=>paginate(ids,'0'),RangeError);
  assert.throws(()=>paginate(ids,'10',NaN),RangeError);
});
