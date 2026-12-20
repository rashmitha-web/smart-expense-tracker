import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { q } from './db.js';

const base = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const logFile = path.join(base, 'logs/uptime.log');

export function logLine(msg) {
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  fs.appendFileSync(logFile, `${new Date().toISOString()} ${msg}\n`);
}
export const readLogs = () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').trim().split('\n').slice(-100).reverse() : []);

export async function snapshot() {
  const data = {};
  for (const t of ['users', 'categories', 'transactions', 'budgets', 'alerts', 'user_settings', 'recurring_transactions']) {
    data[t] = await q(`SELECT * FROM ${t}`);
  }
  return data;
}

// Automated backup: keeps the last 7 daily files.
export async function backup() {
  const dir = path.join(base, 'backups');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `backup-${new Date().toISOString().slice(0, 10)}.json`), JSON.stringify(await snapshot()));
  fs.readdirSync(dir).sort().slice(0, -7).forEach((f) => fs.unlinkSync(path.join(dir, f)));
}
