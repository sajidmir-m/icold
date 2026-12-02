import 'dotenv/config';
import pg from 'pg';
import fs from 'fs';
import path from 'path';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';

pg.types.setTypeParser(1082, (v) => v); // keep DATE columns as plain YYYY-MM-DD strings (no timezone shift)
const here = path.dirname(fileURLToPath(import.meta.url));

export const pool = new pg.Pool({
  connectionString: process.env.DATABASE_URL || 'postgres://icold:icold@localhost:15432/icold',
});

// A dropped idle connection (e.g. Postgres restarted) must not crash the API; the pool reconnects on next query.
pool.on('error', (err) => console.error('Postgres connection error (will reconnect):', err.message));

export const q = (sql, params = []) => pool.query(sql, params);
export const one = async (sql, params = []) => (await pool.query(sql, params)).rows[0];
export const many = async (sql, params = []) => (await pool.query(sql, params)).rows;

// '' -> null so optional date/number columns accept blank form fields
export const clean = (v) => (v === '' || v === undefined ? null : v);

export function insertSql(table, cols, body, extra = {}) {
  const data = { ...pick(body, cols), ...extra };
  const keys = Object.keys(data);
  const vals = keys.map((k) => clean(data[k]));
  return {
    sql: `INSERT INTO ${table} (${keys.join(',')}) VALUES (${keys.map((_, i) => '$' + (i + 1)).join(',')}) RETURNING *`,
    vals,
  };
}

export function updateSql(table, cols, body, id, extra = {}) {
  const data = { ...pick(body, cols), ...extra };
  const keys = Object.keys(data);
  if (!keys.length) return null;
  const vals = keys.map((k) => clean(data[k]));
  return {
    sql: `UPDATE ${table} SET ${keys.map((k, i) => `${k}=$${i + 1}`).join(',')} WHERE id=$${keys.length + 1} RETURNING *`,
    vals: [...vals, id],
  };
}

export function pick(obj, keys) {
  const out = {};
  for (const k of keys) if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k];
  return out;
}

export async function migrate() {
  await q(fs.readFileSync(path.join(here, 'schema.sql'), 'utf8'));
  const { rows } = await q('SELECT count(*)::int AS n FROM users');
  if (rows[0].n === 0) await seed();
}

async function seed() {
  const hash = await bcrypt.hash('password123', 10);
  const users = [
    ['Admin', 'admin@example.com', 'admin'],
    ['Operations User', 'ops@example.com', 'operations'],
    ['Sales Manager', 'sales@example.com', 'sales'],
    ['Installation Manager', 'install@example.com', 'installation'],
    ['Accounts Team', 'accounts@example.com', 'accounts'],
  ];
  for (const [name, email, role] of users) {
    await q('INSERT INTO users(name,email,password_hash,role) VALUES ($1,$2,$3,$4)', [name, email, hash, role]);
  }
  await q(`INSERT INTO settings(key,value) VALUES ('accounts_email',''),('company_name','Company')
           ON CONFLICT DO NOTHING`);
  const terms = (a) => JSON.stringify(a);
  const customers = [
    ["McDonald's", "McDonald's (McD)", 'QSR', terms([
      { label: 'Advance', percent: 30, due_stage: 'advance' },
      { label: 'Before Dispatch', percent: 50, due_stage: 'before_dispatch' },
      { label: 'Remaining', percent: 20, due_stage: 'other' }])],
    ['Burger King', 'Burger King (BK)', 'QSR', terms([
      { label: 'Advance', percent: 50, due_stage: 'advance' },
      { label: 'Before Dispatch', percent: 50, due_stage: 'before_dispatch' }])],
    ['KFC', 'KFC', 'QSR', terms([
      { label: 'Advance', percent: 50, due_stage: 'advance' },
      { label: 'Before Dispatch', percent: 40, due_stage: 'before_dispatch' },
      { label: 'After Installation', percent: 10, due_stage: 'after_installation' }])],
  ];
  for (const [name, brand, type, t] of customers) {
    await q('INSERT INTO customers(name,brand,customer_type,payment_terms) VALUES ($1,$2,$3,$4)', [name, brand, type, t]);
  }
  console.log('Seeded demo users (password: password123) and sample customers.');
}
