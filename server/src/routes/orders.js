import { Router } from 'express';
import { q, one, many, updateSql } from '../db.js';
import { allow, wrap } from '../auth.js';
import { notify } from '../notify.js';

export const router = Router();

const OSELECT = `SELECT o.*, c.name AS customer_name, c.brand AS customer_brand, qt.number AS quotation_number,
  qt.title AS quotation_title, sm.name AS sales_manager_name
  FROM orders o LEFT JOIN customers c ON c.id=o.customer_id
  LEFT JOIN quotations qt ON qt.id=o.quotation_id LEFT JOIN users sm ON sm.id=o.sales_manager_id`;

export async function orderTerms(orderId, total) {
  const terms = await many('SELECT * FROM order_payment_terms WHERE order_id=$1 ORDER BY sort,id', [orderId]);
  const paid = await many(`SELECT term_id, COALESCE(sum(amount),0)::float AS paid FROM payments
                           WHERE order_id=$1 AND term_id IS NOT NULL GROUP BY term_id`, [orderId]);
  const pm = Object.fromEntries(paid.map((p) => [p.term_id, p.paid]));
  return terms.map((t) => {
    const amount = Math.round((Number(total) * Number(t.percent))) / 100;
    const received = pm[t.id] || 0;
    return { ...t, percent: Number(t.percent), amount, received, pending: Math.max(amount - received, 0) };
  });
}

router.get('/orders', wrap(async (req, res) => {
  const { stage, search } = req.query;
  const conds = [], vals = [];
  if (stage) { vals.push(stage); conds.push(`o.stage=$${vals.length}`); }
  if (search) { vals.push(`%${search}%`); conds.push(`(o.order_no ILIKE $${vals.length} OR o.site_name ILIKE $${vals.length} OR c.name ILIKE $${vals.length} OR o.production_code ILIKE $${vals.length})`); }
  res.json(await many(`${OSELECT} ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY o.id DESC`, vals));
}));

router.get('/orders/:id', wrap(async (req, res) => {
  const o = await one(`${OSELECT} WHERE o.id=$1`, [req.params.id]);
  if (!o) return res.status(404).json({ error: 'Not found' });
  const finance = ['admin', 'accounts', 'sales', 'operations'].includes(req.user.role);
  const [terms, payments, invoices, installation] = await Promise.all([
    finance ? orderTerms(o.id, o.total_amount) : [],
    finance ? many('SELECT p.*, t.label AS term_label FROM payments p LEFT JOIN order_payment_terms t ON t.id=p.term_id WHERE p.order_id=$1 ORDER BY p.payment_date DESC,p.id DESC', [o.id]) : [],
    finance ? many('SELECT * FROM invoices WHERE order_id=$1 ORDER BY id DESC', [o.id]) : [],
    one('SELECT id,status FROM installations WHERE order_id=$1 ORDER BY id LIMIT 1', [o.id]),
  ]);
  res.json({ ...o, terms, payments, invoices, installation });
}));

const bump = (id) => q('UPDATE orders SET updated_at=now() WHERE id=$1', [id]);

// ----- Site details (Sales Manager) -----
const SITE = ['site_name', 'site_address', 'site_layout', 'site_dimensions', 'site_visit_required', 'technical_details'];
router.put('/orders/:id/site', allow('sales'), wrap(async (req, res) => {
  const cur = await one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  const extra = { updated_at: new Date() };
  if (cur.drawing_status === 'Pending Details' && req.body.site_name && req.body.site_address)
    extra.drawing_status = req.body.site_visit_required ? 'Site Visit Required' : 'Drawing In Progress';
  const u = updateSql('orders', SITE, req.body, cur.id, extra);
  res.json(await one(u.sql, u.vals));
}));

// ----- Drawing -----
const DRAWING_STATES = ['Pending Details', 'Site Visit Required', 'Site Visit Completed', 'Drawing In Progress',
  'Submitted for Approval', 'Revision Required', 'Approved'];
router.put('/orders/:id/drawing', allow('sales', 'operations'), wrap(async (req, res) => {
  const { status, remarks } = req.body;
  if (!DRAWING_STATES.includes(status)) return res.status(400).json({ error: 'Invalid drawing status' });
  const cur = await one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  const sets = ['drawing_status=$1', 'drawing_remarks=$2', 'updated_at=now()'];
  if (status === 'Submitted for Approval') sets.push('drawing_submitted_at=now()');
  if (status === 'Approved') sets.push('drawing_approved_at=now()', `stage='Production'`);
  const o = await one(`UPDATE orders SET ${sets.join(',')} WHERE id=$3 RETURNING *`, [status, remarks || null, cur.id]);
  const link = `/orders/${o.id}`;
  if (status === 'Submitted for Approval')
    await notify({ event: 'drawing_submitted', userIds: [o.sales_manager_id].filter(Boolean), roles: o.sales_manager_id ? [] : ['sales'],
      title: `Drawing submitted: ${o.order_no}`, body: `Drawing for ${o.site_name || o.order_no} is ready for customer approval.`, link, excludeUserId: req.user.id });
  if (status === 'Approved')
    await notify({ event: 'drawing_approved', roles: ['operations'], title: `Drawing approved: ${o.order_no}`,
      body: `Drawing for ${o.site_name || o.order_no} is approved. Please assign production.`, link, excludeUserId: req.user.id });
  res.json(o);
}));

// ----- Production (Operations) -----
const PROD = ['factory_name', 'production_code', 'production_start', 'expected_completion', 'actual_completion',
  'estimated_days', 'production_status', 'production_remarks'];
router.put('/orders/:id/production', allow('operations'), wrap(async (req, res) => {
  const cur = await one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (cur.drawing_status !== 'Approved') return res.status(400).json({ error: 'Drawing must be approved before production' });
  const body = { ...req.body };
  const extra = { updated_at: new Date() };
  if (body.production_status === 'Completed') {
    body.actual_completion = body.actual_completion || new Date().toISOString().slice(0, 10);
    if (cur.stage === 'Production') extra.stage = 'Warehouse';
  }
  const u = updateSql('orders', PROD, body, cur.id, extra);
  const o = await one(u.sql, u.vals);
  if (body.production_status === 'Completed' && cur.production_status !== 'Completed')
    await notify({ event: 'production_completed', roles: ['operations'], title: `Production completed: ${o.order_no}`,
      body: `Production ${o.production_code || ''} at ${o.factory_name || 'factory'} is complete. Verify warehouse stock.`,
      link: `/orders/${o.id}`, excludeUserId: req.user.id });
  res.json(o);
}));

// ----- Warehouse & dispatch (Operations) -----
const WH = ['warehouse_name', 'stock_available', 'additional_stock_required', 'stock_arrival_date', 'material_ready_date',
  'expected_dispatch_date', 'vehicle_details', 'delivery_status', 'delivery_date', 'dispatch_remarks'];
router.put('/orders/:id/warehouse', allow('operations'), wrap(async (req, res) => {
  const cur = await one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  const u = updateSql('orders', WH, req.body, cur.id, { updated_at: new Date() });
  res.json(await one(u.sql, u.vals));
}));

// Required before-dispatch amount = advance + before_dispatch milestones
async function dispatchPaymentGap(order) {
  const terms = await orderTerms(order.id, order.total_amount);
  const required = terms.filter((t) => ['advance', 'before_dispatch'].includes(t.due_stage));
  return required.reduce((s, t) => s + t.pending, 0);
}

router.post('/orders/:id/dispatch-action', allow('operations'), wrap(async (req, res) => {
  const { action, vehicle_details, remarks, force } = req.body;
  const cur = await one('SELECT * FROM orders WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  const link = `/orders/${cur.id}`;
  let o;
  if (action === 'mark_ready') {
    if (cur.production_status !== 'Completed') return res.status(400).json({ error: 'Production must be completed first' });
    const gap = await dispatchPaymentGap(cur);
    const status = gap > 0 ? 'Material Hold (Awaiting Payment)' : 'Ready to Dispatch';
    o = await one(`UPDATE orders SET dispatch_status=$1, stage=$2, material_ready_date=COALESCE(material_ready_date,CURRENT_DATE),
                   dispatch_remarks=COALESCE($3,dispatch_remarks), updated_at=now() WHERE id=$4 RETURNING *`,
      [status, gap > 0 ? 'Material Hold' : 'Ready to Dispatch', remarks || null, cur.id]);
    await notify({ event: 'material_ready', userIds: [o.sales_manager_id].filter(Boolean), roles: o.sales_manager_id ? [] : ['sales'],
      title: `Material ready: ${o.order_no}`,
      body: gap > 0 ? `Material is ready but on hold until pending payment of ${gap.toLocaleString('en-IN')} is received.`
                    : 'Material is ready and can be dispatched.', link, excludeUserId: req.user.id });
  } else if (action === 'release_hold') {
    const gap = await dispatchPaymentGap(cur);
    if (gap > 0 && !(force && req.user.role === 'admin'))
      return res.status(400).json({ error: `Pending payment before dispatch: ${gap.toLocaleString('en-IN')}. Record payment first.` });
    o = await one(`UPDATE orders SET dispatch_status='Ready to Dispatch', stage='Ready to Dispatch', updated_at=now() WHERE id=$1 RETURNING *`, [cur.id]);
  } else if (action === 'dispatch') {
    if (!['Ready to Dispatch', 'Material Hold (Awaiting Payment)'].includes(cur.dispatch_status))
      return res.status(400).json({ error: 'Mark the material ready first' });
    const gap = await dispatchPaymentGap(cur);
    if (gap > 0 && !(force && req.user.role === 'admin'))
      return res.status(400).json({ error: `Cannot dispatch: pending payment before dispatch is ${gap.toLocaleString('en-IN')}.` });
    o = await one(`UPDATE orders SET dispatch_status='Dispatched', stage='Dispatched', actual_dispatch_date=CURRENT_DATE,
                   vehicle_details=COALESCE($1,vehicle_details), dispatch_remarks=COALESCE($2,dispatch_remarks),
                   delivery_status='In Transit', updated_at=now() WHERE id=$3 RETURNING *`,
      [vehicle_details || null, remarks || null, cur.id]);
    // dispatch starts the installation workflow
    const exists = await one('SELECT id FROM installations WHERE order_id=$1', [o.id]);
    if (!exists) {
      const c = await one('SELECT brand,name FROM customers WHERE id=$1', [o.customer_id]);
      const ni = await one(`INSERT INTO installations(order_id,brand,site_name,site_location,drawing_approval_status,dispatch_date)
               VALUES ($1,$2,$3,$4,'Approved',CURRENT_DATE) RETURNING id`,
        [o.id, c?.brand || c?.name || 'Other', o.site_name || o.order_no, o.site_address]);
      await q('INSERT INTO installation_history(installation_id,status,remarks,user_id) VALUES ($1,$2,$3,$4)',
        [ni.id, 'Pending', 'Created automatically on dispatch', req.user.id]);
    } else await q('UPDATE installations SET dispatch_date=CURRENT_DATE WHERE order_id=$1', [o.id]);
  } else if (action === 'delivered') {
    o = await one(`UPDATE orders SET delivery_status='Delivered', delivery_date=CURRENT_DATE, dispatch_status='Delivered',
                   stage='Installation', updated_at=now() WHERE id=$1 RETURNING *`, [cur.id]);
    await q(`UPDATE installations SET delivery_date=CURRENT_DATE, panel_delivery_status='Delivered' WHERE order_id=$1`, [o.id]);
  } else return res.status(400).json({ error: 'Unknown action' });
  res.json(o);
}));
