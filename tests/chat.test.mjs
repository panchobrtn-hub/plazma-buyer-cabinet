import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { chatTurn, orderReply } from '../src/chat.mjs';
import { issueSelection, paidDemo, matchedDemo } from '../src/delivery.mjs';
import { projectOrder } from '../src/order.mjs';

const order = JSON.parse(readFileSync(new URL('../public/order.json', import.meta.url)));

test('До начала подбора бот не сообщает о задержке и не обещает дату отгрузки', () => {
  const received = projectOrder(order,'received');
  for (const question of ['Отгрузка', 'Когда отправите заказ?', 'Срок отгрузки']) {
    const turn = chatTurn(received,'pickup',question);
    assert.match(turn.answer,/Сроки отгрузки пока неизвестны.*после подбора/);
    assert.ok(!turn.offerManager);
  }
  const unknown = chatTurn(received,'pickup','Кто ведёт заявку?');
  assert.equal(unknown.offerManager,true);
  assert.doesNotMatch(unknown.answer,/задержк/);
});

test('После оплаты ждём готовности, после подбора десятой позиции первые девять уже можно забрать', () => {
  const issued = projectOrder(order);
  const paid = paidDemo(issued);
  const matched = matchedDemo(issued);
  assert.match(orderReply(paid,'pickup','Сколько к оплате?'),/оплачен\. Сейчас доплачивать не нужно/);
  assert.match(orderReply(paid,'pickup','Доставка'),/после уведомления/);
  const pickup = orderReply(matched,'pickup','Самовывоз');
  assert.match(pickup,/9 оплаченных позиций.*готовы к самовывозу.*Согласуйте получение/);
  assert.doesNotMatch(pickup,/после уведомления/);
  for (const method of ['express','cdek']) {
    assert.doesNotMatch(orderReply(matched,method,'Доставка'),/самовывоз/);
    assert.match(reply(matched,'Сколько к оплате?',method),/К оплате 2 000 ₽/);
  }
});

test('После приглашения менеджера свободный вопрос открывает пояснение, готовые темы доступны', () => {
  const view = projectOrder(order);
  for (const pending of [true,false]) {
    const next = chatTurn(view,'pickup','Можете уточнить у поставщика?',pending,true);
    assert.ok(next.supportNotice);
    assert.ok(!next.offerManager);
    assert.match(next.answer,/обязательную часть ТЗ/);
    assert.doesNotMatch(next.answer,/9 из 10|Позвать менеджера/);
    assert.match(chatTurn(view,'pickup','Счёт и оплата',pending,true).answer,/DEMO-853933/);
  }
});

test('Вопрос о сроке или незнакомая реплика дают выбор без повторной сводки', () => {
  for (const view of [projectOrder(order), projectOrder(order,'selecting'), paidDemo(projectOrder(order))]) {
    for (const question of ['Когда будет известен срок?', 'Когда будет известен срок отгрузки тройника?',
      'Почему задержка?', 'Сколько ещё ждать?', 'Уточните, кто ведёт мою заявку', 'Нужен специалист',
      'Можно изменить адрес доставки?', 'Можете переоформить счёт?', 'Почему переносится отгрузка?']) {
      assert.deepEqual(chatTurn(view,'cdek',question), {
        answer:'Причина задержки и срок ответа пока не указаны.\n\nПозвать менеджера?',offerManager:true
      });
    }
  }
});

test('Доступные сведения о сроке не заменяются заглушкой, готовые темы работают', () => {
  const view = projectOrder(order);
  view.items.at(-1).expectedReplyAt = '22 декабря до 15:30';
  const turn = chatTurn(view,'pickup','А когда станет известна цена?');
  assert.match(turn.answer,/22 декабря до 15:30/);
  assert.doesNotMatch(turn.answer,/9 из 10|пока не указаны/);
  for (const topic of ['Уточнить по заказу','Какой статус заявки?','Что в подборе?','Счёт и оплата','Отгрузка','Доставка']) {
    assert.ok(!chatTurn(view,'pickup',topic).offerManager);
  }
});

test('Позвать менеджера можно сразу, ответы да и нет действуют после предложения бота', () => {
  const direct = chatTurn(order,'pickup','Позвать менеджера');
  assert.match(direct.answer,/Демо.*853933.*Запрос не отправлен/);
  assert.deepEqual(direct,chatTurn(order,'pickup','Да',true));
  const view = projectOrder(order);
  const before = structuredClone(view);
  for (const message of ['Да','Нет, подожду']) {
    const turn = chatTurn(view,'pickup',message,true);
    assert.ok(!turn.offerManager);
    assert.match(turn.answer,message==='Да' ? /Демо.*853933.*не отправлен/ : /менеджера не вызываем/);
    assert.doesNotMatch(chatTurn(view,'pickup',message).answer,/запрос не отправлен|менеджера не вызываем/i);
  }
  assert.deepEqual(view,before);
});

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

test('Вопрос о статусе заявки даёт сводку текущего этапа, включая оплату и отгрузку', () => {
  const issued = projectOrder(order);
  for (const view of [projectOrder(order,'received'),issued,paidDemo(issued),matchedDemo(issued)]) {
    const status = reply(view,'Какой статус заявки?');
    assert.equal(status,reply(view,'Уточнить по заказу'));
    assert.ok(status.includes('Подобрано ' + view.processedCount + ' из 10'));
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
  assert.match(before,/Скачать промежуточный счёт/);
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

test('Полный подбор не означает, что оплачена и готова к отгрузке десятая позиция', () => {
  const view = matchedDemo(projectOrder(order));
  const answer = reply(view);
  assert.match(answer,/Подобрано 10 из 10/);
  assert.match(answer,/9 позиций оплачены и готовы к отгрузке/);
  assert.match(answer,/№ 10.*Тройник DN160\/110.*4 шт\. × 500 ₽ = 2 000 ₽/);
  assert.match(answer,/Дополнительный счёт № DEMO-853933-2 не оплачен\. К оплате 2 000 ₽/);
  assert.doesNotMatch(answer,/не выставлен|дождитесь.*счёта|отгрузке 10 позиций|10 позиций оплачены|уточняем цену|причина задержки/i);
  assert.match(reply(view,'Что с тройником?'),/2 000 ₽/);
  assert.match(reply(view,'Где скачать дополнительный счёт?'),/Скачать дополнительный счёт на 1 позицию/);
  const shipping = reply(view,'Отгрузка');
  assert.match(shipping,/9 позиций оплачены и готовы/);
  assert.match(shipping,/тройников.*3–4 рабочих дня после оплаты дополнительного счёта № DEMO-853933-2/);
  const unknown = chatTurn(view,'pickup','Можно изменить адрес?');
  assert.equal(unknown.offerManager,true);
  assert.doesNotMatch(unknown.answer,/причина задержки/i);
});

test('Сумма оплаченного счёта отделена от дополнительного счёта и общей стоимости товаров', () => {
  const view = matchedDemo(projectOrder(order));
  for (const [id,amount] of [['pickup','131 786'],['cdek','132 486'],['express','132 986']]) {
    const invoice = reply(view,'Счёт и оплата',id);
    assert.ok(invoice.includes('DEMO-853933 за 9 позиций на ' + amount + ' ₽ оплачен'));
    assert.match(invoice,/№ 10.*2 000 ₽.*DEMO-853933-2 не оплачен\. К оплате 2 000 ₽/);
    assert.match(invoice,/Доставка тройников в сумму не входит и согласуется отдельно/);
    assert.match(invoice,/без доставки — 133 786 ₽/);
    assert.doesNotMatch(invoice,/133 786 ₽ оплачен/);
    const delivery = reply(view,'Доставка',id);
    assert.match(delivery,/9 оплаченных позиций/);
    assert.match(delivery,/Доставка тройников в сумму не входит и согласуется отдельно/);
  }
});
