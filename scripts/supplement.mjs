// Вариант развития. Локальный расчёт без формирования нового платёжного документа.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { projectOrder } from '../src/order.mjs';

export function previewSupplement(order, itemId, unitPriceKopecks) {
  const current = projectOrder(order);
  const item = current.items.find(row => row.id === itemId);
  if (!item || item.status !== 'pending') throw new Error('Нужна позиция вне исходного счёта');
  if (!Number.isSafeInteger(unitPriceKopecks) || unitPriceKopecks <= 0) {
    throw new Error('Цена должна быть положительным целым числом копеек');
  }
  const amount = item.quantity * unitPriceKopecks;
  const combined = current.totalKopecks + amount;
  if (!Number.isSafeInteger(combined)) throw new Error('Сумма выходит за допустимые пределы');
  return {
    original: { number: current.invoice.number, amount: current.totalKopecks, status: current.paymentStatus },
    proposal: { itemId, quantity: item.quantity, unitPriceKopecks, amount },
    combinedKopecks: combined,
    needsConfirmation: true,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const price = process.argv[2] ?? '';
  if (!/^\d{1,10}([.,]\d{1,2})?$/.test(price) || Number(price.replace(',', '.')) <= 0) {
    console.error('Укажите условную цену в рублях за штуку, например npm run example -- 500');
    process.exitCode = 1;
  } else {
    const [whole, cents = ''] = price.split(/[.,]/);
    const order = JSON.parse(readFileSync(new URL('../public/order.json', import.meta.url), 'utf8'));
    const { original, proposal, combinedKopecks } = previewSupplement(order, 10, Number(whole) * 100 + Number(cents.padEnd(2, '0')));
    const rub = value => (value / 100).toLocaleString('ru-RU', { style: 'currency', currency: 'RUB' });
    console.log('Пример с условной ценой. Исходная заявка и PDF не меняются.');
    console.log(`Счёт ${original.number} на ${rub(original.amount)} остаётся в силе.`);
    console.log(`Отдельное предложение за ${proposal.quantity} шт. по ${rub(proposal.unitPriceKopecks)} — ${rub(proposal.amount)}.`);
    console.log(`Стоимость всей заявки при согласии покупателя — ${rub(combinedKopecks)}. Это не сумма нового счёта.`);
  }
}
