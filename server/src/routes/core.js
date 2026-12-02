import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { q, one, many, insertSql, updateSql } from '../db.js';
import { signUser, auth, allow, wrap } from '../auth.js';
import { notify } from '../notify.js';

export const router = Router();

// ---------- auth ----------
router.post('/auth/login', wrap(async (req, res) => {
  const { email, password } = req.body;
  const u = await one('SELECT * FROM users WHERE lower(email)=lower($1) AND active', [email || '']);
  if (!u || !(await bcrypt.compare(password || '', u.password_hash)))
    return res.status(401).json({ error: 'Invalid email or password' });
  res.json({ token: signUser(u), user: { id: u.id, name: u.name, email: u.email, role: u.role } });
}));

router.use(auth);

router.get('/auth/me', wrap(async (req, res) => {
  res.json(await one('SELECT id,name,email,role FROM users WHERE id=$1', [req.user.id]));
}));

// ---------- users (admin) ----------
router.get('/users', wrap(async (req, res) => {
  // everyone may list names/roles (for pickers); only admin sees inactive
  res.json(await many('SELECT id,name,email,role,active FROM users ORDER BY name'));
}));
router.post('/users', allow(), wrap(async (req, res) => {
  const { name, email, password, role } = req.body;
  if (!name || !email || !password || !role) return res.status(400).json({ error: 'name, email, password, role required' });
  const hash = await bcrypt.hash(password, 10);
  try {
    res.json(await one('INSERT INTO users(name,email,password_hash,role) VALUES ($1,$2,$3,$4) RETURNING id,name,email,role,active',
      [name, email, hash, role]));
  } catch (e) { res.status(400).json({ error: e.code === '23505' ? 'Email already exists' : e.message }); }
}));
router.put('/users/:id', allow(), wrap(async (req, res) => {
  const { name, role, active, password } = req.body;
  if (password) await q('UPDATE users SET password_hash=$1 WHERE id=$2', [await bcrypt.hash(password, 10), req.params.id]);
  res.json(await one(`UPDATE users SET name=COALESCE($1,name), role=COALESCE($2,role), active=COALESCE($3,active)
                      WHERE id=$4 RETURNING id,name,email,role,active`, [name ?? null, role ?? null, active ?? null, req.params.id]));
}));

// ---------- settings ----------
router.get('/settings', allow(), wrap(async (req, res) => {
  const rows = await many('SELECT * FROM settings');
  res.json(Object.fromEntries(rows.map((r) => [r.key, r.value])));
}));
router.put('/settings', allow(), wrap(async (req, res) => {
  for (const [k, v] of Object.entries(req.body))
    await q('INSERT INTO settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=$2', [k, v]);
  res.json({ ok: true });
}));

// ---------- customers ----------
const CUST = ['name', 'brand', 'customer_type', 'contact_person', 'phone', 'email', 'address', 'active'];
function checkTerms(terms) {
  if (!Array.isArray(terms)) return 'payment_terms must be a list';
  if (!terms.length) return null;
  const sum = terms.reduce((s, t) => s + Number(t.percent || 0), 0);
  if (Math.abs(sum - 100) > 0.001) return `Payment term percentages must total 100 (currently ${sum})`;
  return null;
}
router.get('/customers', wrap(async (req, res) => res.json(await many('SELECT * FROM customers ORDER BY name'))));
router.post('/customers', allow('sales', 'operations'), wrap(async (req, res) => {
  const terms = req.body.payment_terms || [];
  const err = checkTerms(terms);
  if (err) return res.status(400).json({ error: err });
  const { sql, vals } = insertSql('customers', CUST, req.body, { payment_terms: JSON.stringify(terms) });
  res.json(await one(sql, vals));
}));
router.put('/customers/:id', allow('sales', 'operations'), wrap(async (req, res) => {
  const extra = {};
  if (req.body.payment_terms) {
    const err = checkTerms(req.body.payment_terms);
    if (err) return res.status(400).json({ error: err });
    extra.payment_terms = JSON.stringify(req.body.payment_terms);
  }
  const u = updateSql('customers', CUST, req.body, req.params.id, extra);
  res.json(await one(u.sql, u.vals));
}));

// ---------- vendors ----------
const VEND = ['name', 'contact_person', 'phone', 'email', 'address', 'status'];
router.get('/vendors', wrap(async (req, res) => res.json(await many('SELECT * FROM vendors ORDER BY name'))));
router.get('/vendors/:id', wrap(async (req, res) => {
  const vendor = await one('SELECT * FROM vendors WHERE id=$1', [req.params.id]);
  if (!vendor) return res.status(404).json({ error: 'Not found' });
  const installations = await many(
    'SELECT id,brand,site_name,site_location,status,installation_date FROM installations WHERE vendor_id=$1 ORDER BY id DESC', [vendor.id]);
  const canSeeBills = ['admin', 'accounts', 'operations'].includes(req.user.role);
  const bills = canSeeBills ? await many('SELECT * FROM vendor_bills WHERE vendor_id=$1 ORDER BY id DESC', [vendor.id]) : [];
  res.json({ ...vendor, installations, bills });
}));
router.post('/vendors', allow('installation', 'accounts'), wrap(async (req, res) => {
  const { sql, vals } = insertSql('vendors', VEND, req.body);
  res.json(await one(sql, vals));
}));
router.put('/vendors/:id', allow('installation', 'accounts'), wrap(async (req, res) => {
  const u = updateSql('vendors', VEND, req.body, req.params.id);
  res.json(await one(u.sql, u.vals));
}));

// ---------- quotations ----------
const QUOT = ['customer_id', 'title', 'description', 'amount', 'sales_manager_id'];
const nextNumber = async (prefix, table, col) => {
  const r = await one(`SELECT count(*)::int+1 AS n FROM ${table}`);
  return `${prefix}-${new Date().getFullYear()}-${String(r.n).padStart(4, '0')}`;
};
const QSELECT = `SELECT q.*, c.name AS customer_name, c.brand AS customer_brand,
  cu.name AS creator_name, sm.name AS sales_manager_name
  FROM quotations q LEFT JOIN customers c ON c.id=q.customer_id
  LEFT JOIN users cu ON cu.id=q.creator_id LEFT JOIN users sm ON sm.id=q.sales_manager_id`;

async function logQ(qt, userId, remarks) {
  await q(`INSERT INTO quotation_history(quotation_id,revision_no,status,amount,title,description,remarks,user_id)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [qt.id, qt.revision_no, qt.status, qt.amount, qt.title, qt.description, remarks || null, userId]);
}

router.get('/quotations', wrap(async (req, res) => {
  const { status, search } = req.query;
  const conds = [], vals = [];
  if (status) { vals.push(status); conds.push(`q.status=$${vals.length}`); }
  if (search) { vals.push(`%${search}%`); conds.push(`(q.number ILIKE $${vals.length} OR q.title ILIKE $${vals.length} OR c.name ILIKE $${vals.length})`); }
  res.json(await many(`${QSELECT} ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY q.id DESC`, vals));
}));
router.get('/quotations/:id', wrap(async (req, res) => {
  const qt = await one(`${QSELECT} WHERE q.id=$1`, [req.params.id]);
  if (!qt) return res.status(404).json({ error: 'Not found' });
  const history = await many(`SELECT h.*, u.name AS user_name FROM quotation_history h
    LEFT JOIN users u ON u.id=h.user_id WHERE quotation_id=$1 ORDER BY h.id DESC`, [qt.id]);
  const order = await one('SELECT id,order_no FROM orders WHERE quotation_id=$1', [qt.id]);
  res.json({ ...qt, history, order });
}));
router.post('/quotations', allow('operations'), wrap(async (req, res) => {
  const number = await nextNumber('QT', 'quotations');
  const { sql, vals } = insertSql('quotations', QUOT, req.body, { number, creator_id: req.user.id });
  const qt = await one(sql, vals);
  await logQ(qt, req.user.id, 'Created');
  res.json(qt);
}));
router.put('/quotations/:id', allow('operations'), wrap(async (req, res) => {
  const cur = await one('SELECT * FROM quotations WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (!['Draft', 'Revision Required', 'Revised'].includes(cur.status))
    return res.status(400).json({ error: `Quotation cannot be edited while "${cur.status}"` });
  const extra = { updated_at: new Date() };
  if (cur.status === 'Revision Required') { extra.status = 'Revised'; extra.revision_no = cur.revision_no + 1; }
  const u = updateSql('quotations', QUOT, req.body, cur.id, extra);
  const qt = await one(u.sql, u.vals);
  if (cur.status === 'Revision Required') await logQ(qt, req.user.id, 'Revised quotation saved');
  res.json(qt);
}));

// action -> { from, to, roles, notes required, notify }
const QFLOW = {
  submit_approval: { from: ['Draft', 'Revised'], to: 'Pending Approval', roles: ['operations'] },
  approve: { from: ['Pending Approval'], to: 'Approved', roles: [] },
  reject: { from: ['Pending Approval', 'Submitted to Customer'], to: 'Rejected', roles: ['sales'], notes: true },
  submit_customer: { from: ['Approved'], to: 'Submitted to Customer', roles: ['operations'] },
  request_revision: { from: ['Submitted to Customer'], to: 'Revision Required', roles: ['sales'], notes: true },
  finalize: { from: ['Submitted to Customer'], to: 'Finalized', roles: ['sales'] },
};
router.post('/quotations/:id/:action', wrap(async (req, res, next) => {
  const { id, action } = req.params;
  const { notes } = req.body;
  const qt = await one('SELECT * FROM quotations WHERE id=$1', [id]);
  if (!qt) return res.status(404).json({ error: 'Not found' });
  const link = `/quotations/${id}`;

  if (action === 'award') {
    if (!['sales', 'admin'].includes(req.user.role)) return res.status(403).json({ error: 'Only Sales Manager can confirm the order award' });
    if (qt.status !== 'Finalized') return res.status(400).json({ error: 'Quotation must be Finalized first' });
    const customer = await one('SELECT * FROM customers WHERE id=$1', [qt.customer_id]);
    const order_no = await nextNumber('ORD', 'orders');
    const order = await one(
      `INSERT INTO orders(order_no,quotation_id,customer_id,sales_manager_id,total_amount)
       VALUES ($1,$2,$3,$4,$5) RETURNING *`,
      [order_no, qt.id, qt.customer_id, qt.sales_manager_id || req.user.id, qt.amount]);
    const terms = customer?.payment_terms?.length ? customer.payment_terms
      : [{ label: 'Full Payment Before Dispatch', percent: 100, due_stage: 'before_dispatch' }];
    for (const [i, t] of terms.entries())
      await q('INSERT INTO order_payment_terms(order_id,label,percent,due_stage,sort) VALUES ($1,$2,$3,$4,$5)',
        [order.id, t.label, t.percent, t.due_stage || 'other', i]);
    await q(`UPDATE quotations SET status='Order Awarded', updated_at=now() WHERE id=$1`, [qt.id]);
    await logQ({ ...qt, status: 'Order Awarded' }, req.user.id, notes || 'Order awarded');
    await notify({ event: 'order_awarded', roles: ['operations'], title: `Order awarded: ${order_no}`,
      body: `Quotation ${qt.number} (${qt.title}) has been awarded as ${order_no} for ${customer?.name || ''}.`,
      link: `/orders/${order.id}`, excludeUserId: req.user.id });
    return res.json({ order });
  }

  const f = QFLOW[action];
  if (!f) return res.status(404).json({ error: 'Unknown action' });
  if (req.user.role !== 'admin' && !f.roles.includes(req.user.role))
    return res.status(403).json({ error: 'You do not have permission to do this' });
  if (action === 'approve' && req.user.role !== 'admin') return res.status(403).json({ error: 'Only Admin can approve' });
  if (!f.from.includes(qt.status)) return res.status(400).json({ error: `Not allowed from status "${qt.status}"` });
  if (f.notes && !notes) return res.status(400).json({ error: 'Remarks are required' });

  const upd = await one(`UPDATE quotations SET status=$1, updated_at=now() WHERE id=$2 RETURNING *`, [f.to, id]);
  await logQ(upd, req.user.id, notes);

  if (action === 'submit_approval')
    await notify({ event: 'quotation_pending_approval', roles: ['admin'], title: `Quotation ${qt.number} awaiting approval`,
      body: `${qt.title} (${Number(qt.amount).toLocaleString('en-IN')}) was submitted for approval.`, link, excludeUserId: req.user.id });
  if (action === 'submit_customer')
    await notify({ event: 'quotation_submitted_customer', userIds: [qt.sales_manager_id].filter(Boolean),
      roles: qt.sales_manager_id ? [] : ['sales'], title: `Quotation ${qt.number} submitted to customer`,
      body: `${qt.title} has been approved and submitted to the customer. Please collect feedback.`, link, excludeUserId: req.user.id });
  if (action === 'request_revision')
    await notify({ event: 'quotation_revision', userIds: [qt.creator_id].filter(Boolean),
      title: `Revision required: ${qt.number}`, body: `Sales Manager remarks: ${notes}`, link, excludeUserId: req.user.id });
  res.json(upd);
}));
