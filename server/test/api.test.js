// Runs only when TEST_DB=1 and the database has been initialised.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import 'dotenv/config';

test('API: register, CRUD, alerts, isolation', { skip: !process.env.TEST_DB }, async () => {
  const { app } = await import('../src/app.js');
  const { pool, q } = await import('../src/db.js');
  const server = app.listen(0);
  const url = `http://localhost:${server.address().port}/api`;
  const call = async (path, { token, method = 'GET', body } = {}) => {
    const r = await fetch(url + path, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body && JSON.stringify(body),
    });
    const type = r.headers.get('content-type');
    return { status: r.status, data: type?.includes('json') ? await r.json() : await r.text() };
  };
  const emails = [`a${Date.now()}@test.in`, `b${Date.now()}@test.in`];
  try {
    let [a, b] = await Promise.all(emails.map(async (email) =>
      (await call('/auth/register', { method: 'POST', body: { name: 'T', email, password: 'password123' } })).data.token));
    assert.equal((await call('/auth/login', { method: 'POST', body: { email: "' OR 1=1 --", password: 'x' } })).status, 401);
    const resetToken = Buffer.alloc(32, 7).toString('hex');
    const resetHash = createHash('sha256').update(resetToken).digest('hex');
    const [{ user_id: bUserId }] = await q('SELECT user_id FROM users WHERE email=?', [emails[1]]);
    await q(`INSERT INTO password_reset_tokens (user_id,token_hash,expires_at)
      VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))`, [bUserId, resetHash]);
    assert.equal((await call('/auth/reset-password', {
      method: 'POST', body: { token: resetToken, password: 'recovered123' },
    })).status, 200);
    assert.equal((await call('/auth/login', { method: 'POST', body: { email: emails[1], password: 'password123' } })).status, 401);
    assert.equal((await call('/auth/login', { method: 'POST', body: { email: emails[1], password: 'recovered123' } })).status, 200);
    assert.equal((await call('/auth/reset-password', {
      method: 'POST', body: { token: resetToken, password: 'anotherpass123' },
    })).status, 400);
    assert.equal((await call('/transactions', { token: b })).status, 401);
    b = (await call('/auth/login', {
      method: 'POST', body: { email: emails[1], password: 'recovered123' },
    })).data.token;
    assert.equal((await call('/transactions')).status, 401);
    assert.equal((await call('/admin/users', { token: a })).status, 403);

    const food = (await call('/categories', { token: a })).data.find((c) => c.name === 'Food').category_id;
    const prefs = await call('/settings', { token: a });
    assert.equal(prefs.data.currency, 'INR');
    assert.equal((await call('/settings', {
      token: a, method: 'PUT', body: { name: 'Test User', currency: 'USD', date_format: 'MDY' },
    })).status, 200);
    assert.equal((await call('/settings', { token: a })).data.currency, 'USD');
    assert.equal((await call('/auth/password', {
      token: a, method: 'POST', body: { current_password: 'password123', new_password: 'newpassword123' },
    })).status, 200);

    await call('/budgets', { token: a, method: 'POST', body: { category_id: food, month: '2026-12', limit_amt: 100 } });
    const made = await call('/transactions', { token: a, method: 'POST', body: { amount: 120, txn_date: '2026-12-10', note: 'swiggy dinner' } });
    assert.equal(made.data.category, 'Food');
    assert.equal((await call('/alerts', { token: a })).data.length, 1);
    assert.equal((await call('/transactions', {
      token: a, method: 'POST',
      body: { type: 'INCOME', amount: 5, txn_date: '2026-12-10', category_id: food },
    })).status, 400);
    const id = made.data.txn_id;
    assert.equal((await call(`/transactions/${id}`, { token: b, method: 'DELETE' })).status, 404);
    await call(`/transactions/${id}`, { token: a, method: 'PUT', body: { amount: 10, txn_date: '2026-12-10', category_id: food } });
    assert.equal((await call('/alerts', { token: a })).data.length, 0);
    assert.equal((await call('/analytics?month=2026-12', { token: a })).data.byCategory[0].total, 10);
    assert.match((await call('/export.csv', { token: a })).data, /Food/);
    assert.equal((await call(`/transactions/${id}`, { token: a, method: 'DELETE' })).status, 200);
    const budget = (await call('/budgets?month=2026-12', { token: a })).data[0];
    assert.equal((await call(`/budgets/${budget.budget_id}`, {
      token: a, method: 'PUT', body: { category_id: food, month: '2026-12', limit_amt: 125 },
    })).status, 200);

    const csv = 'Date,Type,Category,Amount,Note\n2026-12-11,EXPENSE,Food,22,Csv snack';
    assert.equal((await call('/import/preview', { token: a, method: 'POST', body: { csv } })).data.validCount, 1);
    assert.equal((await call('/import', { token: a, method: 'POST', body: { csv } })).data.imported, 1);
    assert.equal((await call('/import', { token: a, method: 'POST', body: { csv } })).data.duplicateCount, 1);
    assert.equal((await call('/reports?from=2026-12&to=2026-12', { token: a })).data.totals.expense, 22);

    const startDate = new Date().toISOString().slice(0, 10);
    assert.equal((await call('/recurrences', {
      token: a, method: 'POST',
      body: { type: 'EXPENSE', category_id: food, amount: 15, note: 'Weekly snack', frequency: 'WEEKLY', start_date: startDate },
    })).status, 201);
    const schedules = await call('/recurrences', { token: a });
    assert.equal(schedules.data.length, 1);
    assert.equal(schedules.data[0].next_date > startDate, true);

    const backup = await call('/data/backup', { token: a });
    assert.equal(backup.data.format, 'smart-expense-tracker');
    assert.equal((await call('/data/restore', { token: a, method: 'POST', body: backup.data })).data.importedTransactions, 0);
  } finally {
    await q('DELETE FROM users WHERE email IN (?,?)', emails);
    server.close();
    await pool.end();
  }
});
