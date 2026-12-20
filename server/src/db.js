import 'dotenv/config';
import mysql from 'mysql2/promise';

export const dbConfig = {
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
};
export const dbName = process.env.DB_NAME || 'expense_tracker';
export const pool = mysql.createPool({ ...dbConfig, database: dbName, dateStrings: true, decimalNumbers: true });
export const q = async (sql, params = []) => (await pool.execute(sql, params))[0];
