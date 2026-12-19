const fold = text => text.toLowerCase().replaceAll('ё','е');

export function normalize(text) {
  return fold(text).replace(/[\s\-–—.№/×]/gu,'');
}

// Статистики запросов в учебной заявке нет. Считаем каждую позицию один раз,
// даже если в ней совпадают слова покупателя и поставщика.
export function completionFor(value, rows) {
  const part = value.match(/[\p{L}\p{N}]+(?:[-/×][\p{L}\p{N}]*)*$/u)?.[0];
  if (!part) return '';
  const prefix = fold(part);
  const options = new Map();
  for (const item of rows) {
    const seen = new Set();
    for (const field of [item.clientName, item.supplierName, item.supplierSku]) {
      if (!field) continue;
      const normalized = normalize(field);
      for (const match of field.matchAll(/[\p{L}\p{N}]+(?:[-/×][\p{L}\p{N}]+)*/gu)) {
        const word = match[0];
        const key = fold(word);
        if (key === 'для' || seen.has(key)) continue;
        let tail;
        if (key.startsWith(prefix)) {
          tail = word.slice(part.length);
        } else if (field === item.supplierSku && normalized.startsWith(normalize(value))) {
          // Покупатель мог ввести артикул с пробелом вместо дефиса.
          tail = normalized.slice(normalize(value).length);
        } else continue;
        if (!normalized.includes(normalize(value + tail))) continue;
        if (!tail) return '';
        seen.add(key);
        const option = options.get(key) ?? {tail, count:0, first:0};
        option.count++;
        if (match.index === 0) option.first++;
        options.set(key,option);
      }
    }
  }
  // Сначала названия товаров, затем характеристики. При равенстве сохраняем порядок заявки.
  const best = [...options.values()].sort((a,b) =>
    Number(b.first > 0) - Number(a.first > 0) || b.count - a.count || b.first - a.first
  )[0];
  if (!best) return '';
  if (part.length > 1 && part === part.toUpperCase() && /\p{Lu}/u.test(part)) return best.tail.toUpperCase();
  if (part === part.toLowerCase() && /\p{Ll}/u.test(part)) return best.tail.toLowerCase();
  return best.tail;
}

export function attachCompletion(input, overlay) {
  const prefix = overlay.querySelector('#query-prefix');
  const tail = overlay.querySelector('#query-tail');
  let rows = [];
  let composing = false;
  let dismissed = false;

  function atEnd() {
    return document.activeElement === input && !composing &&
      input.selectionStart === input.value.length && input.selectionEnd === input.value.length;
  }

  function hide() {
    overlay.hidden = true;
    tail.textContent = '';
    prefix.textContent = '';
  }

  function refresh() {
    if (dismissed || !atEnd() || input.scrollLeft > 0) return hide();
    const suffix = completionFor(input.value, rows);
    if (!suffix || input.value.length + suffix.length > input.maxLength) return hide();
    prefix.textContent = input.value;
    tail.textContent = suffix;
    overlay.hidden = false;
    // Не предлагаем принять текст, который не помещается целиком.
    if (overlay.scrollWidth > overlay.clientWidth + 1) hide();
  }

  function accept() {
    if (!atEnd() || overlay.hidden || !tail.textContent) return;
    input.setRangeText(tail.textContent, input.value.length, input.value.length, 'end');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  }

  input.addEventListener('keydown', event => {
    if (event.isComposing || !atEnd() || overlay.hidden || event.shiftKey ||
        event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.key === 'ArrowRight') {
      event.preventDefault();
      accept();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      dismissed = true;
      hide();
    }
  });
  input.addEventListener('input', () => { dismissed = false; });
  input.addEventListener('compositionstart', () => { composing = true; hide(); });
  input.addEventListener('compositionend', () => { composing = false; refresh(); });
  input.addEventListener('focus', () => { dismissed = false; refresh(); });
  input.addEventListener('blur', hide);
  input.addEventListener('scroll', refresh);
  input.addEventListener('selectionchange', refresh);
  input.addEventListener('keyup', refresh);
  input.addEventListener('click', refresh);
  window.addEventListener('resize', refresh);
  return matches => { rows = matches; refresh(); };
}
