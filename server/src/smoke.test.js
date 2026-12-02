// End-to-end walk of the whole Phase 1 workflow against a running DB.
// Run: DATABASE_URL=... node src/smoke.test.js
import assert from 'assert';
import pg from 'pg';
// Use a dedicated database so the reset below can never touch real data
const baseUrl = process.env.DATABASE_URL || 'postgres://icold:icold@localhost:5432/icold';
const admin0 = new pg.Client({ connectionString: baseUrl.replace(/\/[^/]+$/, '/postgres') });
await admin0.connect();
if (!(await admin0.query(`SELECT 1 FROM pg_database WHERE datname='icold_test'`)).rowCount) await admin0.query('CREATE DATABASE icold_test');
await admin0.end();
process.env.DATABASE_URL = baseUrl.replace(/\/[^/]+$/, '/icold_test');
const { migrate, pool } = await import('./db.js');
const { createApp } = await import('./index.js');

await pool.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
await migrate();
const server = createApp().listen(0);
const base = `http://localhost:${server.address().port}/api`;
process.env.API_URL = `http://localhost:${server.address().port}`;

async function call(token, method, url, body, form) {
  const r = await fetch(base + url, {
    method,
    headers: { ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: form || (body ? JSON.stringify(body) : undefined),
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}
const login = async (email) => (await call(null, 'POST', '/auth/login', { email, password: 'password123' })).data.token;
const ok = (r, msg) => assert.ok(r.status < 300, `${msg}: ${r.status} ${JSON.stringify(r.data)}`);
const bad = (r, msg) => assert.ok(r.status >= 400, `${msg} should be rejected`);

const [admin, ops, sales, inst, acc] = await Promise.all(
  ['admin', 'ops', 'sales', 'install', 'accounts'].map((n) => login(`${n}@example.com`)));
assert.ok(admin && ops && sales && inst && acc, 'logins');
bad(await call(null, 'GET', '/quotations'), 'unauthenticated');

const customers = (await call(ops, 'GET', '/customers')).data;
const kfc = customers.find((c) => c.name === 'KFC');
bad(await call(ops, 'POST', '/customers', { name: 'X', payment_terms: [{ label: 'a', percent: 60 }] }), 'terms != 100%');

// Quotation flow
let r = await call(ops, 'POST', '/quotations', { customer_id: kfc.id, title: 'Cold room panels', amount: 100000 });
ok(r, 'create quotation'); const qt = r.data;
bad(await call(sales, 'POST', `/quotations/${qt.id}/approve`), 'sales cannot approve');
bad(await call(ops, 'POST', `/quotations/${qt.id}/approve`), 'ops cannot approve');
ok(await call(ops, 'POST', `/quotations/${qt.id}/submit_approval`), 'submit approval');
ok(await call(admin, 'POST', `/quotations/${qt.id}/approve`), 'approve');
ok(await call(admin, 'POST', `/quotations/${qt.id}/submit_customer`), 'submit to customer');
bad(await call(sales, 'POST', `/quotations/${qt.id}/request_revision`, {}), 'revision needs remarks');
ok(await call(sales, 'POST', `/quotations/${qt.id}/request_revision`, { notes: 'Too expensive' }), 'request revision');
ok(await call(ops, 'PUT', `/quotations/${qt.id}`, { amount: 90000 }), 'revise');
let g = (await call(ops, 'GET', `/quotations/${qt.id}`)).data;
assert.equal(g.status, 'Revised'); assert.equal(g.revision_no, 1);
ok(await call(ops, 'POST', `/quotations/${qt.id}/submit_approval`), 're-submit');
ok(await call(admin, 'POST', `/quotations/${qt.id}/approve`), 're-approve');
ok(await call(admin, 'POST', `/quotations/${qt.id}/submit_customer`), 're-submit customer');
ok(await call(sales, 'POST', `/quotations/${qt.id}/finalize`), 'finalize');
r = await call(sales, 'POST', `/quotations/${qt.id}/award`, {}); ok(r, 'award');
const orderId = r.data.order.id;
g = (await call(ops, 'GET', `/quotations/${qt.id}`)).data;
assert.ok(g.history.length >= 9, 'revision history kept');

// Order: terms copied (50/40/10)
let o = (await call(sales, 'GET', `/orders/${orderId}`)).data;
assert.deepEqual(o.terms.map((t) => t.percent), [50, 40, 10]);
assert.equal(o.terms[0].amount, 45000);

// Site + drawing
bad(await call(ops, 'PUT', `/orders/${orderId}/production`, { production_status: 'In Progress' }), 'production before drawing');
ok(await call(sales, 'PUT', `/orders/${orderId}/site`, { site_name: 'KFC Vasundhara', site_address: 'Ghaziabad', site_visit_required: false }), 'site');
ok(await call(ops, 'PUT', `/orders/${orderId}/drawing`, { status: 'Submitted for Approval' }), 'drawing submit');
ok(await call(sales, 'PUT', `/orders/${orderId}/drawing`, { status: 'Approved' }), 'drawing approve');
ok(await call(ops, 'PUT', `/orders/${orderId}/production`, { factory_name: 'Plant 1', production_code: 'P-101', production_status: 'In Progress', production_start: '2026-11-10', expected_completion: '2026-11-25' }), 'production');
ok(await call(ops, 'PUT', `/orders/${orderId}/production`, { production_status: 'Completed' }), 'production done');

// Material hold until payment
r = await call(ops, 'POST', `/orders/${orderId}/dispatch-action`, { action: 'mark_ready' }); ok(r, 'mark ready');
assert.match(r.data.dispatch_status, /Hold/);
bad(await call(ops, 'POST', `/orders/${orderId}/dispatch-action`, { action: 'dispatch' }), 'dispatch while payment pending');
o = (await call(acc, 'GET', `/orders/${orderId}`)).data;
ok(await call(acc, 'POST', '/payments', { order_id: orderId, kind: 'supply', term_id: o.terms[0].id, amount: 45000, reference: 'UTR1' }), 'advance payment');
bad(await call(ops, 'POST', `/orders/${orderId}/dispatch-action`, { action: 'release_hold' }), 'still 40% pending');
ok(await call(acc, 'POST', '/payments', { order_id: orderId, kind: 'supply', term_id: o.terms[1].id, amount: 36000, reference: 'UTR2' }), 'pre-dispatch payment');
ok(await call(ops, 'POST', `/orders/${orderId}/dispatch-action`, { action: 'release_hold' }), 'release hold');
r = await call(ops, 'POST', `/orders/${orderId}/dispatch-action`, { action: 'dispatch', vehicle_details: 'UP14 AB 1234' }); ok(r, 'dispatch');
ok(await call(ops, 'POST', `/orders/${orderId}/dispatch-action`, { action: 'delivered' }), 'delivered');
ok(await call(acc, 'POST', '/invoices', { kind: 'supply', invoice_no: 'SUP-1', order_id: orderId, amount: 81000 }), 'supply invoice');

// Installation auto-created at dispatch
let list = (await call(inst, 'GET', '/installations')).data;
const i = list.rows.find((x) => x.order_id === orderId);
assert.ok(i, 'installation auto-created'); assert.equal(i.brand, 'KFC'); assert.equal(i.status, 'Pending');
const vendor = (await call(inst, 'POST', '/vendors', { name: 'ABC Installers', phone: '999' })).data;
ok(await call(inst, 'PUT', `/installations/${i.id}`, { vendor_id: vendor.id, installation_date: '2026-12-01', assigned_team: 'Team A' }), 'assign vendor');
bad(await call(inst, 'POST', `/installations/${i.id}/status`, { status: 'On Hold' }), 'hold needs reason');
ok(await call(inst, 'POST', `/installations/${i.id}/status`, { status: 'On Hold', remarks: 'Power supply not available' }), 'hold');
ok(await call(inst, 'POST', `/installations/${i.id}/status`, { status: 'In Process' }), 'in process');

// Completion needs documents
const fd = (files) => { const f = new FormData(); f.set('completion_remarks', 'All good'); for (const [k, name] of files) f.append(k, new Blob(['x']), name); return f; };
r = await call(inst, 'POST', `/installations/${i.id}/complete`, null, fd([['po', 'po.pdf']]));
bad(r, 'complete with missing docs'); assert.match(r.data.error, /Job Sheet/);
r = await call(inst, 'POST', `/installations/${i.id}/complete`, null, fd([['job_sheet', 'js.pdf'], ['service_report', 'isr.pdf'], ['extra_piping_pi', 'pi.pdf']]));
ok(r, 'complete');
const mail = (await pool.query(`SELECT * FROM email_log WHERE event='installation_completed' ORDER BY id DESC LIMIT 1`)).rows[0];
assert.ok(mail, 'accounts email logged'); assert.match(mail.body, /KFC Vasundhara/); assert.match(mail.attachments, /pi\.pdf/);
assert.match(mail.body, /api\/documents\/\d+\/download\?token=/);
const link = mail.body.match(/(http\S+download\?token=\S+)/)[1];
assert.equal((await fetch(link)).status, 200, 'email document link works unauthenticated');
assert.equal((await call(inst, 'GET', '/installations?status=Complete')).data.rows.length, 1);
const hist = (await call(inst, 'GET', `/installations/${i.id}`)).data.history;
assert.deepEqual(hist.map((h) => h.status), ['Complete', 'In Process', 'On Hold', 'Pending']);

// Service invoice + service payment history
ok(await call(acc, 'POST', '/invoices', { kind: 'service', invoice_no: 'SRV-1', installation_id: i.id, amount: 63000 }), 'service invoice');
ok(await call(acc, 'POST', '/payments', { order_id: orderId, kind: 'service', term_id: o.terms[2].id, amount: 9000 }), 'service payment');
assert.equal((await call(acc, 'GET', '/payments?kind=service')).data.length, 1);
assert.equal((await call(acc, 'GET', '/payments?kind=supply')).data.length, 2);

// Vendor bills
r = await call(acc, 'POST', '/vendor-bills', { vendor_id: vendor.id, invoice_no: 'VB-1', bill_amount: 40000, bill_receive_date: '2026-12-05' }); ok(r, 'vendor bill');
ok(await call(ops, 'PUT', `/vendor-bills/${r.data.id}`, { approved_by: 'Rahul', approved_by_2: 'Sameer', payment_status: 'Approved' }), 'approve bill');
const vb = (await call(acc, 'GET', '/vendor-bills?payment_status=Unpaid&search=ABC')).data;
assert.equal(vb.rows.length, 1); assert.equal(vb.summary.outstanding, 40000);

// Dashboards + permissions
const dash = (await call(admin, 'GET', '/dashboard')).data;
assert.equal(dash.management['Orders Awarded'], 1); assert.equal(dash.installation.Completed, 1);
bad(await call(sales, 'GET', '/vendor-bills'), 'sales cannot see vendor bills');
bad(await call(inst, 'GET', '/invoices'), 'installation cannot see invoices');
console.log('ALL SMOKE CHECKS PASSED');
server.close(); await pool.end(); process.exit(0);
