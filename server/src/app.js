import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, q } from './db.js';
import { advanceRecurrence, categorize, alertLevels, parseCsv, toCsv, isDate, isMonth } from './logic.js';
import { snapshot, readLogs, logLine } from './ops.js';

const secret = process.env.JWT_SECRET;
if (!secret) throw new Error('JWT_SECRET is missing: copy server/.env.example to server/.env');

const smtpConfigured = ['SMTP_HOST', 'SMTP_USER', 'SMTP_PASSWORD', 'SMTP_FROM'].every((key) => process.env[key]);
const mailer = smtpConfigured ? nodemailer.createTransport({
  host: process.env.SMTP_HOST,
  port: Number(process.env.SMTP_PORT || 587),
  secure: process.env.SMTP_SECURE === 'true',
  auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
}) : null;

export const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY' });
  next();
});

const fail = (status, message) => Object.assign(new Error(message), { status });
const text = (v, max) => String(v ?? '').trim().slice(0, max);
const money = (v) => {
  const n = Math.round(Number(v) * 100) / 100;
  if (!(n > 0 && n < 1e9)) throw fail(400, 'Enter an amount greater than 0');
  return n;
};
const session = (u) => ({
  token: jwt.sign({ id: u.user_id, version: u.auth_version || 0 }, secret, { expiresIn: '8h' }),
  user: { id: u.user_id, name: u.name, email: u.email, role: u.role },
});

// ---- 1.0 Auth ----
const attempts = new Map();
function limit(req, max = 50) {
  const now = Date.now();
  const a = attempts.get(req.ip);
  if (!a || now - a.start > 15 * 60e3) return attempts.set(req.ip, { start: now, n: 1 });
  if (++a.n > max) throw fail(429, 'Too many attempts. Try again later.');
}

app.post('/api/auth/forgot-password', async (req, res) => {
  limit(req, 10);
  if (!mailer) throw fail(503, 'Password recovery is not configured. Contact the administrator.');
  const email = text(req.body.email, 120).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Enter a valid email address');

  const [user] = await q('SELECT user_id FROM users WHERE email=?', [email]);
  if (user) {
    const token = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(token).digest('hex');
    await q(`INSERT INTO password_reset_tokens (user_id,token_hash,expires_at)
      VALUES (?, ?, DATE_ADD(UTC_TIMESTAMP(), INTERVAL 30 MINUTE))
      ON DUPLICATE KEY UPDATE token_hash=VALUES(token_hash),expires_at=VALUES(expires_at)`, [user.user_id, tokenHash]);
    try {
      const baseUrl = process.env.APP_URL || `http://localhost:${process.env.PORT || 4000}`;
      const resetUrl = new URL('/', baseUrl);
      resetUrl.searchParams.set('reset', token);
      await mailer.sendMail({
        from: process.env.SMTP_FROM,
        to: email,
        subject: 'Reset your Spendwise password',
        text: `Use this link within 30 minutes to reset your password:\n\n${resetUrl}\n\nIf you did not request this, you can ignore this email.`,
      });
    } catch (error) {
      await q('DELETE FROM password_reset_tokens WHERE user_id=? AND token_hash=?', [user.user_id, tokenHash]);
      console.error('Password reset email delivery failed:', error);
      logLine('error password reset email delivery failed');
    }
  }
  res.json({ ok: true, message: 'If that email is registered, a password reset link will be sent.' });
});

app.post('/api/auth/reset-password', async (req, res) => {
  limit(req, 10);
  const token = String(req.body.token ?? '');
  const password = String(req.body.password ?? '');
  if (!/^[a-f0-9]{64}$/.test(token)) throw fail(400, 'This reset link is invalid or has expired');
  if (password.length < 8 || password.length > 72) throw fail(400, 'Password must be 8 to 72 characters');

  const tokenHash = createHash('sha256').update(token).digest('hex');
  const passwordHash = await bcrypt.hash(password, 10);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    const [tokens] = await connection.execute(
      'SELECT user_id FROM password_reset_tokens WHERE token_hash=? AND expires_at > UTC_TIMESTAMP() FOR UPDATE',
      [tokenHash],
    );
    if (!tokens.length) throw fail(400, 'This reset link is invalid or has expired');
    await connection.execute('UPDATE users SET password_hash=?,auth_version=auth_version+1 WHERE user_id=?',
      [passwordHash, tokens[0].user_id]);
    await connection.execute('DELETE FROM password_reset_tokens WHERE user_id=?', [tokens[0].user_id]);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    throw error;
  } finally {
    connection.release();
  }
  res.json({ ok: true });
});

app.post('/api/auth/register', async (req, res) => {
  limit(req);
  const name = text(req.body.name, 80);
  const email = text(req.body.email, 120).toLowerCase();
  const password = String(req.body.password ?? '');
  if (!name || !/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Enter your name and a valid email');
  if (password.length < 8 || password.length > 72) throw fail(400, 'Password must be 8 to 72 characters');
  if ((await q('SELECT 1 FROM users WHERE email=?', [email])).length) throw fail(409, 'Email already registered');
  const r = await q('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)', [name, email, await bcrypt.hash(password, 10)]);
  res.status(201).json(session({ user_id: r.insertId, name, email, role: 'USER' }));
});

app.post('/api/auth/login', async (req, res) => {
  limit(req);
  const [u] = await q('SELECT * FROM users WHERE email=?', [text(req.body.email, 120).toLowerCase()]);
  if (!u || !(await bcrypt.compare(String(req.body.password ?? ''), u.password_hash))) throw fail(401, 'Wrong email or password');
  res.json(session(u));
});

app.use('/api', async (req, res, next) => {
  let claims;
  try { claims = jwt.verify((req.headers.authorization || '').replace('Bearer ', ''), secret); }
  catch { throw fail(401, 'Please log in again'); }
  const [u] = await q('SELECT user_id,name,email,role,auth_version FROM users WHERE user_id=?', [claims.id]);
  if (!u) throw fail(401, 'Account no longer exists');
  if (Number(claims.version || 0) !== Number(u.auth_version)) throw fail(401, 'Please log in again');
  await processDueRecurrences(u.user_id);
  req.user = u;
  next();
});

app.get('/api/settings', async (req, res) => {
  await q('INSERT IGNORE INTO user_settings (user_id) VALUES (?)', [req.user.user_id]);
  const [settings] = await q('SELECT currency,date_format FROM user_settings WHERE user_id=?', [req.user.user_id]);
  res.json({ ...settings, name: req.user.name, email: req.user.email });
});
app.put('/api/settings', async (req, res) => {
  const name = text(req.body.name, 80);
  const currency = String(req.body.currency || '');
  const dateFormat = String(req.body.date_format || '');
  if (!name) throw fail(400, 'Enter your name');
  if (!['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'].includes(currency)) throw fail(400, 'Choose a supported currency');
  if (!['DMY', 'MDY', 'YMD'].includes(dateFormat)) throw fail(400, 'Choose a supported date format');
  await q('UPDATE users SET name=? WHERE user_id=?', [name, req.user.user_id]);
  await q('INSERT INTO user_settings (user_id,currency,date_format) VALUES (?,?,?) ON DUPLICATE KEY UPDATE currency=?,date_format=?',
    [req.user.user_id, currency, dateFormat, currency, dateFormat]);
  res.json({ name, currency, date_format: dateFormat });
});
app.post('/api/auth/password', async (req, res) => {
  const currentPassword = String(req.body.current_password ?? '');
  const newPassword = String(req.body.new_password ?? '');
  if (newPassword.length < 8 || newPassword.length > 72) throw fail(400, 'New password must be 8 to 72 characters');
  const [user] = await q('SELECT password_hash FROM users WHERE user_id=?', [req.user.user_id]);
  if (!user || !(await bcrypt.compare(currentPassword, user.password_hash))) throw fail(400, 'Current password is incorrect');
  await q('UPDATE users SET password_hash=? WHERE user_id=?', [await bcrypt.hash(newPassword, 10), req.user.user_id]);
  await q('DELETE FROM password_reset_tokens WHERE user_id=?', [req.user.user_id]);
  res.json({ ok: true });
});

// ---- 3.0 Budget check ----
const BUDGET_SQL = `SELECT b.budget_id,b.category_id,b.month,b.limit_amt,c.name category,
  COALESCE(SUM(t.amount),0) spent FROM budgets b
  JOIN categories c USING (category_id)
  LEFT JOIN transactions t ON t.user_id=b.user_id AND t.category_id=b.category_id AND DATE_FORMAT(t.txn_date,'%Y-%m')=b.month
  WHERE b.user_id=?`;
const budgetsFor = (uid, month) =>
  q(`${BUDGET_SQL}${month ? ' AND b.month=?' : ''} GROUP BY b.budget_id,b.category_id,b.month,b.limit_amt,c.name ORDER BY c.name`,
    month ? [uid, month] : [uid]);

async function checkBudgets(uid) {
  for (const b of await budgetsFor(uid)) {
    const levels = alertLevels(b.spent, b.limit_amt);
    for (const level of ['WARNING', 'EXCEEDED']) {
      if (levels.includes(level)) await q('INSERT IGNORE INTO alerts (budget_id,level) VALUES (?,?)', [b.budget_id, level]);
      else await q('DELETE FROM alerts WHERE budget_id=? AND level=?', [b.budget_id, level]);
    }
  }
}

async function processDueRecurrences(uid) {
  const today = new Date().toISOString().slice(0, 10);
  const connection = await pool.getConnection();
  let inserted = false;
  try {
    await connection.beginTransaction();
    const [schedules] = await connection.execute(
      `SELECT recurrence_id,category_id,type,amount,note,frequency,next_date,day_of_month,end_date
       FROM recurring_transactions WHERE user_id=? AND active=1 AND next_date<=? FOR UPDATE`,
      [uid, today],
    );
    for (const schedule of schedules) {
      let nextDate = schedule.next_date;
      let made = 0;
      while (nextDate <= today && (!schedule.end_date || nextDate <= schedule.end_date) && made < 120) {
        await connection.execute(
          'INSERT INTO transactions (user_id,category_id,amount,txn_date,note) VALUES (?,?,?,?,?)',
          [uid, schedule.category_id, schedule.amount, nextDate, schedule.note],
        );
        nextDate = advanceRecurrence(nextDate, schedule.frequency, schedule.day_of_month);
        made += 1;
        inserted = true;
      }
      const active = !schedule.end_date || nextDate <= schedule.end_date;
      await connection.execute('UPDATE recurring_transactions SET next_date=?,active=? WHERE recurrence_id=?',
        [nextDate, active, schedule.recurrence_id]);
    }
    await connection.commit();
  } catch (e) {
    await connection.rollback();
    throw e;
  } finally { connection.release(); }
  if (inserted) await checkBudgets(uid);
}

// ---- 2.0 Transactions ----
const categories = () => q('SELECT * FROM categories ORDER BY type,name');
app.get('/api/categories', async (req, res) => res.json(await categories()));

const TXN_SQL = `SELECT t.txn_id,t.category_id,t.amount,t.txn_date,t.note,c.name category,c.type
  FROM transactions t JOIN categories c USING (category_id) WHERE t.user_id=?`;
const txnsFor = (uid, month) => {
  if (month && !isMonth(month)) throw fail(400, 'Invalid month');
  return q(`${TXN_SQL}${month ? " AND DATE_FORMAT(t.txn_date,'%Y-%m')=?" : ''} ORDER BY t.txn_date DESC,t.txn_id DESC`,
    month ? [uid, month] : [uid]);
};

async function readTxn(body) {
  const amount = money(body.amount);
  const date = String(body.txn_date ?? '');
  if (!isDate(date)) throw fail(400, 'Enter a valid date');
  const note = text(body.note, 200);
  const currency = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'].includes(body.currency) ? body.currency : 'INR';
  const [rateRow] = await q('SELECT rate_to_base FROM currency_rates WHERE currency=?', [currency]);
  const exchangeRate = Number(rateRow?.rate_to_base || 1);
  const baseAmount = Math.round(amount * exchangeRate * 100) / 100;
  const type = body.type ?? 'EXPENSE';
  if (type !== 'INCOME' && type !== 'EXPENSE') {
    throw fail(400, 'Pick income or expense');
  }
  const all = await categories();
  const hasCategory = body.category_id !== undefined && body.category_id !== null && body.category_id !== '';
  const cat = hasCategory
    ? all.find((c) => c.category_id === Number(body.category_id))
    : categorize(note, all, type);
  if (!cat) throw fail(400, 'Unknown category');
  if (type && cat.type !== type) throw fail(400, 'Choose a category matching the transaction type');
  return { cat, values: [cat.category_id, baseAmount, date, note, currency, amount, exchangeRate] };
}

app.get('/api/transactions', async (req, res) => res.json(await txnsFor(req.user.user_id, req.query.month)));
app.post('/api/transactions', async (req, res) => {
  const { cat, values } = await readTxn(req.body);
  const r = await q(
    'INSERT INTO transactions (user_id,category_id,amount,txn_date,note,currency,original_amount,exchange_rate) VALUES (?,?,?,?,?,?,?,?)',
    [req.user.user_id, ...values],
  );
  await checkBudgets(req.user.user_id);
  res.status(201).json({ txn_id: r.insertId, category: cat.name });
});
app.put('/api/transactions/:id', async (req, res) => {
  const { values } = await readTxn(req.body);
  const r = await q(
    'UPDATE transactions SET category_id=?,amount=?,txn_date=?,note=?,currency=?,original_amount=?,exchange_rate=? WHERE txn_id=? AND user_id=?',
    [...values, Number(req.params.id) || 0, req.user.user_id]);
  if (!r.affectedRows) throw fail(404, 'Transaction not found');
  await checkBudgets(req.user.user_id);
  res.json({ ok: true });
});
app.delete('/api/transactions/:id', async (req, res) => {
  const r = await q('DELETE FROM transactions WHERE txn_id=? AND user_id=?', [Number(req.params.id) || 0, req.user.user_id]);
  if (!r.affectedRows) throw fail(404, 'Transaction not found');
  await checkBudgets(req.user.user_id);
  res.json({ ok: true });
});

app.get('/api/recurrences', async (req, res) => res.json(await q(
  `SELECT r.recurrence_id,r.category_id,r.type,r.amount,r.note,r.frequency,r.next_date,r.end_date,r.active,c.name category
   FROM recurring_transactions r JOIN categories c USING (category_id)
   WHERE r.user_id=? ORDER BY r.active DESC,r.next_date`, [req.user.user_id])));
app.post('/api/recurrences', async (req, res) => {
  const { type, frequency } = req.body;
  const amount = money(req.body.amount);
  const startDate = String(req.body.start_date ?? '');
  const endDate = req.body.end_date ? String(req.body.end_date) : null;
  if (!['INCOME', 'EXPENSE'].includes(type)) throw fail(400, 'Pick income or expense');
  if (!['WEEKLY', 'MONTHLY'].includes(frequency)) throw fail(400, 'Choose weekly or monthly');
  if (!isDate(startDate) || (endDate && !isDate(endDate))) throw fail(400, 'Enter valid schedule dates');
  if (endDate && endDate < startDate) throw fail(400, 'End date must be on or after the first date');
  const category = (await categories()).find((item) => item.category_id === Number(req.body.category_id) && item.type === type);
  if (!category) throw fail(400, 'Choose a category matching the transaction type');
  const result = await q(
    `INSERT INTO recurring_transactions (user_id,category_id,type,amount,note,frequency,next_date,day_of_month,end_date)
     VALUES (?,?,?,?,?,?,?,?,?)`,
    [req.user.user_id, category.category_id, type, amount, text(req.body.note, 200), frequency, startDate, Number(startDate.slice(-2)), endDate],
  );
  res.status(201).json({ recurrence_id: result.insertId });
});
app.patch('/api/recurrences/:id', async (req, res) => {
  if (typeof req.body.active !== 'boolean') throw fail(400, 'Choose whether the schedule is active');
  const result = await q('UPDATE recurring_transactions SET active=? WHERE recurrence_id=? AND user_id=?',
    [req.body.active, Number(req.params.id) || 0, req.user.user_id]);
  if (!result.affectedRows) throw fail(404, 'Schedule not found');
  res.json({ ok: true });
});

// ---- Budgets and alerts ----
app.get('/api/budgets', async (req, res) => {
  if (!isMonth(req.query.month)) throw fail(400, 'Invalid month');
  res.json(await budgetsFor(req.user.user_id, req.query.month));
});
app.post('/api/budgets', async (req, res) => {
  const { month } = req.body;
  if (!isMonth(month)) throw fail(400, 'Invalid month');
  const limitAmt = money(req.body.limit_amt);
  const cat = (await categories()).find((c) => c.category_id === Number(req.body.category_id) && c.type === 'EXPENSE');
  if (!cat) throw fail(400, 'Pick an expense category');
  await q('INSERT INTO budgets (user_id,category_id,month,limit_amt) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE limit_amt=?',
    [req.user.user_id, cat.category_id, month, limitAmt, limitAmt]);
  await checkBudgets(req.user.user_id);
  res.json({ ok: true });
});
app.put('/api/budgets/:id', async (req, res) => {
  const { month } = req.body;
  const id = Number(req.params.id) || 0;
  if (!isMonth(month)) throw fail(400, 'Invalid month');
  const limitAmt = money(req.body.limit_amt);
  const category = (await categories()).find((item) => item.category_id === Number(req.body.category_id) && item.type === 'EXPENSE');
  if (!category) throw fail(400, 'Pick an expense category');
  const [existing] = await q('SELECT budget_id FROM budgets WHERE budget_id=? AND user_id=?', [id, req.user.user_id]);
  if (!existing) throw fail(404, 'Budget not found');
  try {
    await q('UPDATE budgets SET category_id=?,month=?,limit_amt=? WHERE budget_id=? AND user_id=?',
      [category.category_id, month, limitAmt, id, req.user.user_id]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw fail(409, 'A budget already exists for that category and month');
    throw e;
  }
  await checkBudgets(req.user.user_id);
  res.json({ ok: true });
});
app.delete('/api/budgets/:id', async (req, res) => {
  await q('DELETE FROM budgets WHERE budget_id=? AND user_id=?', [Number(req.params.id) || 0, req.user.user_id]);
  res.json({ ok: true });
});
app.get('/api/alerts', async (req, res) => res.json(await q(
  `SELECT a.alert_id,a.level,a.status,a.sent_at,b.month,b.limit_amt,c.name category FROM alerts a
   JOIN budgets b USING (budget_id) JOIN categories c USING (category_id)
   WHERE b.user_id=? ORDER BY a.alert_id DESC`, [req.user.user_id])));
app.post('/api/alerts/read', async (req, res) => {
  await q("UPDATE alerts a JOIN budgets b USING (budget_id) SET a.status='READ' WHERE b.user_id=?", [req.user.user_id]);
  res.json({ ok: true });
});

// ---- 4.0 Planning tools ----
app.get('/api/goals', async (req, res) => res.json(await q(
  'SELECT * FROM savings_goals WHERE user_id=? ORDER BY active DESC,target_date,name',
  [req.user.user_id])));
app.post('/api/goals', async (req, res) => {
  const name = text(req.body.name, 80);
  const target = money(req.body.target_amt);
  const saved = Math.max(0, Number(req.body.saved_amt || 0));
  const targetDate = req.body.target_date ? String(req.body.target_date) : null;
  if (!name) throw fail(400, 'Enter a goal name');
  if (targetDate && !isDate(targetDate)) throw fail(400, 'Enter a valid target date');
  const r = await q(
    'INSERT INTO savings_goals (user_id,name,target_amt,saved_amt,target_date) VALUES (?,?,?,?,?)',
    [req.user.user_id, name, target, saved, targetDate]);
  res.status(201).json({ goal_id: r.insertId });
});
app.put('/api/goals/:id', async (req, res) => {
  const name = text(req.body.name, 80);
  const target = money(req.body.target_amt);
  const saved = Math.max(0, Number(req.body.saved_amt || 0));
  const targetDate = req.body.target_date ? String(req.body.target_date) : null;
  if (!name) throw fail(400, 'Enter a goal name');
  if (targetDate && !isDate(targetDate)) throw fail(400, 'Enter a valid target date');
  const r = await q(
    'UPDATE savings_goals SET name=?,target_amt=?,saved_amt=?,target_date=?,active=? WHERE goal_id=? AND user_id=?',
    [name, target, saved, targetDate, req.body.active !== false, Number(req.params.id) || 0, req.user.user_id]);
  if (!r.affectedRows) throw fail(404, 'Goal not found');
  res.json({ ok: true });
});
app.delete('/api/goals/:id', async (req, res) => {
  await q('DELETE FROM savings_goals WHERE goal_id=? AND user_id=?', [Number(req.params.id) || 0, req.user.user_id]);
  res.json({ ok: true });
});

app.get('/api/shared-budgets', async (req, res) => {
  const budgets = await q('SELECT * FROM shared_budgets WHERE owner_id=? ORDER BY month DESC,name',
    [req.user.user_id]);
  for (const budget of budgets) {
    budget.members = await q('SELECT * FROM shared_budget_members WHERE shared_budget_id=?',
      [budget.shared_budget_id]);
    budget.expenses = await q('SELECT * FROM shared_budget_expenses WHERE shared_budget_id=? ORDER BY expense_date DESC',
      [budget.shared_budget_id]);
  }
  res.json(budgets);
});
app.post('/api/shared-budgets', async (req, res) => {
  const name = text(req.body.name, 80);
  const month = String(req.body.month || '');
  if (!name || !isMonth(month)) throw fail(400, 'Enter a name and valid month');
  const r = await q('INSERT INTO shared_budgets (owner_id,name,month,limit_amt) VALUES (?,?,?,?)',
    [req.user.user_id, name, month, money(req.body.limit_amt)]);
  res.status(201).json({ shared_budget_id: r.insertId });
});
app.post('/api/shared-budgets/:id/members', async (req, res) => {
  const [budget] = await q('SELECT shared_budget_id FROM shared_budgets WHERE shared_budget_id=? AND owner_id=?',
    [Number(req.params.id) || 0, req.user.user_id]);
  if (!budget) throw fail(404, 'Shared budget not found');
  const email = text(req.body.email, 120).toLowerCase();
  if (!/^\S+@\S+\.\S+$/.test(email)) throw fail(400, 'Enter a valid member email');
  await q(
    'INSERT INTO shared_budget_members (shared_budget_id,email,member_name,share_percent) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE member_name=?,share_percent=?',
    [budget.shared_budget_id, email, text(req.body.member_name, 80), Number(req.body.share_percent || 0),
      text(req.body.member_name, 80), Number(req.body.share_percent || 0)]);
  res.json({ ok: true });
});
app.post('/api/shared-budgets/:id/expenses', async (req, res) => {
  const [budget] = await q('SELECT shared_budget_id FROM shared_budgets WHERE shared_budget_id=? AND owner_id=?',
    [Number(req.params.id) || 0, req.user.user_id]);
  if (!budget) throw fail(404, 'Shared budget not found');
  const date = String(req.body.expense_date || '');
  if (!isDate(date)) throw fail(400, 'Enter a valid expense date');
  await q(
    'INSERT INTO shared_budget_expenses (shared_budget_id,member_email,amount,note,expense_date) VALUES (?,?,?,?,?)',
    [budget.shared_budget_id, text(req.body.member_email, 120).toLowerCase(), money(req.body.amount),
      text(req.body.note, 200), date]);
  res.status(201).json({ ok: true });
});
app.delete('/api/shared-budgets/:id', async (req, res) => {
  await q('DELETE FROM shared_budgets WHERE shared_budget_id=? AND owner_id=?',
    [Number(req.params.id) || 0, req.user.user_id]);
  res.json({ ok: true });
});

app.get('/api/reminders', async (req, res) => res.json(await q(
  'SELECT * FROM bill_reminders WHERE user_id=? ORDER BY active DESC,due_date',
  [req.user.user_id])));
app.post('/api/reminders', async (req, res) => {
  const name = text(req.body.name, 80);
  const dueDate = String(req.body.due_date || '');
  const recurrence = ['NONE', 'MONTHLY', 'QUARTERLY', 'YEARLY'].includes(req.body.recurrence) ? req.body.recurrence : 'MONTHLY';
  if (!name || !isDate(dueDate)) throw fail(400, 'Enter a name and valid due date');
  const r = await q(
    'INSERT INTO bill_reminders (user_id,name,amount,due_date,recurrence) VALUES (?,?,?,?,?)',
    [req.user.user_id, name, Number(req.body.amount || 0), dueDate, recurrence]);
  res.status(201).json({ reminder_id: r.insertId });
});
app.patch('/api/reminders/:id', async (req, res) => {
  const [existing] = await q('SELECT * FROM bill_reminders WHERE reminder_id=? AND user_id=?',
    [Number(req.params.id) || 0, req.user.user_id]);
  if (!existing) throw fail(404, 'Reminder not found');
  let dueDate = existing.due_date;
  if (req.body.paid === true && existing.recurrence !== 'NONE') {
    const date = new Date(`${existing.due_date}T00:00:00.000Z`);
    const months = existing.recurrence === 'MONTHLY' ? 1 : existing.recurrence === 'QUARTERLY' ? 3 : 12;
    date.setUTCMonth(date.getUTCMonth() + months);
    dueDate = date.toISOString().slice(0, 10);
  }
  const r = await q(
    'UPDATE bill_reminders SET paid=?,active=?,due_date=? WHERE reminder_id=? AND user_id=?',
    [req.body.paid === true && existing.recurrence === 'NONE', req.body.active !== false,
      dueDate, Number(req.params.id) || 0, req.user.user_id]);
  if (!r.affectedRows) throw fail(404, 'Reminder not found');
  res.json({ ok: true });
});
app.delete('/api/reminders/:id', async (req, res) => {
  await q('DELETE FROM bill_reminders WHERE reminder_id=? AND user_id=?', [Number(req.params.id) || 0, req.user.user_id]);
  res.json({ ok: true });
});

app.get('/api/subscriptions', async (req, res) => {
  const detected = await q(
    `SELECT DISTINCT t.note,name_category.name
     FROM transactions t
     JOIN categories name_category ON name_category.category_id=t.category_id
     WHERE t.user_id=? AND (LOWER(t.note) LIKE '%netflix%' OR LOWER(t.note) LIKE '%spotify%')
     ORDER BY t.txn_id DESC LIMIT 20`,
    [req.user.user_id]);
  for (const row of detected) {
    const name = /netflix/i.test(row.note) ? 'Netflix' : 'Spotify';
    const [existing] = await q(
      'SELECT subscription_id FROM subscriptions WHERE user_id=? AND LOWER(name)=LOWER(?)',
      [req.user.user_id, name]);
    if (!existing) {
      const [amountRow] = await q(
        `SELECT amount,txn_date FROM transactions
         WHERE user_id=? AND LOWER(note) LIKE ? ORDER BY txn_date DESC LIMIT 1`,
        [req.user.user_id, `%${name.toLowerCase()}%`]);
      await q(
        'INSERT INTO subscriptions (user_id,name,amount,cycle,next_date,auto_detected) VALUES (?,?,?,?,?,?)',
        [req.user.user_id, name, Number(amountRow?.amount || 0), 'MONTHLY',
          amountRow?.txn_date || null, true]);
    }
  }
  res.json(await q(
    'SELECT * FROM subscriptions WHERE user_id=? ORDER BY active DESC,next_date',
    [req.user.user_id]));
});
app.post('/api/subscriptions', async (req, res) => {
  const name = text(req.body.name, 80);
  if (!name) throw fail(400, 'Enter a subscription name');
  const cycle = ['MONTHLY', 'QUARTERLY', 'YEARLY'].includes(req.body.cycle) ? req.body.cycle : 'MONTHLY';
  const nextDate = req.body.next_date ? String(req.body.next_date) : null;
  if (nextDate && !isDate(nextDate)) throw fail(400, 'Enter a valid next date');
  const r = await q(
    'INSERT INTO subscriptions (user_id,name,amount,cycle,next_date,auto_detected) VALUES (?,?,?,?,?,?)',
    [req.user.user_id, name, money(req.body.amount), cycle, nextDate, req.body.auto_detected === true]);
  res.status(201).json({ subscription_id: r.insertId });
});
app.patch('/api/subscriptions/:id', async (req, res) => {
  const r = await q(
    'UPDATE subscriptions SET active=? WHERE subscription_id=? AND user_id=?',
    [req.body.active !== false, Number(req.params.id) || 0, req.user.user_id]);
  if (!r.affectedRows) throw fail(404, 'Subscription not found');
  res.json({ ok: true });
});
app.delete('/api/subscriptions/:id', async (req, res) => {
  await q('DELETE FROM subscriptions WHERE subscription_id=? AND user_id=?', [Number(req.params.id) || 0, req.user.user_id]);
  res.json({ ok: true });
});

app.get('/api/currency-rates', async (req, res) => res.json(await q(
  'SELECT currency,rate_to_base FROM currency_rates ORDER BY currency')));
app.put('/api/currency-rates', async (req, res) => {
  if (req.user.role !== 'ADMIN') throw fail(403, 'Admins only');
  for (const [currency, rawRate] of Object.entries(req.body || {})) {
    if (!['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'].includes(currency)) continue;
    const rate = Number(rawRate);
    if (!(rate > 0 && rate < 1000000)) throw fail(400, `Invalid exchange rate for ${currency}`);
    await q('INSERT INTO currency_rates (currency,rate_to_base) VALUES (?,?) ON DUPLICATE KEY UPDATE rate_to_base=?',
      [currency, rate, rate]);
  }
  res.json({ ok: true });
});

app.get('/api/accountability', async (req, res) => {
  await q('INSERT IGNORE INTO accountability (user_id) VALUES (?)', [req.user.user_id]);
  const [account] = await q('SELECT * FROM accountability WHERE user_id=?', [req.user.user_id]);
  const todayDate = new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const firstDay = new Date(`${todayDate}T00:00:00`);
  const day = firstDay.getDay() || 7;
  firstDay.setDate(firstDay.getDate() - day + 1);
  const weekStart = firstDay.toISOString().slice(0, 10);
  const [weekly] = await q(
    `SELECT COALESCE(SUM(t.amount),0) spent FROM transactions t
     JOIN categories c USING (category_id)
     WHERE t.user_id=? AND c.type='EXPENSE' AND t.txn_date>=?`,
    [req.user.user_id, weekStart]);
  let streak = 0;
  if (Number(account.weekly_limit) > 0) {
    const currentStart = new Date(`${weekStart}T00:00:00.000Z`);
    for (let index = 0; index < 8; index += 1) {
      const start = new Date(currentStart);
      start.setUTCDate(start.getUTCDate() - index * 7);
      const end = new Date(start);
      end.setUTCDate(end.getUTCDate() + 6);
      const [row] = await q(
        `SELECT COALESCE(SUM(t.amount),0) spent FROM transactions t
         JOIN categories c USING (category_id)
         WHERE t.user_id=? AND c.type='EXPENSE' AND t.txn_date BETWEEN ? AND ?`,
        [req.user.user_id, start.toISOString().slice(0, 10), end.toISOString().slice(0, 10)]);
      if (Number(row.spent) <= Number(account.weekly_limit)) streak += 1;
      else break;
    }
  }
  const bestStreak = Math.max(Number(account.best_streak || 0), streak);
  await q('UPDATE accountability SET streak=?,best_streak=? WHERE user_id=?',
    [streak, bestStreak, req.user.user_id]);
  res.json({ ...account, streak, best_streak: bestStreak, week_spent: weekly.spent, week_start: weekStart });
});
app.put('/api/accountability', async (req, res) => {
  const limit = Number(req.body.weekly_limit || 0);
  if (!(limit >= 0)) throw fail(400, 'Enter a valid weekly limit');
  await q(
    'INSERT INTO accountability (user_id,weekly_limit) VALUES (?,?) ON DUPLICATE KEY UPDATE weekly_limit=?',
    [req.user.user_id, limit, limit]);
  res.json({ ok: true });
});

app.get('/api/predictions', async (req, res) => {
  const month = req.query.month && isMonth(req.query.month) ? req.query.month : new Date().toISOString().slice(0, 7);
  const history = await q(
    `SELECT DATE_FORMAT(t.txn_date,'%Y-%m') month,
       SUM(IF(c.type='EXPENSE',t.amount,0)) expense
     FROM transactions t JOIN categories c USING (category_id)
     WHERE t.user_id=? AND t.txn_date<=LAST_DAY(CONCAT(?,'-01'))
     GROUP BY month ORDER BY month DESC LIMIT 6`,
    [req.user.user_id, month]);
  const values = history.map((row) => Number(row.expense)).filter((value) => value >= 0);
  const average = values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
  const recent = values.slice(0, 3);
  const weighted = recent.length
    ? recent.reduce((sum, value, index) => sum + value * (recent.length - index), 0)
      / recent.reduce((sum, _value, index) => sum + (recent.length - index), 0)
    : 0;
  const [current] = await q(
    `SELECT COALESCE(SUM(t.amount),0) spent FROM transactions t JOIN categories c USING (category_id)
     WHERE t.user_id=? AND c.type='EXPENSE' AND DATE_FORMAT(t.txn_date,'%Y-%m')=?`,
    [req.user.user_id, month]);
  const forecast = Math.round((weighted || average) * 100) / 100;
  res.json({ month, average: Math.round(average * 100) / 100, forecast, spent: Number(current.spent),
    remaining: Math.max(0, Math.round((forecast - Number(current.spent)) * 100) / 100), history: history.reverse() });
});

// ---- 4.0 Analytics ----
app.get('/api/analytics', async (req, res) => {
  const uid = req.user.user_id;
  if (!isMonth(req.query.month)) throw fail(400, 'Invalid month');
  const byCategory = await q(
    `SELECT c.name category,SUM(t.amount) total FROM transactions t JOIN categories c USING (category_id)
     WHERE t.user_id=? AND c.type='EXPENSE' AND DATE_FORMAT(t.txn_date,'%Y-%m')=? GROUP BY c.name ORDER BY total DESC`,
    [uid, req.query.month]);
  const trend = await q(
    `SELECT DATE_FORMAT(t.txn_date,'%Y-%m') month,
       SUM(IF(c.type='INCOME',t.amount,0)) income, SUM(IF(c.type='EXPENSE',t.amount,0)) expense
     FROM transactions t JOIN categories c USING (category_id)
     WHERE t.user_id=? AND DATE_FORMAT(t.txn_date,'%Y-%m')<=? GROUP BY month ORDER BY month DESC LIMIT 6`,
    [uid, req.query.month]);
  res.json({ byCategory, trend: trend.reverse() });
});

app.get('/api/reports', async (req, res) => {
  const { from, to } = req.query;
  if (!isMonth(from) || !isMonth(to) || from > to) throw fail(400, 'Choose a valid report range');
  const monthCount = (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12
    + Number(to.slice(5, 7)) - Number(from.slice(5, 7)) + 1;
  if (monthCount > 24) throw fail(400, 'Report ranges can include up to 24 months');
  const uid = req.user.user_id;
  const trend = await q(
    `SELECT DATE_FORMAT(t.txn_date,'%Y-%m') month,
       SUM(IF(c.type='INCOME',t.amount,0)) income, SUM(IF(c.type='EXPENSE',t.amount,0)) expense
     FROM transactions t JOIN categories c USING (category_id)
     WHERE t.user_id=? AND DATE_FORMAT(t.txn_date,'%Y-%m') BETWEEN ? AND ?
     GROUP BY month ORDER BY month`, [uid, from, to]);
  const byCategory = await q(
    `SELECT c.name category,SUM(t.amount) total FROM transactions t JOIN categories c USING (category_id)
     WHERE t.user_id=? AND c.type='EXPENSE' AND DATE_FORMAT(t.txn_date,'%Y-%m') BETWEEN ? AND ?
     GROUP BY c.category_id,c.name ORDER BY total DESC`, [uid, from, to]);
  const totals = trend.reduce((result, month) => ({
    income: result.income + month.income,
    expense: result.expense + month.expense,
  }), { income: 0, expense: 0 });
  res.json({ trend, byCategory, totals: { ...totals, net: totals.income - totals.expense } });
});

function importRows(csv) {
  if (typeof csv !== 'string' || csv.length > 200000) throw fail(400, 'Choose a CSV file smaller than 200 KB');
  let rows;
  try { rows = parseCsv(csv); } catch (e) { throw fail(400, e.message); }
  if (rows.length < 2) throw fail(400, 'CSV must contain a header and at least one transaction');
  if (rows.length > 501) throw fail(400, 'Import up to 500 transactions at a time');
  const header = rows[0].map((cell) => cell.trim().toLowerCase());
  const columns = Object.fromEntries(['date', 'type', 'category', 'amount', 'note']
    .map((column) => [column, header.indexOf(column)]));
  if (['date', 'type', 'category', 'amount'].some((column) => columns[column] < 0)) {
    throw fail(400, 'CSV needs Date, Type, Category and Amount columns; Note is optional');
  }
  return rows.slice(1).map((cells, index) => ({ cells, row: index + 2, columns }));
}

const txnSignature = (txn) => JSON.stringify([
  txn.txn_date, txn.category_id, Number(txn.amount).toFixed(2), txn.note,
]);

async function previewImport(csv, uid) {
  const inputRows = importRows(csv);
  const allCategories = await categories();
  const existing = await q('SELECT txn_date,category_id,amount,note FROM transactions WHERE user_id=?', [uid]);
  const seen = new Set(existing.map(txnSignature));
  const valid = [];
  const errors = [];
  let duplicates = 0;
  for (const { cells, row, columns } of inputRows) {
    const [date, typeRaw, categoryName, amountRaw, noteRaw] =
      ['date', 'type', 'category', 'amount', 'note'].map((column) => columns[column] < 0 ? '' : cells[columns[column]] || '');
    const type = typeRaw.trim().toUpperCase();
    const category = allCategories.find((item) => item.type === type && item.name.toLowerCase() === categoryName.trim().toLowerCase());
    if (!isDate(date.trim())) { errors.push({ row, message: 'Invalid date' }); continue; }
    if (!['INCOME', 'EXPENSE'].includes(type)) { errors.push({ row, message: 'Type must be INCOME or EXPENSE' }); continue; }
    if (!category) { errors.push({ row, message: 'Category does not match a category in this account' }); continue; }
    let amount;
    try { amount = money(amountRaw); } catch (e) { errors.push({ row, message: e.message }); continue; }
    const txn = { txn_date: date.trim(), category_id: category.category_id, amount, note: text(noteRaw, 200) };
    const key = txnSignature(txn);
    if (seen.has(key)) { duplicates += 1; continue; }
    seen.add(key);
    valid.push({ ...txn, type, category: category.name });
  }
  return { valid, errors, duplicates };
}

app.post('/api/import/preview', async (req, res) => {
  const result = await previewImport(req.body?.csv, req.user.user_id);
  res.json({
    validCount: result.valid.length,
    duplicateCount: result.duplicates,
    errors: result.errors,
    rows: result.valid.slice(0, 10).map(({ txn_date, type, category, amount, note }) =>
      ({ txn_date, type, category, amount, note })),
  });
});
app.post('/api/import', async (req, res) => {
  const result = await previewImport(req.body?.csv, req.user.user_id);
  const connection = await pool.getConnection();
  try {
    await connection.beginTransaction();
    for (const txn of result.valid) {
      await connection.execute(
        'INSERT INTO transactions (user_id,category_id,amount,txn_date,note) VALUES (?,?,?,?,?)',
        [req.user.user_id, txn.category_id, txn.amount, txn.txn_date, txn.note],
      );
    }
    await connection.commit();
  } catch (e) {
    await connection.rollback();
    throw e;
  } finally { connection.release(); }
  if (result.valid.length) await checkBudgets(req.user.user_id);
  res.json({ imported: result.valid.length, duplicateCount: result.duplicates, errors: result.errors });
});

app.get('/api/data/backup', async (req, res) => {
  const uid = req.user.user_id;
  const transactions = await q(
    `SELECT t.txn_date date,c.type,c.name category,t.amount,t.note FROM transactions t
     JOIN categories c USING (category_id) WHERE t.user_id=? ORDER BY t.txn_date,t.txn_id`, [uid]);
  const budgets = await q(
    `SELECT b.month,c.name category,b.limit_amt FROM budgets b JOIN categories c USING (category_id)
     WHERE b.user_id=? ORDER BY b.month,c.name`, [uid]);
  const recurrences = await q(
    `SELECT c.type,c.name category,r.amount,r.note,r.frequency,r.next_date,r.day_of_month,r.end_date,r.active
     FROM recurring_transactions r JOIN categories c USING (category_id)
     WHERE r.user_id=? ORDER BY r.recurrence_id`, [uid]);
  await q('INSERT IGNORE INTO user_settings (user_id) VALUES (?)', [uid]);
  const [settings] = await q('SELECT currency,date_format FROM user_settings WHERE user_id=?', [uid]);
  res.json({ format: 'smart-expense-tracker', version: 1, exportedAt: new Date().toISOString(), settings, transactions, budgets, recurrences });
});
app.post('/api/data/restore', async (req, res) => {
  const backup = req.body;
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)
    || backup.format !== 'smart-expense-tracker' || backup.version !== 1
    || !Array.isArray(backup.transactions) || !Array.isArray(backup.budgets) || !Array.isArray(backup.recurrences)) {
    throw fail(400, 'This is not a supported Smart Expense Tracker backup');
  }
  if (backup.transactions.length + backup.budgets.length + backup.recurrences.length > 5000) {
    throw fail(400, 'Backups can contain up to 5,000 records');
  }
  const allCategories = await categories();
  const findCategory = (name, type) => allCategories.find((item) =>
    item.type === type && item.name.toLowerCase() === String(name || '').toLowerCase());
  const txns = backup.transactions.map((row) => {
    const type = String(row.type || '').toUpperCase();
    const date = String(row.date || row.txn_date || '');
    const category = findCategory(row.category, type);
    if (!['INCOME', 'EXPENSE'].includes(type) || !isDate(date) || !category) {
      throw fail(400, 'Backup contains a transaction with an invalid date, type or category');
    }
    return { type, txn_date: date, category_id: category.category_id, category: category.name, amount: money(row.amount), note: text(row.note, 200) };
  });
  const budgets = backup.budgets.map((row) => {
    const category = findCategory(row.category, 'EXPENSE');
    if (!category || !isMonth(String(row.month || ''))) throw fail(400, 'Backup contains an invalid budget');
    return { category_id: category.category_id, month: row.month, limit_amt: money(row.limit_amt) };
  });
  const recurrences = backup.recurrences.map((row) => {
    const type = String(row.type || '').toUpperCase();
    const category = findCategory(row.category, type);
    const nextDate = String(row.next_date || '');
    const endDate = row.end_date ? String(row.end_date) : null;
    if (!['INCOME', 'EXPENSE'].includes(type) || !category || !isDate(nextDate)
      || (endDate && (!isDate(endDate) || endDate < nextDate))
      || !['WEEKLY', 'MONTHLY'].includes(row.frequency)) {
      throw fail(400, 'Backup contains an invalid recurring schedule');
    }
    return {
      type, category_id: category.category_id, amount: money(row.amount), note: text(row.note, 200),
      frequency: row.frequency, next_date: nextDate, day_of_month: Math.min(31, Math.max(1, Number(row.day_of_month) || Number(nextDate.slice(-2)))),
      end_date: endDate, active: Boolean(row.active),
    };
  });
  const settings = backup.settings || {};
  const currency = ['INR', 'USD', 'EUR', 'GBP', 'CAD', 'AUD'].includes(settings.currency) ? settings.currency : 'INR';
  const dateFormat = ['DMY', 'MDY', 'YMD'].includes(settings.date_format) ? settings.date_format : 'DMY';
  const existing = await q('SELECT txn_date,category_id,amount,note FROM transactions WHERE user_id=?', [req.user.user_id]);
  const signatures = new Set(existing.map(txnSignature));
  const connection = await pool.getConnection();
  let importedTransactions = 0;
  let restoredRecurrences = 0;
  try {
    await connection.beginTransaction();
    for (const txn of txns) {
      const signature = txnSignature(txn);
      if (signatures.has(signature)) continue;
      await connection.execute('INSERT INTO transactions (user_id,category_id,amount,txn_date,note) VALUES (?,?,?,?,?)',
        [req.user.user_id, txn.category_id, txn.amount, txn.txn_date, txn.note]);
      signatures.add(signature);
      importedTransactions += 1;
    }
    for (const budget of budgets) {
      await connection.execute(
        'INSERT INTO budgets (user_id,category_id,month,limit_amt) VALUES (?,?,?,?) ON DUPLICATE KEY UPDATE limit_amt=VALUES(limit_amt)',
        [req.user.user_id, budget.category_id, budget.month, budget.limit_amt],
      );
    }
    const [currentRecurrences] = await connection.execute(
      'SELECT category_id,type,amount,note,frequency,next_date,end_date,active FROM recurring_transactions WHERE user_id=?',
      [req.user.user_id],
    );
    const recurrenceKey = (row) => JSON.stringify([
      row.category_id, row.type, Number(row.amount).toFixed(2), row.note, row.frequency, row.next_date, row.end_date, Boolean(row.active),
    ]);
    const recurrenceKeys = new Set(currentRecurrences.map(recurrenceKey));
    for (const recurrence of recurrences) {
      if (recurrenceKeys.has(recurrenceKey(recurrence))) continue;
      await connection.execute(
        `INSERT INTO recurring_transactions
         (user_id,category_id,type,amount,note,frequency,next_date,day_of_month,end_date,active)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [req.user.user_id, recurrence.category_id, recurrence.type, recurrence.amount, recurrence.note,
          recurrence.frequency, recurrence.next_date, recurrence.day_of_month, recurrence.end_date, recurrence.active],
      );
      recurrenceKeys.add(recurrenceKey(recurrence));
      restoredRecurrences += 1;
    }
    await connection.execute(
      `INSERT INTO user_settings (user_id,currency,date_format) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE currency=VALUES(currency),date_format=VALUES(date_format)`,
      [req.user.user_id, currency, dateFormat],
    );
    await connection.commit();
  } catch (e) {
    await connection.rollback();
    throw e;
  } finally { connection.release(); }
  await checkBudgets(req.user.user_id);
  res.json({ importedTransactions, restoredBudgets: budgets.length, restoredRecurrences });
});
app.get('/api/export.csv', async (req, res) => {
  if (req.query.from || req.query.to) {
    const { from, to } = req.query;
    if (!isMonth(from) || !isMonth(to) || from > to) throw fail(400, 'Choose a valid export range');
    const rows = await q(
      `${TXN_SQL} AND DATE_FORMAT(t.txn_date,'%Y-%m') BETWEEN ? AND ? ORDER BY t.txn_date,t.txn_id`,
      [req.user.user_id, from, to]);
    res.type('text/csv').attachment(`transactions-${from}-to-${to}.csv`).send(toCsv(rows));
    return;
  }
  res.type('text/csv').attachment('transactions.csv').send(toCsv(await txnsFor(req.user.user_id, req.query.month)));
});

// ---- Admin ----
const admin = express.Router();
app.use('/api/admin', (req, res, next) => {
  if (req.user.role !== 'ADMIN') throw fail(403, 'Admins only');
  next();
}, admin);
admin.get('/users', async (req, res) => res.json(await q('SELECT user_id,name,email,role FROM users ORDER BY user_id')));
admin.delete('/users/:id', async (req, res) => {
  const id = Number(req.params.id) || 0;
  if (id === req.user.user_id) throw fail(400, 'You cannot delete yourself');
  await q('DELETE FROM users WHERE user_id=?', [id]);
  logLine(`admin ${req.user.user_id} deleted user ${id}`);
  res.json({ ok: true });
});
admin.get('/categories', async (req, res) => res.json(await categories()));
admin.post('/categories', async (req, res) => {
  const name = text(req.body.name, 50);
  const type = req.body.type;
  if (!['INCOME', 'EXPENSE'].includes(type)) throw fail(400, 'Choose a valid category type');
  if (!name) throw fail(400, 'Enter a category name');
  await q('INSERT INTO categories (name,type,keywords) VALUES (?,?,?) ON DUPLICATE KEY UPDATE keywords=?',
    [name, type, text(req.body.keywords, 500), text(req.body.keywords, 500)]);
  res.json({ ok: true });
});
admin.put('/categories/:id', async (req, res) => {
  const id = Number(req.params.id) || 0;
  const name = text(req.body.name, 50);
  const { type } = req.body;
  const keywords = text(req.body.keywords, 500);
  if (!name) throw fail(400, 'Enter a category name');
  if (!['INCOME', 'EXPENSE'].includes(type)) throw fail(400, 'Choose a valid category type');
  const [existing] = await q('SELECT category_id,type FROM categories WHERE category_id=?', [id]);
  if (!existing) throw fail(404, 'Category not found');
  if (existing.type !== type) {
    const [references] = await q(
      `SELECT
         (SELECT COUNT(*) FROM transactions WHERE category_id=?) +
         (SELECT COUNT(*) FROM budgets WHERE category_id=?) +
         (SELECT COUNT(*) FROM recurring_transactions WHERE category_id=?) AS total`,
      [id, id, id]);
    if (references.total) throw fail(409, 'Cannot change a category type while it is in use');
  }
  try {
    await q('UPDATE categories SET name=?,type=?,keywords=? WHERE category_id=?', [name, type, keywords, id]);
  } catch (e) {
    if (e.code === 'ER_DUP_ENTRY') throw fail(409, 'A category with this name and type already exists');
    throw e;
  }
  res.json({ ok: true });
});
admin.delete('/categories/:id', async (req, res) => {
  const id = Number(req.params.id) || 0;
  const [category] = await q('SELECT category_id FROM categories WHERE category_id=?', [id]);
  if (!category) throw fail(404, 'Category not found');
  const [references] = await q(
    `SELECT
       (SELECT COUNT(*) FROM transactions WHERE category_id=?) +
       (SELECT COUNT(*) FROM budgets WHERE category_id=?) +
       (SELECT COUNT(*) FROM recurring_transactions WHERE category_id=?) AS total`,
    [id, id, id]);
  if (references.total) throw fail(409, 'This category is used by transactions, budgets or schedules and cannot be removed');
  await q('DELETE FROM categories WHERE category_id=?', [id]);
  res.json({ ok: true });
});
admin.get('/logs', (req, res) => res.json({ uptimeSeconds: Math.round(process.uptime()), lines: readLogs() }));
admin.get('/backup', async (req, res) => {
  const data = await snapshot();
  data.users.forEach((u) => delete u.password_hash);
  res.attachment(`backup-${new Date().toISOString().slice(0, 10)}.json`).json(data);
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

const dist = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
if (fs.existsSync(dist)) app.use(express.static(dist));

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) { console.error(err); logLine(`error ${req.method} ${req.path}: ${err.message}`); }
  res.status(status).json({ error: status === 500 ? 'Something went wrong' : err.message });
});
