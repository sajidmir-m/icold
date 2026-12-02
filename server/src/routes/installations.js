import { Router } from 'express';
import multer from 'multer';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { q, one, many, insertSql, updateSql } from '../db.js';
import { allow, wrap, verifyDoc, auth } from '../auth.js';
import { notify, UPLOAD_DIR } from '../notify.js';

export const router = Router();       // authenticated
export const publicRouter = Router(); // document download via token

fs.mkdirSync(UPLOAD_DIR, { recursive: true });
const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).slice(0, 10)),
  }),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const ENTITIES = ['installation', 'vendor_bill', 'invoice', 'order', 'quotation'];
const DOC_TYPES = ['PO', 'Job Sheet', 'Installation Service Report', 'Extra Piping PI', 'Other', 'Bill', 'Invoice', 'Drawing', 'Site Layout'];

async function saveDocs(files, entity_type, entity_id, typeFor, userId) {
  const out = [];
  for (const f of files) {
    out.push(await one(
      `INSERT INTO documents(entity_type,entity_id,doc_type,original_name,stored_name,mime,size,uploaded_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,
      [entity_type, entity_id, typeFor(f), f.originalname, f.filename, f.mimetype, f.size, userId]));
  }
  return out;
}

// ---------- documents ----------
router.get('/documents', wrap(async (req, res) => {
  const { entity_type, entity_id } = req.query;
  res.json(await many(`SELECT d.id,d.entity_type,d.entity_id,d.doc_type,d.original_name,d.size,d.created_at,u.name AS uploaded_by_name
    FROM documents d LEFT JOIN users u ON u.id=d.uploaded_by WHERE entity_type=$1 AND entity_id=$2 ORDER BY d.id DESC`,
    [entity_type, entity_id]));
}));
router.post('/documents', upload.array('files', 10), wrap(async (req, res) => {
  const { entity_type, entity_id, doc_type } = req.body;
  if (!ENTITIES.includes(entity_type) || !entity_id) return res.status(400).json({ error: 'entity_type and entity_id required' });
  if (!DOC_TYPES.includes(doc_type || 'Other')) return res.status(400).json({ error: 'Invalid document type' });
  if (!req.files?.length) return res.status(400).json({ error: 'No file received' });
  res.json(await saveDocs(req.files, entity_type, Number(entity_id), () => doc_type || 'Other', req.user.id));
}));
router.delete('/documents/:id', allow('installation', 'accounts', 'operations'), wrap(async (req, res) => {
  const d = await one('DELETE FROM documents WHERE id=$1 RETURNING *', [req.params.id]);
  if (d) fs.rmSync(path.join(UPLOAD_DIR, d.stored_name), { force: true });
  res.json({ ok: true });
}));

const sendDoc = async (id, res) => {
  const d = await one('SELECT * FROM documents WHERE id=$1', [id]);
  if (!d) return res.status(404).json({ error: 'Not found' });
  res.download(path.join(UPLOAD_DIR, d.stored_name), d.original_name);
};
// Authenticated (Bearer or ?token=<user jwt>) OR a document-scoped token from email links
publicRouter.get('/documents/:id/download', wrap(async (req, res) => {
  if (verifyDoc(req.query.token) === Number(req.params.id)) return sendDoc(req.params.id, res);
  auth(req, res, () => sendDoc(req.params.id, res));
}));

// ---------- installations ----------
const INST = ['order_id', 'brand', 'site_name', 'site_location', 'pm_name', 'pm_contact', 'incharge_name', 'incharge_contact',
  'store_opening_date', 'survey_details', 'survey_method', 'po_received_date', 'drawing_approval_status', 'dispatch_date',
  'delivery_date', 'panel_delivery_status', 'outdoor_location', 'power_availability', 'assigned_team', 'installation_date',
  'expected_completion', 'vendor_id', 'work_scope', 'material_scope', 'remarks'];
const ISELECT = `SELECT i.*, v.name AS vendor_name, o.order_no,
  (SELECT count(*)::int FROM documents d WHERE d.entity_type='installation' AND d.entity_id=i.id AND d.doc_type='PO') AS has_po,
  (SELECT count(*)::int FROM documents d WHERE d.entity_type='installation' AND d.entity_id=i.id AND d.doc_type='Job Sheet') AS has_job_sheet,
  (SELECT count(*)::int FROM documents d WHERE d.entity_type='installation' AND d.entity_id=i.id AND d.doc_type='Installation Service Report') AS has_service_report
  FROM installations i LEFT JOIN vendors v ON v.id=i.vendor_id LEFT JOIN orders o ON o.id=i.order_id`;

router.get('/installations', wrap(async (req, res) => {
  const { brand, status, vendor_id, location, search, missing_docs } = req.query;
  const conds = [], vals = [];
  const add = (sql, v) => { vals.push(v); conds.push(sql.replace('?', '$' + vals.length)); };
  if (brand) add('i.brand = ?', brand);
  if (status) add('i.status = ?', status);
  if (vendor_id) add('i.vendor_id = ?', vendor_id);
  if (location) add('i.site_location ILIKE ?', `%${location}%`);
  if (search) add('(i.site_name ILIKE ? OR i.brand ILIKE ? OR i.site_location ILIKE ?)'.replaceAll('?', '$' + (vals.length + 1)), `%${search}%`);
  if (missing_docs === 'true') conds.push(`i.status='Complete'`);
  let rows = await many(`${ISELECT} ${conds.length ? 'WHERE ' + conds.join(' AND ') : ''} ORDER BY i.id DESC`, vals);
  if (missing_docs === 'true') rows = rows.filter((r) => !r.has_po || !r.has_job_sheet || !r.has_service_report);
  const summary = await one(`SELECT count(*)::int AS total,
    count(*) FILTER (WHERE status='Pending')::int AS pending,
    count(*) FILTER (WHERE status='In Process')::int AS in_process,
    count(*) FILTER (WHERE status='Complete')::int AS complete,
    count(*) FILTER (WHERE status='On Hold')::int AS on_hold FROM installations`);
  const brands = (await many('SELECT DISTINCT brand FROM installations ORDER BY brand')).map((r) => r.brand);
  res.json({ rows, summary, brands });
}));

router.get('/installations/:id', wrap(async (req, res) => {
  const i = await one(`${ISELECT} WHERE i.id=$1`, [req.params.id]);
  if (!i) return res.status(404).json({ error: 'Not found' });
  const history = await many(`SELECT h.*, u.name AS user_name FROM installation_history h LEFT JOIN users u ON u.id=h.user_id
    WHERE installation_id=$1 ORDER BY h.id DESC`, [i.id]);
  res.json({ ...i, history });
}));

router.post('/installations', allow('installation', 'operations'), wrap(async (req, res) => {
  if (!req.body.brand || !req.body.site_name) return res.status(400).json({ error: 'Brand and site name are required' });
  const { sql, vals } = insertSql('installations', INST, req.body);
  const i = await one(sql, vals);
  await q('INSERT INTO installation_history(installation_id,status,remarks,user_id) VALUES ($1,$2,$3,$4)', [i.id, 'Pending', 'Record created', req.user.id]);
  if (i.vendor_id) await announceAssignment(i, req.user.id);
  res.json(i);
}));

async function announceAssignment(i, userId) {
  const v = await one('SELECT name FROM vendors WHERE id=$1', [i.vendor_id]);
  await notify({ event: 'installation_assigned', roles: ['installation'], title: `Installation assigned: ${i.site_name}`,
    body: `${i.brand} - ${i.site_name} (${i.site_location || ''}) assigned to ${v?.name || 'vendor'}${i.installation_date ? ' on ' + String(i.installation_date).slice(0, 10) : ''}.`,
    link: `/installations/${i.id}`, excludeUserId: userId });
}

router.put('/installations/:id', allow('installation', 'operations'), wrap(async (req, res) => {
  const cur = await one('SELECT * FROM installations WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (cur.status === 'Complete' && cur.submitted_at && req.user.role !== 'admin')
    return res.status(400).json({ error: 'Completed installation records are locked' });
  const u = updateSql('installations', INST, req.body, cur.id, { updated_at: new Date() });
  const i = await one(u.sql, u.vals);
  if (i.vendor_id && String(i.vendor_id) !== String(cur.vendor_id)) await announceAssignment(i, req.user.id);
  res.json(i);
}));

router.post('/installations/:id/status', allow('installation'), wrap(async (req, res) => {
  const { status, remarks } = req.body;
  if (!['Pending', 'In Process', 'On Hold'].includes(status))
    return res.status(400).json({ error: 'Use the completion form to mark a site Complete' });
  if (status === 'On Hold' && !remarks?.trim()) return res.status(400).json({ error: 'A hold reason is required' });
  const cur = await one('SELECT * FROM installations WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (cur.status === 'Complete') return res.status(400).json({ error: 'Installation is already complete' });
  const i = await one(`UPDATE installations SET status=$1, hold_reason=$2, updated_at=now() WHERE id=$3 RETURNING *`,
    [status, status === 'On Hold' ? remarks : null, cur.id]);
  await q('INSERT INTO installation_history(installation_id,status,remarks,user_id) VALUES ($1,$2,$3,$4)', [i.id, status, remarks || null, req.user.id]);
  if (status === 'On Hold')
    await notify({ event: 'installation_on_hold', roles: ['admin', 'operations', 'sales'], title: `Installation on hold: ${i.site_name}`,
      body: `${i.brand} - ${i.site_name}: ${remarks}`, link: `/installations/${i.id}`, excludeUserId: req.user.id });
  res.json(i);
}));

// Completion: multipart with po, job_sheet, service_report, extra_piping_pi, other
const completionUpload = upload.fields([
  { name: 'po', maxCount: 3 }, { name: 'job_sheet', maxCount: 3 }, { name: 'service_report', maxCount: 3 },
  { name: 'extra_piping_pi', maxCount: 3 }, { name: 'other', maxCount: 5 }]);
const FIELD_TYPE = { po: 'PO', job_sheet: 'Job Sheet', service_report: 'Installation Service Report',
  extra_piping_pi: 'Extra Piping PI', other: 'Other' };

router.post('/installations/:id/complete', allow('installation'), completionUpload, wrap(async (req, res) => {
  const cur = await one('SELECT * FROM installations WHERE id=$1', [req.params.id]);
  if (!cur) return res.status(404).json({ error: 'Not found' });
  if (cur.status === 'Complete' && cur.submitted_at) return res.status(400).json({ error: 'Already submitted' });
  const saved = [];
  for (const [field, files] of Object.entries(req.files || {}))
    saved.push(...await saveDocs(files, 'installation', cur.id, () => FIELD_TYPE[field], req.user.id));
  const all = await many(`SELECT * FROM documents WHERE entity_type='installation' AND entity_id=$1`, [cur.id]);
  const missing = ['PO', 'Job Sheet', 'Installation Service Report'].filter((t) => !all.some((d) => d.doc_type === t));
  if (missing.length) return res.status(400).json({ error: `Missing required documents: ${missing.join(', ')}`, uploaded: saved.length });
  const { completion_remarks, extra_piping_details } = req.body;
  const i = await one(`UPDATE installations SET status='Complete', hold_reason=NULL, completion_remarks=$1, extra_piping_details=$2,
    completed_at=now(), submitted_at=now(), updated_at=now() WHERE id=$3 RETURNING *`,
    [completion_remarks || null, extra_piping_details || null, cur.id]);
  await q('INSERT INTO installation_history(installation_id,status,remarks,user_id) VALUES ($1,$2,$3,$4)',
    [i.id, 'Complete', completion_remarks || 'Completed and documents submitted', req.user.id]);
  if (i.order_id) await q(`UPDATE orders SET stage='Completed', updated_at=now() WHERE id=$1`, [i.order_id]);

  const v = i.vendor_id ? await one('SELECT name FROM vendors WHERE id=$1', [i.vendor_id]) : null;
  const hasPi = all.some((d) => d.doc_type === 'Extra Piping PI');
  const body = [
    `Installation completed - service invoice can be raised.`, '',
    `Brand: ${i.brand}`, `Site: ${i.site_name}`, `Location: ${i.site_location || '-'}`,
    `Vendor: ${v?.name || '-'}`, `Installation date: ${i.installation_date ? String(i.installation_date).slice(0, 10) : '-'}`,
    `Completed on: ${new Date().toISOString().slice(0, 10)}`,
    `Extra piping PI attached: ${hasPi ? 'Yes' : 'No'}`,
    i.extra_piping_details ? `Extra piping details: ${i.extra_piping_details}` : '',
    `Remarks: ${completion_remarks || '-'}`,
  ].filter((l) => l !== undefined).join('\n');
  // One email covers both "installation completed" and "service documents submitted"
  await notify({ event: 'installation_completed', roles: ['accounts'], title: `Installation complete: ${i.brand} - ${i.site_name}`,
    body, link: `/installations/${i.id}`, docs: all, excludeUserId: req.user.id });
  res.json(i);
}));
