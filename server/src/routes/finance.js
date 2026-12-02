import { Router } from 'express';
import { q, one, many, insertSql, updateSql } from '../db.js';
import { allow, wrap } from '../auth.js';
import { orderTerms } from './orders.js';

export const router = Router();

// ---------- invoices ----------
const INV = ['kind', 'invoice_no', 'invoice_date', 'order_id', 'installation_id', 'customer_name', 'site_name', 'brand',
  'amount', 'payment_status', 'payment_received_date', 'remarks'];
const ISEL = `SELECT i.*, o.order_no,
  (SELECT count(*)::int FROM documents d WHERE d.entity_type='invoice' AND d.entity_id=i.id) AS doc_count
  FROM invoices i LEFT JOIN orders o ON o.id=i.order_id`;

router.get('/invoices', allow('accounts', 'sales', 'operations'), wrap(async (req, res) => {
  const { kind, payment_status, search } = req.query;
  const conds = [], vals = [];
  if (kind) { vals.push(kind); conds.push(`i.kind=$${vals.length}`); }
  if (payment_status) { vals.push(payment_status); conds.push(`i.payment_status=$${vals.length}`); }
  if (search) { vals.push(`%${search}%`); conds.push(`(i.invoice_no ILIKE $${vals.length} OR i.customer_name ILIKE $${vals.length} OR i.site_name ILIKE $${vals.length} OR i.brand ILIKE $${vals.length})`); }
  const rows = await many(`${ISEL} ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY i.id DESC`, vals);
  const summary = await one(`SELECT
    count(*) FILTER (WHERE kind='supply')::int AS supply_total,
    count(*) FILTER (WHERE kind='service')::int AS service_total,
    count(*)::int AS generated,
    count(*) FILTER (WHERE payment_status='Paid')::int AS paid,
    count(*) FILTER (WHERE payment_status<>'Paid')::int AS unpaid,
    COALESCE(sum(amount) FILTER (WHERE payment_status<>'Paid'),0)::float AS unpaid_amount FROM invoices`);
  const pending_service = (await one(`SELECT count(*)::int AS n FROM installations i WHERE i.status='Complete'
    AND NOT EXISTS (SELECT 1 FROM invoices v WHERE v.kind='service' AND v.installation_id=i.id)`)).n;
  const pending_supply = (await one(`SELECT count(*)::int AS n FROM orders o WHERE o.actual_dispatch_date IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM invoices v WHERE v.kind='supply' AND v.order_id=o.id)`)).n;
  res.json({ rows, summary: { ...summary, pending: pending_service + pending_supply, pending_service, pending_supply } });
}));

router.post('/invoices', allow('accounts', 'operations'), wrap(async (req, res) => {
  const b = req.body;
  if (!['supply', 'service'].includes(b.kind)) return res.status(400).json({ error: 'kind must be supply or service' });
  if (!b.invoice_no) return res.status(400).json({ error: 'Invoice number is required' });
  if (req.user.role === 'operations' && b.kind !== 'supply') return res.status(403).json({ error: 'Only Accounts can create service invoices' });
  const body = { ...b };
  if (b.kind === 'service' && b.installation_id) {
    const inst = await one('SELECT * FROM installations WHERE id=$1', [b.installation_id]);
    if (!inst) return res.status(400).json({ error: 'Installation not found' });
    if (inst.status !== 'Complete') return res.status(400).json({ error: 'Installation is not complete yet' });
    Object.assign(body, { order_id: body.order_id || inst.order_id, site_name: body.site_name || inst.site_name, brand: body.brand || inst.brand });
  }
  if (b.order_id && !body.customer_name) {
    const o = await one('SELECT c.name FROM orders o JOIN customers c ON c.id=o.customer_id WHERE o.id=$1', [b.order_id]);
    body.customer_name = o?.name;
  }
  const { sql, vals } = insertSql('invoices', INV, body);
  res.json(await one(sql, vals));
}));
router.put('/invoices/:id', allow('accounts'), wrap(async (req, res) => {
  const u = updateSql('invoices', INV.filter((c) => c !== 'kind'), req.body, req.params.id);
  res.json(await one(u.sql, u.vals));
}));

// ---------- payments ----------
router.get('/payments', allow('accounts', 'sales'), wrap(async (req, res) => {
  const { kind, order_id } = req.query;
  const conds = [], vals = [];
  if (kind) { vals.push(kind); conds.push(`p.kind=$${vals.length}`); }
  if (order_id) { vals.push(order_id); conds.push(`p.order_id=$${vals.length}`); }
  const rows = await many(`SELECT p.*, o.order_no, c.name AS customer_name, o.total_amount, t.label AS term_label, u.name AS recorded_by_name
    FROM payments p JOIN orders o ON o.id=p.order_id LEFT JOIN customers c ON c.id=o.customer_id
    LEFT JOIN order_payment_terms t ON t.id=p.term_id LEFT JOIN users u ON u.id=p.recorded_by
    ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY p.payment_date DESC, p.id DESC`, vals);
  res.json(rows);
}));
// Order-wise receivable summary: total, received (supply & service), pending
router.get('/payments/summary', allow('accounts', 'sales'), wrap(async (req, res) => {
  res.json(await many(`SELECT o.id, o.order_no, c.name AS customer_name, o.site_name, o.total_amount::float AS total_amount,
    COALESCE(sum(p.amount) FILTER (WHERE p.kind='supply'),0)::float AS supply_received,
    COALESCE(sum(p.amount) FILTER (WHERE p.kind='service'),0)::float AS service_received,
    GREATEST(o.total_amount - COALESCE(sum(p.amount),0),0)::float AS pending
    FROM orders o LEFT JOIN customers c ON c.id=o.customer_id LEFT JOIN payments p ON p.order_id=o.id
    GROUP BY o.id, c.name ORDER BY o.id DESC`));
}));
router.get('/orders/:id/terms', allow('accounts', 'sales', 'operations'), wrap(async (req, res) => {
  const o = await one('SELECT id,total_amount FROM orders WHERE id=$1', [req.params.id]);
  res.json(o ? await orderTerms(o.id, o.total_amount) : []);
}));
router.post('/payments', allow('accounts', 'sales'), wrap(async (req, res) => {
  const b = req.body;
  if (!b.order_id || !(Number(b.amount) > 0)) return res.status(400).json({ error: 'Order and a positive amount are required' });
  const { sql, vals } = insertSql('payments', ['order_id', 'kind', 'term_id', 'invoice_id', 'amount', 'payment_date', 'reference', 'notes'],
    { ...b, kind: b.kind || 'supply', payment_date: b.payment_date || new Date().toISOString().slice(0, 10) }, { recorded_by: req.user.id });
  const p = await one(sql, vals);
  if (p.invoice_id) await refreshInvoice(p.invoice_id);
  res.json(p);
}));
router.delete('/payments/:id', allow('accounts'), wrap(async (req, res) => {
  const p = await one('DELETE FROM payments WHERE id=$1 RETURNING *', [req.params.id]);
  if (p?.invoice_id) await refreshInvoice(p.invoice_id);
  res.json({ ok: true });
}));
async function refreshInvoice(id) {
  const r = await one(`SELECT i.amount, COALESCE(sum(p.amount),0) AS paid, max(p.payment_date) AS last
    FROM invoices i LEFT JOIN payments p ON p.invoice_id=i.id WHERE i.id=$1 GROUP BY i.id`, [id]);
  if (!r) return;
  const status = Number(r.paid) >= Number(r.amount) && Number(r.amount) > 0 ? 'Paid' : Number(r.paid) > 0 ? 'Partially Paid' : 'Unpaid';
  await q('UPDATE invoices SET payment_status=$1, payment_received_date=$2 WHERE id=$3', [status, status === 'Unpaid' ? null : r.last, id]);
}

// ---------- vendor bills ----------
const VB = ['vendor_id', 'invoice_no', 'installation_id', 'bill_receive_date', 'bill_amount', 'approved_by', 'approved_by_2',
  'submission_date', 'payment_status', 'payment_release_date', 'remarks'];
router.get('/vendor-bills', allow('accounts', 'operations'), wrap(async (req, res) => {
  const { search, payment_status, from, to, sub_from, sub_to, approver, min, max, vendor_id } = req.query;
  const conds = [], vals = [];
  const add = (sql, v) => { vals.push(v); conds.push(sql.replaceAll('?', '$' + vals.length)); };
  if (search) add('(v.name ILIKE ? OR b.invoice_no ILIKE ?)', `%${search}%`);
  if (vendor_id) add('b.vendor_id = ?', vendor_id);
  if (payment_status === 'Paid') conds.push(`b.payment_status='Paid'`);
  else if (payment_status === 'Unpaid') conds.push(`b.payment_status<>'Paid'`);
  else if (payment_status) add('b.payment_status = ?', payment_status);
  if (from) add('b.bill_receive_date >= ?', from);
  if (to) add('b.bill_receive_date <= ?', to);
  if (sub_from) add('b.submission_date >= ?', sub_from);
  if (sub_to) add('b.submission_date <= ?', sub_to);
  if (approver) add('(b.approved_by ILIKE ? OR b.approved_by_2 ILIKE ?)', `%${approver}%`);
  if (min) add('b.bill_amount >= ?', min);
  if (max) add('b.bill_amount <= ?', max);
  const rows = await many(`SELECT b.*, v.name AS vendor_name, i.site_name,
    (SELECT count(*)::int FROM documents d WHERE d.entity_type='vendor_bill' AND d.entity_id=b.id) AS doc_count
    FROM vendor_bills b JOIN vendors v ON v.id=b.vendor_id LEFT JOIN installations i ON i.id=b.installation_id
    ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY b.id DESC`, vals);
  const summary = await one(`SELECT count(*)::int AS total, COALESCE(sum(bill_amount),0)::float AS total_amount,
    count(*) FILTER (WHERE payment_status='Paid')::int AS paid,
    count(*) FILTER (WHERE payment_status<>'Paid')::int AS unpaid,
    count(*) FILTER (WHERE payment_status='Pending Approval')::int AS pending_approval,
    COALESCE(sum(bill_amount) FILTER (WHERE payment_status='Paid'),0)::float AS paid_amount,
    COALESCE(sum(bill_amount) FILTER (WHERE payment_status<>'Paid'),0)::float AS outstanding FROM vendor_bills`);
  res.json({ rows, summary });
}));
router.post('/vendor-bills', allow('accounts'), wrap(async (req, res) => {
  if (!req.body.vendor_id || !req.body.invoice_no) return res.status(400).json({ error: 'Vendor and invoice number are required' });
  const { sql, vals } = insertSql('vendor_bills', VB, req.body);
  res.json(await one(sql, vals));
}));
router.put('/vendor-bills/:id', allow('accounts', 'operations'), wrap(async (req, res) => {
  // Operations (production/management representative) may only record approvals
  const cols = req.user.role === 'operations' ? ['approved_by', 'approved_by_2', 'payment_status', 'remarks'] : VB;
  const u = updateSql('vendor_bills', cols, req.body, req.params.id);
  res.json(await one(u.sql, u.vals));
}));

// ---------- notifications & email log ----------
router.get('/notifications', wrap(async (req, res) => {
  res.json(await many('SELECT * FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 100', [req.user.id]));
}));
router.post('/notifications/read', wrap(async (req, res) => {
  await q('UPDATE notifications SET is_read=TRUE WHERE user_id=$1', [req.user.id]);
  res.json({ ok: true });
}));
router.get('/email-log', allow('accounts'), wrap(async (req, res) => {
  res.json(await many('SELECT * FROM email_log ORDER BY id DESC LIMIT 200'));
}));

// ---------- dashboards ----------
const n = async (sql, p = []) => (await one(sql, p)).n;
router.get('/dashboard', wrap(async (req, res) => {
  const role = req.user.role;
  const out = {};
  const mgmt = ['admin', 'sales'].includes(role);
  if (mgmt) {
    out.management = {
      'Total Quotations': await n('SELECT count(*)::int n FROM quotations'),
      'Pending Approvals': await n(`SELECT count(*)::int n FROM quotations WHERE status='Pending Approval'`),
      'Orders Awarded': await n('SELECT count(*)::int n FROM orders'),
      'Orders in Production': await n(`SELECT count(*)::int n FROM orders WHERE stage='Production' AND drawing_status='Approved'`),
      'Material Ready': await n(`SELECT count(*)::int n FROM orders WHERE dispatch_status IN ('Ready to Dispatch','Material Hold (Awaiting Payment)')`),
      'Pending Dispatch': await n(`SELECT count(*)::int n FROM orders WHERE actual_dispatch_date IS NULL AND production_status='Completed'`),
      'Total Installation Sites': await n('SELECT count(*)::int n FROM installations'),
      'Completed Installations': await n(`SELECT count(*)::int n FROM installations WHERE status='Complete'`),
      'On-Hold Installations': await n(`SELECT count(*)::int n FROM installations WHERE status='On Hold'`),
      'Pending Customer Payments': (await one(`SELECT COALESCE(sum(GREATEST(o.total_amount - COALESCE((SELECT sum(amount) FROM payments p WHERE p.order_id=o.id),0),0)),0)::float n FROM orders o`)).n,
      'Pending Vendor Bills': await n(`SELECT count(*)::int n FROM vendor_bills WHERE payment_status<>'Paid'`),
    };
  }
  if (['admin', 'operations'].includes(role)) {
    out.operations = {
      'Active Orders': await n(`SELECT count(*)::int n FROM orders WHERE stage<>'Completed'`),
      'Drawings Awaiting Approval': await n(`SELECT count(*)::int n FROM orders WHERE drawing_status='Submitted for Approval'`),
      'In Production': await n(`SELECT count(*)::int n FROM orders WHERE production_status='In Progress'`),
      'Warehouse Stock Pending': await n(`SELECT count(*)::int n FROM orders WHERE production_status='Completed' AND dispatch_status='Not Ready'`),
      'Material Ready': await n(`SELECT count(*)::int n FROM orders WHERE dispatch_status='Ready to Dispatch'`),
      'On Payment Hold': await n(`SELECT count(*)::int n FROM orders WHERE dispatch_status LIKE 'Material Hold%'`),
    };
    out.factory_wise = await many(`SELECT COALESCE(factory_name,'Unassigned') AS factory, count(*)::int AS orders,
      count(*) FILTER (WHERE production_status='In Progress')::int AS in_progress,
      count(*) FILTER (WHERE production_status='Completed')::int AS completed
      FROM orders WHERE drawing_status='Approved' GROUP BY 1 ORDER BY 1`);
  }
  if (['admin', 'installation', 'operations'].includes(role)) {
    out.installation = {
      'Total Sites': await n('SELECT count(*)::int n FROM installations'),
      Pending: await n(`SELECT count(*)::int n FROM installations WHERE status='Pending'`),
      'In Process': await n(`SELECT count(*)::int n FROM installations WHERE status='In Process'`),
      Completed: await n(`SELECT count(*)::int n FROM installations WHERE status='Complete'`),
      'On Hold': await n(`SELECT count(*)::int n FROM installations WHERE status='On Hold'`),
      'Missing Documents': await n(`SELECT count(*)::int n FROM installations i WHERE status='Complete' AND (
        NOT EXISTS (SELECT 1 FROM documents d WHERE d.entity_type='installation' AND d.entity_id=i.id AND d.doc_type='PO') OR
        NOT EXISTS (SELECT 1 FROM documents d WHERE d.entity_type='installation' AND d.entity_id=i.id AND d.doc_type='Job Sheet') OR
        NOT EXISTS (SELECT 1 FROM documents d WHERE d.entity_type='installation' AND d.entity_id=i.id AND d.doc_type='Installation Service Report'))`),
    };
    out.brand_wise = await many(`SELECT brand, count(*)::int AS total,
      count(*) FILTER (WHERE status='Pending')::int AS pending, count(*) FILTER (WHERE status='In Process')::int AS in_process,
      count(*) FILTER (WHERE status='Complete')::int AS complete, count(*) FILTER (WHERE status='On Hold')::int AS on_hold
      FROM installations GROUP BY brand ORDER BY brand`);
    out.vendor_wise = await many(`SELECT COALESCE(v.name,'Unassigned') AS vendor, count(*)::int AS sites,
      count(*) FILTER (WHERE i.status='Complete')::int AS complete
      FROM installations i LEFT JOIN vendors v ON v.id=i.vendor_id GROUP BY 1 ORDER BY 1`);
  }
  if (['admin', 'accounts'].includes(role)) {
    out.accounts = {
      'Supply Invoices': await n(`SELECT count(*)::int n FROM invoices WHERE kind='supply'`),
      'Service Invoices': await n(`SELECT count(*)::int n FROM invoices WHERE kind='service'`),
      'Paid Invoices': await n(`SELECT count(*)::int n FROM invoices WHERE payment_status='Paid'`),
      'Unpaid Invoices': await n(`SELECT count(*)::int n FROM invoices WHERE payment_status<>'Paid'`),
      'Installations Awaiting Service Invoice': await n(`SELECT count(*)::int n FROM installations i WHERE i.status='Complete'
        AND NOT EXISTS (SELECT 1 FROM invoices v WHERE v.kind='service' AND v.installation_id=i.id)`),
      'Pending Vendor Payments': await n(`SELECT count(*)::int n FROM vendor_bills WHERE payment_status<>'Paid'`),
    };
  }
  res.json(out);
}));
