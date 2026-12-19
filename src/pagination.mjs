// Передаём сюда только строки, прошедшие отбор. Индекс первой страницы равен нулю.
export function paginate(rows, size, index = 0) {
  const limit = size === 'all' ? Math.max(rows.length, 1) : Number(size);
  if (size !== 'all' && ![10, 20, 50].includes(limit)) throw new RangeError('Недопустимое число строк');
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
