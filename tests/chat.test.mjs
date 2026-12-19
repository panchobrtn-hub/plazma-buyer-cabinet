import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { orderReply } from '../src/chat.mjs';
import { issueSelection, paidDemo } from '../src/delivery.mjs';
import { projectOrder } from '../src/order.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json', import.meta.url)));

function reply(view, message = 'Уточнить по заказу', method = 'pickup') {
  const before = structuredClone(view);
  const answer = orderReply(view, method, message);
  assert.equal(typeof answer, 'string');
  assert.deepEqual(view, before, 'Вопрос в чате не меняет состояние заявки');
  return answer.replace(/\s+/gu, ' ').trim();
}

test('В начале подбора чат сообщает только известные результаты', () => {
  const received = reply(projectOrder(order, 'received'));
  const selecting = reply(projectOrder(order, 'selecting'));
  assert.match(received, /\b0 из 10\b/);
  assert.match(selecting, /\b4 из 10\b/);
  assert.match(selecting, /\b6\b.{0,30}подб|подб.{0,30}\b6\b/i);
  for (const answer of [received, selecting]) {
    assert.doesNotMatch(answer, /\b9 из 10\b|131 ?786|DEMO-009/);
  }
});

test('Для тройника без предложения чат не придумывает причину или дату ответа', () => {
  const answer = reply(projectOrder(order));
  assert.match(answer, /подобрано 9 из 10\b/i);
  assert.match(answer, /тройник DN160\/110/i);
  assert.match(answer, /\b4 ?шт/i);
  assert.match(answer, /причин/i);
  assert.match(answer, /срок|время|дат[аыу]/i);
  assert.match(answer, /не указан|неизвест|не сообщ|не назван|нет (?:данных|информации)/i);
  assert.doesNotMatch(answer, /сегодня|завтра|\d{1,2}[:.]\d{2}|нет в наличии|нет на складе/i);
});

test('Известные причина и ориентир ответа берутся из самой позиции', () => {
  const view = projectOrder(order);
  const pending = view.items.find(item => item.id === 10);
  pending.pendingReason = 'Проверяем совместимость соединения';
  pending.expectedReplyAt = '22 декабря до 15:30';
  const answer = reply(view);
  assert.ok(answer.includes(pending.pendingReason));
  assert.ok(answer.includes(pending.expectedReplyAt));
});

test('До запроса счёта нет, после запроса номер и сумма соответствуют составу и доставке', () => {
  const draft = projectOrder(order, 'selecting');
  const before = reply(draft, 'Счёт и оплата', 'cdek');
  assert.match(before, /сч[её]т.{0,24}(?:не выставлен|не сформирован|не готов|нет)/i);
  assert.doesNotMatch(before, /DEMO-853933/);
  const four = reply(issueSelection(draft), 'Счёт и оплата', 'cdek');
  assert.match(four, /DEMO-853933-4\b/);
  assert.match(four, /\b55 ?434(?:[,.]00)? ?₽/);
  const nine = reply(projectOrder(order), 'Счёт и оплата', 'express');
  assert.match(nine, /DEMO-853933\b(?!-4)/);
  assert.match(nine, /\b132 ?986(?:[,.]00)? ?₽/);
});

test('Оплата девяти позиций не завершает подбор десятой и не меняет доставку', () => {
  const paid = paidDemo(projectOrder(order));
  const answer = reply(paid, 'Уточнить по заказу', 'cdek');
  assert.match(answer, /\b9 из 10\b/);
  assert.match(answer, /тройник DN160\/110/i);
  assert.doesNotMatch(answer, /\b10 из 10\b|заказ получен|подбор заверш[её]н/i);
  const invoice = reply(paid, 'Счёт и оплата', 'cdek');
  assert.match(invoice, /оплачен|оплата подтверждена/i);
  assert.doesNotMatch(invoice, /не оплачен/i);
  const delivery = reply(paid, 'Доставка', 'cdek');
  assert.match(delivery, /СДЭК/i);
  assert.match(delivery, /\b700(?:[,.]00)? ?₽/);
});
