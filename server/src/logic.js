// Pure functions, unit-tested without a database.
export function categorize(note, categories, type) {
  const words = ` ${String(note).toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const ofType = categories.filter((c) => c.type === type);
  const hits = ofType.flatMap((category) => category.keywords.split(',')
    .map((keyword) => keyword.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim())
    .filter((keyword) => keyword && words.includes(` ${keyword} `))
    .map((keyword) => ({ category, keyword })))
    .sort((a, b) => b.keyword.length - a.keyword.length);
  return hits[0]?.category || ofType.find((c) => c.name.startsWith('Other')) || ofType[0];
}

export function alertLevels(spent, limit) {
  if (spent >= limit) return ['EXCEEDED'];
  return spent >= limit * 0.8 ? ['WARNING'] : [];
}

export function toCsv(rows) {
  const cell = (v) => {
    let s = String(v ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // stop spreadsheet formula injection
    return `"${s.replace(/"/g, '""')}"`;
  };
  return [['Date', 'Type', 'Category', 'Amount', 'Note'], ...rows.map((r) => [r.txn_date, r.type, r.category, r.amount, r.note])]
    .map((r) => r.map(cell).join(',')).join('\r\n');
}

export const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);
export const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);

export function parseCsv(input) {
  const text = String(input).replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && field === '') quoted = true;
    else if (char === ',') {
      row.push(field);
      field = '';
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      if (row.some((cell) => cell.trim())) rows.push(row);
      row = [];
      field = '';
    } else field += char;
  }
  if (quoted) throw new Error('CSV contains an unclosed quoted field');
  row.push(field);
  if (row.some((cell) => cell.trim())) rows.push(row);
  return rows;
}

export function advanceRecurrence(date, frequency, dayOfMonth = Number(date.slice(-2))) {
  const next = new Date(`${date}T00:00:00.000Z`);
  if (frequency === 'WEEKLY') {
    next.setUTCDate(next.getUTCDate() + 7);
    return next.toISOString().slice(0, 10);
  }
  next.setUTCDate(1);
  next.setUTCMonth(next.getUTCMonth() + 1);
  const lastDay = new Date(Date.UTC(next.getUTCFullYear(), next.getUTCMonth() + 1, 0)).getUTCDate();
  next.setUTCDate(Math.min(dayOfMonth, lastDay));
  return next.toISOString().slice(0, 10);
}
