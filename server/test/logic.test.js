import test from 'node:test';
import assert from 'node:assert/strict';
import { advanceRecurrence, categorize, alertLevels, parseCsv, toCsv, isDate, isMonth } from '../src/logic.js';

const cats = [
  { name: 'Food', type: 'EXPENSE', keywords: 'swiggy,tea' },
  { name: 'Other', type: 'EXPENSE', keywords: '' },
  { name: 'Salary', type: 'INCOME', keywords: 'salary' },
];
test('auto-tags by whole keyword', () => {
  assert.equal(categorize('Swiggy order', cats, 'EXPENSE').name, 'Food');
  assert.equal(categorize('steam wallet', cats, 'EXPENSE').name, 'Other');
  assert.equal(categorize('salary', cats, 'INCOME').name, 'Salary');
});
test('prefers the most specific matching keyword', () => {
  const categories = [
    { name: 'General', type: 'EXPENSE', keywords: 'coffee' },
    { name: 'Cafe', type: 'EXPENSE', keywords: 'coffee shop' },
  ];
  assert.equal(categorize('Coffee shop', categories, 'EXPENSE').name, 'Cafe');
});
test('alerts at 80% and uses one alert at the limit', () => {
  assert.deepEqual(alertLevels(79, 100), []);
  assert.deepEqual(alertLevels(80, 100), ['WARNING']);
  assert.deepEqual(alertLevels(100, 100), ['EXCEEDED']);
});
test('CSV escapes quotes and formulas', () => {
  const csv = toCsv([{ txn_date: '2026-01-01', type: 'EXPENSE', category: 'Food', amount: 5, note: '=1+1 "x"' }]);
  assert.match(csv, /"'=1\+1 ""x"""/);
});
test('validates dates', () => {
  assert.ok(isDate('2026-02-28'));
  assert.ok(!isDate('2026-02-30'));
  assert.ok(!isMonth('2026-13'));
});
test('parses quoted CSV fields and rejects unclosed quotes', () => {
  assert.deepEqual(parseCsv('Date,Note\r\n2026-01-01,"Cafe, ""latte"""'), [
    ['Date', 'Note'], ['2026-01-01', 'Cafe, "latte"'],
  ]);
  assert.throws(() => parseCsv('Date,Note\n2026-01-01,"unfinished'), /unclosed quoted field/);
});
test('advances weekly and anchored monthly schedules', () => {
  assert.equal(advanceRecurrence('2026-01-31', 'MONTHLY', 31), '2026-02-28');
  assert.equal(advanceRecurrence('2026-02-28', 'MONTHLY', 31), '2026-03-31');
  assert.equal(advanceRecurrence('2026-01-01', 'WEEKLY'), '2026-01-08');
});
