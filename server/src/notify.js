import nodemailer from 'nodemailer';
import path from 'path';
import { q, many, one } from './db.js';
import { signDoc } from './auth.js';

let transport;
function getTransport() {
  if (transport !== undefined) return transport;
  transport = process.env.SMTP_HOST
    ? nodemailer.createTransport({
        host: process.env.SMTP_HOST,
        port: Number(process.env.SMTP_PORT || 587),
        auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
      })
    : null;
  return transport;
}

export const UPLOAD_DIR = path.resolve(process.cwd(), 'uploads');
export const docLink = (d) => `${process.env.API_URL || 'http://localhost:4000'}/api/documents/${d.id}/download?token=${signDoc(d.id)}`;

async function sendEmail({ event, to, subject, body, docs = [] }) {
  const links = docs.map((d) => `${d.doc_type}: ${d.original_name} - ${docLink(d)}`);
  const text = [body, links.length ? '\nDocuments:\n' + links.join('\n') : ''].join('\n');
  const t = getTransport();
  let status = 'logged', error = null;
  if (t) {
    try {
      await t.sendMail({
        from: process.env.SMTP_FROM || 'workflow@example.com',
        to, subject, text,
        attachments: docs.map((d) => ({ filename: d.original_name, path: path.join(UPLOAD_DIR, d.stored_name) })),
      });
      status = 'sent';
    } catch (e) { status = 'failed'; error = e.message; }
  }
  await q('INSERT INTO email_log(event,to_addr,subject,body,attachments,status,error) VALUES ($1,$2,$3,$4,$5,$6,$7)',
    [event, to, subject, text, docs.map((d) => d.original_name).join(', ') || null, status, error]);
}

/**
 * Notify users by role (in-app + email). Also emails the configured Accounts address
 * when roles include 'accounts'.
 */
export async function notify({ event, roles = [], userIds = [], title, body, link, docs = [], excludeUserId }) {
  try {
    const users = await many(
      `SELECT id,email FROM users WHERE active AND (role = ANY($1) OR id = ANY($2) OR role = 'admin' AND $3)`,
      [roles, userIds, roles.includes('admin')]);
    const targets = users.filter((u) => u.id !== excludeUserId);
    const emails = new Set(targets.map((u) => u.email));
    if (roles.includes('accounts')) {
      const s = await one(`SELECT value FROM settings WHERE key='accounts_email'`);
      if (s?.value) s.value.split(',').map((x) => x.trim()).filter(Boolean).forEach((e) => emails.add(e));
    }
    for (const u of targets) {
      await q('INSERT INTO notifications(user_id,event,title,body,link) VALUES ($1,$2,$3,$4,$5)',
        [u.id, event, title, body, link]);
    }
    for (const to of emails) await sendEmail({ event, to, subject: title, body, docs });
  } catch (e) {
    console.error('notify failed', e.message);
  }
}
