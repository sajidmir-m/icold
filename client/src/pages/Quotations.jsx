import React, { useState } from 'react';
import { useNavigate, useParams, Link } from 'react-router-dom';
import { api, qs } from '../api.js';
import { Badge, Card, Err, Field, Modal, Page, Table, date, money, useAction, useForm, useLoad } from '../components/ui.jsx';
import Docs from '../components/Docs.jsx';
import { useMe } from '../context.js';

const STATUSES = ['Draft', 'Pending Approval', 'Approved', 'Submitted to Customer', 'Revision Required', 'Revised', 'Finalized', 'Order Awarded', 'Rejected'];

export function Quotations() {
  const me = useMe();
  const nav = useNavigate();
  const [f, setF] = useState({ status: '', search: '' });
  const [rows, , error] = useLoad(() => api.get('/quotations' + qs(f)), [f.status, f.search]);
  const [creating, setCreating] = useState(false);
  return (
    <Page title="Quotations" actions={['admin', 'operations'].includes(me.role) && <button className="btn" onClick={() => setCreating(true)}>New quotation</button>}>
      <Err msg={error} />
      <div className="filters">
        <input placeholder="Search number, title, customer" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} />
        <select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <Card><Table rows={rows} onRow={(r) => nav('/quotations/' + r.id)} cols={[
        { h: 'Number', k: 'number' }, { h: 'Title', k: 'title' }, { h: 'Customer', k: 'customer_name' },
        { h: 'Amount', r: (r) => money(r.amount) }, { h: 'Rev', k: 'revision_no' }, { h: 'Status', r: (r) => <Badge>{r.status}</Badge> },
        { h: 'Created by', k: 'creator_name' }, { h: 'Updated', r: (r) => date(r.updated_at) }]} /></Card>
      {creating && <QuotationForm onClose={() => setCreating(false)} onSaved={(q) => nav('/quotations/' + q.id)} />}
    </Page>
  );
}

function QuotationForm({ initial, onClose, onSaved }) {
  const { form, set, p } = useForm(initial || { amount: '' });
  const [customers] = useLoad(() => api.get('/customers'));
  const [users] = useLoad(() => api.get('/users'));
  const { error, run, busy } = useAction();
  const save = (e) => { e.preventDefault(); run(async () => onSaved(initial ? await api.put('/quotations/' + initial.id, form) : await api.post('/quotations', form))); };
  return (
    <Modal title={initial ? 'Edit quotation' : 'New quotation'} onClose={onClose}>
      <form onSubmit={save}><Err msg={error} />
        <div className="grid">
          <Field {...p} name="title" label="Title" required />
          <Field {...p} name="customer_id" label="Customer" type="select" required options={(customers || []).map((c) => ({ value: c.id, label: c.name }))} />
          <Field {...p} name="amount" label="Amount (INR)" type="number" required />
          <Field {...p} name="sales_manager_id" label="Sales manager" type="select" options={(users || []).filter((u) => u.role === 'sales').map((u) => ({ value: u.id, label: u.name }))} />
          <div className="full"><Field {...p} name="description" label="Scope / specifications" type="textarea" /></div>
        </div>
        <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={busy}>Save</button><button type="button" className="btn ghost" onClick={onClose}>Cancel</button></div>
      </form>
    </Modal>
  );
}

// Which workflow buttons each role sees for a status
function actionsFor(role, q) {
  const A = [];
  const isAdmin = role === 'admin';
  const s = q.status;
  if ((isAdmin || role === 'operations') && (s === 'Draft' || s === 'Revised')) A.push(['submit_approval', 'Submit for approval']);
  if (isAdmin && s === 'Pending Approval') A.push(['approve', 'Approve'], ['reject', 'Reject', true]);
  if ((isAdmin || role === 'operations') && s === 'Approved') A.push(['submit_customer', 'Submit to customer']);
  if ((isAdmin || role === 'sales') && s === 'Submitted to Customer') A.push(['request_revision', 'Request revision', true], ['finalize', 'Finalize'], ['reject', 'Customer rejected', true]);
  if ((isAdmin || role === 'sales') && s === 'Finalized') A.push(['award', 'Confirm order award']);
  return A;
}

export function QuotationDetail() {
  const { id } = useParams();
  const me = useMe();
  const nav = useNavigate();
  const [q, reload, error] = useLoad(() => api.get('/quotations/' + id), [id]);
  const [asking, setAsking] = useState(null);
  const [notes, setNotes] = useState('');
  const [editing, setEditing] = useState(false);
  const act = useAction();
  if (!q) return <Page title="Quotation"><Err msg={error} /></Page>;
  const doAction = (key) => act.run(async () => {
    const r = await api.post(`/quotations/${id}/${key}`, { notes });
    setAsking(null); setNotes('');
    if (key === 'award') nav('/orders/' + r.order.id); else reload();
  });
  const canEdit = ['admin', 'operations'].includes(me.role) && ['Draft', 'Revision Required', 'Revised'].includes(q.status);
  return (
    <Page title={`${q.number} - ${q.title}`} actions={<>
      {canEdit && <button className="btn ghost" onClick={() => setEditing(true)}>Edit</button>}
      {actionsFor(me.role, q).map(([key, label, needsNotes]) => (
        <button key={key} className={`btn ${key === 'reject' ? 'danger' : ''}`} disabled={act.busy}
          onClick={() => (needsNotes ? setAsking({ key, label }) : doAction(key))}>{label}</button>))}
    </>}>
      <Err msg={error || act.error} />
      <Card title="Details">
        <dl className="kv">
          <dt>Status</dt><dd><Badge>{q.status}</Badge> (revision {q.revision_no})</dd>
          <dt>Customer</dt><dd>{q.customer_name}</dd>
          <dt>Amount</dt><dd>{money(q.amount)}</dd>
          <dt>Created by</dt><dd>{q.creator_name}</dd>
          <dt>Sales manager</dt><dd>{q.sales_manager_name || '-'}</dd>
          <dt>Scope</dt><dd style={{ whiteSpace: 'pre-wrap' }}>{q.description || '-'}</dd>
          {q.order && <><dt>Order</dt><dd><Link to={'/orders/' + q.order.id}>{q.order.order_no}</Link></dd></>}
        </dl>
      </Card>
      <Card title="Quotation documents"><Docs entity="quotation" id={id} types={['Other']} /></Card>
      <Card title="Revision & approval history">
        <Table rows={q.history} cols={[{ h: 'When', r: (r) => new Date(r.created_at).toLocaleString() }, { h: 'Rev', k: 'revision_no' },
          { h: 'Status', r: (r) => <Badge>{r.status}</Badge> }, { h: 'Amount', r: (r) => money(r.amount) }, { h: 'By', k: 'user_name' }, { h: 'Remarks', k: 'remarks' }]} />
      </Card>
      {asking && (
        <Modal title={asking.label} onClose={() => setAsking(null)}>
          <Err msg={act.error} />
          <Field form={{ notes }} set={(_, v) => setNotes(v)} name="notes" label="Remarks (required)" type="textarea" />
          <div className="row" style={{ marginTop: 12 }}><button className="btn" disabled={!notes.trim() || act.busy} onClick={() => doAction(asking.key)}>Confirm</button></div>
        </Modal>)}
      {editing && <QuotationForm initial={q} onClose={() => setEditing(false)} onSaved={() => { setEditing(false); reload(); }} />}
    </Page>
  );
}
