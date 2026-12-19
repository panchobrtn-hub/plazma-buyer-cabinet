// Передаём сюда только строки, прошедшие отбор. Индекс первой страницы равен нулю.
export function paginate(rows, size, index = 0) {
  const limit = size === 'all' ? Math.max(rows.length, 1) : Number(size);
  if (size !== 'all' && ![5, 10, 20, 50].includes(limit)) throw new RangeError('Недопустимое число строк');
  if (!Number.isSafeInteger(index)) throw new RangeError('Недопустимый номер страницы');
  const count = Math.ceil(rows.length / limit);
  const page = Math.max(0, Math.min(index, count - 1));
  const offset = page * limit;
  const visible = rows.slice(offset, offset + limit);
  return {
    visible, page, count,
    from: visible.length ? offset + 1 : 0,
    to: offset + visible.length,
    hasPrevious: page > 0,
    hasNext: page + 1 < count,
  };
}

// Для перехода по номеру показываем первую, последнюю и соседей текущей страницы.
export function pageNumbers({count,page}) {
  if (count < 2) return [];
  if (count <= 7) return Array.from({length:count}, (_,i)=>i+1);
  const current = page + 1;
  if (current <= 4) return [1,2,3,4,5,null,count];
  if (current >= count - 3) return [1,null,count-4,count-3,count-2,count-1,count];
  return [1,null,current-1,current,current+1,null,count];
}
