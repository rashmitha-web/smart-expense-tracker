import 'dotenv/config';
import fs from 'node:fs/promises';
import mysql from 'mysql2/promise';
import bcrypt from 'bcryptjs';
import { dbConfig, dbName, pool, q } from './db.js';

const defaults = [
  ['Food', 'EXPENSE', 'swiggy,zomato,lunch,dinner,breakfast,tea,coffee,canteen,restaurant,snacks,pizza'],
  ['Transport', 'EXPENSE', 'uber,ola,rapido,metro,bus,petrol,fuel,auto,cab,train'],
  ['Shopping', 'EXPENSE', 'amazon,flipkart,myntra,clothes,shoes'],
  ['Bills', 'EXPENSE', 'electricity,recharge,wifi,internet,water,rent,gas'],
  ['Education', 'EXPENSE', 'book,books,course,fees,stationery,exam,xerox'],
  ['Entertainment', 'EXPENSE', 'movie,netflix,spotify,game,concert'],
  ['Health', 'EXPENSE', 'pharmacy,medicine,doctor,hospital,gym'],
  ['Other', 'EXPENSE', ''],
  ['Salary', 'INCOME', 'salary,stipend,payroll'],
  ['Allowance', 'INCOME', 'allowance,pocket money'],
  ['Other Income', 'INCOME', ''],
];

const root = await mysql.createConnection({ ...dbConfig, multipleStatements: true });
await root.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\``);
await root.query(`USE \`${dbName}\``);
await root.query(await fs.readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
const [authVersionColumn] = await root.query(
  "SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME='users' AND COLUMN_NAME='auth_version'",
  [dbName],
);
if (!authVersionColumn.length) {
  await root.query('ALTER TABLE users ADD COLUMN auth_version INT UNSIGNED NOT NULL DEFAULT 0');
}
for (const [column, definition] of [
  ['currency', "VARCHAR(3) NOT NULL DEFAULT 'INR'"],
  ['original_amount', 'DECIMAL(12,2) NULL'],
  ['exchange_rate', 'DECIMAL(16,8) NOT NULL DEFAULT 1'],
]) {
  const [columnRow] = await root.query(
    'SELECT COLUMN_NAME FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=? AND TABLE_NAME=? AND COLUMN_NAME=?',
    [dbName, 'transactions', column],
  );
  if (!columnRow.length) await root.query(`ALTER TABLE transactions ADD COLUMN ${column} ${definition}`);
}
await root.end();

for (const c of defaults) await q('INSERT IGNORE INTO categories (name,type,keywords) VALUES (?,?,?)', c);
for (const [currency, rate] of [
  ['INR', 1], ['USD', 83], ['EUR', 90], ['GBP', 106], ['CAD', 61], ['AUD', 54],
]) await q('INSERT IGNORE INTO currency_rates (currency,rate_to_base) VALUES (?,?)', [currency, rate]);
const { ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
if (ADMIN_EMAIL && ADMIN_PASSWORD) {
  await q("INSERT IGNORE INTO users (name,email,password_hash,role) VALUES ('Admin',?,?,'ADMIN')",
    [ADMIN_EMAIL.toLowerCase(), await bcrypt.hash(ADMIN_PASSWORD, 10)]);
}
console.log('Database ready:', dbName);
await pool.end();
