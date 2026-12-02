import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { Badge, Card, Err, Field, Page, Table, date, money, useAction, useForm, useLoad } from '../components/ui.jsx';
import Docs from '../components/Docs.jsx';
import { useMe } from '../context.js';

const STAGES = ['Order Awarded', 'Production', 'Warehouse', 'Material Hold', 'Ready to Dispatch', 'Dispatched', 'Installation', 'Completed'];

export function Orders() {
  const nav = useNavigate();
  const [f, setF] = useState({ stage: '', search: '' });
  const [rows, , error] = useLoad(() => api.get('/orders' + qs(f)), [f.stage, f.search]);
  return (
    <Page title="Orders">
      <Err msg={error} />
      <div className="filters">
        <input placeholder="Search order, site, customer, production code" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} />
        <select value={f.stage} onChange={(e) => setF({ ...f, stage: e.target.value })}><option value="">All stages</option>{STAGES.map((s) => <option key={s}>{s}</option>)}</select>
      </div>
      <Card><Table rows={rows} onRow={(r) => nav('/orders/' + r.id)} cols={[
        { h: 'Order', k: 'order_no' }, { h: 'Customer', k: 'customer_name' }, { h: 'Site', k: 'site_name' }, { h: 'Amount', r: (r) => money(r.total_amount) },
        { h: 'Stage', r: (r) => <Badge>{r.stage}</Badge> }, { h: 'Drawing', k: 'drawing_status' }, { h: 'Production', r: (r) => <Badge>{r.production_status}</Badge> },
        { h: 'Code', k: 'production_code' }, { h: 'Dispatch', k: 'dispatch_status' }]} /></Card>
    </Page>
  );
}

const Section = ({ o, reload, path, can, children, fields, extraSave }) => {
  const { form, set, setForm, p } = useForm({ ...o });
  useEffect(() => setForm({ ...o }), [o]); // eslint-disable-line
  const { error, run, busy } = useAction();
  const [saved, setSaved] = useState(false);
  const submit = (e) => { e.preventDefault(); run(async () => { await api.put(`/orders/${o.id}/${path}`, extraSave ? extraSave(form) : form); setSaved(true); reload(); setTimeout(() => setSaved(false), 2000); }); };
  return (
    <form onSubmit={submit}><Err msg={error} />
      <div className="grid">{fields(p, !can)}</div>
      {children}
      {can && <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={busy}>Save</button>{saved && <span className="muted">Saved</span>}</div>}
    </form>
  );
};

export function OrderDetail() {
  const { id } = useParams();
  const me = useMe();
  const [o, reload, error] = useLoad(() => api.get('/orders/' + id), [id]);
  const [tab, setTab] = useState('site');
  if (!o) return <Page title="Order"><Err msg={error} /></Page>;
  const role = me.role, admin = role === 'admin';
  const tabs = [['site', 'Site & drawing'], ['production', 'Production'], ['dispatch', 'Warehouse & dispatch'], ['payments', 'Payments & invoices'], ['docs', 'Documents']];
  return (
    <Page title={`${o.order_no} - ${o.customer_name}`} actions={o.installation && <Link className="btn ghost" to={'/installations/' + o.installation.id}>Installation ({o.installation.status})</Link>}>
      <Err msg={error} />
      <Card><div className="grid">
        <div><div className="muted">Stage</div><Badge>{o.stage}</Badge></div>
        <div><div className="muted">Quotation</div><Link to={'/quotations/' + o.quotation_id}>{o.quotation_number}</Link></div>
        <div><div className="muted">Total amount</div>{money(o.total_amount)}</div>
        <div><div className="muted">Sales manager</div>{o.sales_manager_name || '-'}</div>
      </div></Card>
      <div className="tabs">{tabs.map(([k, l]) => <button key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>

      {tab === 'site' && <>
        <Card title="Site details (Sales Manager)">
          <Section o={o} reload={reload} path="site" can={admin || role === 'sales'} fields={(p, d) => <>
            <Field {...p} disabled={d} name="site_name" label="Site name" required />
            <Field {...p} disabled={d} name="site_address" label="Site / land address" />
            <Field {...p} disabled={d} name="site_layout" label="Site layout (notes)" />
            <Field {...p} disabled={d} name="site_dimensions" label="Site dimensions" />
            <Field {...p} disabled={d} name="site_visit_required" label="Site visit required" type="checkbox" />
            <div className="full"><Field {...p} disabled={d} name="technical_details" label="Other technical details" type="textarea" /></div></>} />
        </Card>
        <Card title="Drawing approval"><DrawingPanel o={o} reload={reload} can={admin || role === 'sales' || role === 'operations'} /></Card>
      </>}

      {tab === 'production' && <Card title="Production (Operations)">
        {o.drawing_status !== 'Approved' && <p className="muted">Production can start once the drawing is approved.</p>}
        <Section o={o} reload={reload} path="production" can={(admin || role === 'operations') && o.drawing_status === 'Approved'} fields={(p, d) => <>
          <Field {...p} disabled={d} name="factory_name" label="Factory name" />
          <Field {...p} disabled={d} name="production_code" label="Production code" />
          <Field {...p} disabled={d} name="production_start" label="Production start date" type="date" />
          <Field {...p} disabled={d} name="expected_completion" label="Expected completion" type="date" />
          <Field {...p} disabled={d} name="actual_completion" label="Actual completion" type="date" />
          <Field {...p} disabled={d} name="estimated_days" label="Estimated production time (days)" type="number" />
          <Field {...p} disabled={d} name="production_status" label="Production status" type="select" options={['Not Started', 'In Progress', 'Completed']} />
          <div className="full"><Field {...p} disabled={d} name="production_remarks" label="Remarks" type="textarea" /></div></>} />
      </Card>}

      {tab === 'dispatch' && <DispatchTab o={o} reload={reload} can={admin || role === 'operations'} admin={admin} />}
      {tab === 'payments' && <PaymentsTab o={o} reload={reload} />}
      {tab === 'docs' && <Card title="Order documents (drawings, layouts, etc.)"><Docs entity="order" id={o.id} types={['Drawing', 'Site Layout', 'Other']} /></Card>}
    </Page>
  );
}

function DrawingPanel({ o, reload, can }) {
  const [remarks, setRemarks] = useState(o.drawing_remarks || '');
  const { error, run, busy } = useAction();
  const set = (status) => run(async () => { await api.put(`/orders/${o.id}/drawing`, { status, remarks }); reload(); });
  const next = {
    'Pending Details': ['Site Visit Required', 'Drawing In Progress'], 'Site Visit Required': ['Site Visit Completed'],
    'Site Visit Completed': ['Drawing In Progress'], 'Drawing In Progress': ['Submitted for Approval'],
    'Submitted for Approval': ['Approved', 'Revision Required'], 'Revision Required': ['Drawing In Progress'], Approved: [],
  }[o.drawing_status];
  return (
    <div><Err msg={error} />
      <p>Status: <Badge>{o.drawing_status}</Badge> {o.drawing_submitted_at && <span className="muted"> submitted {date(o.drawing_submitted_at)}</span>} {o.drawing_approved_at && <span className="muted"> approved {date(o.drawing_approved_at)}</span>}</p>
      {can && next.length > 0 && <>
        <Field form={{ r: remarks }} set={(_, v) => setRemarks(v)} name="r" label="Remarks" />
        <div className="row wrap" style={{ marginTop: 10 }}>{next.map((s) => <button key={s} className="btn" disabled={busy} onClick={() => set(s)}>Mark: {s}</button>)}</div></>}
      {o.drawing_remarks && <p className="muted">Last remarks: {o.drawing_remarks}</p>}
      <p className="muted">Upload drawings on the Documents tab.</p>
    </div>
  );
}

function DispatchTab({ o, reload, can, admin }) {
  const { error, run, busy } = useAction();
  const [vehicle, setVehicle] = useState(o.vehicle_details || '');
  const hold = o.dispatch_status.startsWith('Material Hold');
  const doIt = (action, force) => run(async () => { await api.post(`/orders/${o.id}/dispatch-action`, { action, vehicle_details: vehicle, force }); reload(); });
  return (<>
    <Card title="Warehouse stock check">
      <Section o={o} reload={reload} path="warehouse" can={can} fields={(p, d) => <>
        <Field {...p} disabled={d} name="warehouse_name" label="Warehouse name" />
        <Field {...p} disabled={d} name="stock_available" label="Material available in warehouse" type="checkbox" />
        <Field {...p} disabled={d} name="additional_stock_required" label="Additional stock required" />
        <Field {...p} disabled={d} name="stock_arrival_date" label="Expected stock arrival" type="date" />
        <Field {...p} disabled={d} name="material_ready_date" label="Material readiness date" type="date" />
        <Field {...p} disabled={d} name="expected_dispatch_date" label="Expected dispatch date" type="date" />
        <Field {...p} disabled={d} name="vehicle_details" label="Vehicle details" />
        <Field {...p} disabled={d} name="delivery_date" label="Delivery date" type="date" />
        <div className="full"><Field {...p} disabled={d} name="dispatch_remarks" label="Remarks" type="textarea" /></div></>} />
    </Card>
    <Card title="Dispatch">
      <Err msg={error} />
      <dl className="kv"><dt>Dispatch status</dt><dd><Badge>{o.dispatch_status}</Badge></dd><dt>Delivery status</dt><dd>{o.delivery_status}</dd>
        <dt>Actual dispatch</dt><dd>{date(o.actual_dispatch_date)}</dd></dl>
      {hold && <div className="alert">Material is on hold until the advance and before-dispatch payments are received.</div>}
      {can && <div className="row wrap" style={{ marginTop: 10 }}>
        {o.dispatch_status === 'Not Ready' && <button className="btn" disabled={busy || o.production_status !== 'Completed'} onClick={() => doIt('mark_ready')}>Mark material ready</button>}
        {hold && <button className="btn" disabled={busy} onClick={() => doIt('release_hold')}>Payment received - release hold</button>}
        {['Ready to Dispatch'].includes(o.dispatch_status) && <>
          <input style={{ maxWidth: 260 }} placeholder="Vehicle details" value={vehicle} onChange={(e) => setVehicle(e.target.value)} />
          <button className="btn" disabled={busy} onClick={() => doIt('dispatch')}>Dispatch material</button></>}
        {hold && admin && <button className="btn ghost" disabled={busy} onClick={() => confirm('Dispatch despite pending payment?') && doIt('dispatch', true)}>Admin override dispatch</button>}
        {o.dispatch_status === 'Dispatched' && <button className="btn" disabled={busy} onClick={() => doIt('delivered')}>Mark delivered</button>}
      </div>}
      {o.production_status !== 'Completed' && <p className="muted">Production must be completed before marking material ready.</p>}
    </Card></>);
}

function PaymentsTab({ o, reload }) {
  const me = useMe();
  const canPay = ['admin', 'accounts', 'sales'].includes(me.role);
  const { form, set, p, setForm } = useForm({ kind: 'supply' });
  const { error, run, busy } = useAction();
  const add = (e) => { e.preventDefault(); run(async () => { await api.post('/payments', { ...form, order_id: o.id }); setForm({ kind: 'supply' }); reload(); }); };
  const received = o.payments.reduce((s, x) => s + Number(x.amount), 0);
  return (<>
    <Card title="Agreed payment terms">
      <Table rows={o.terms} cols={[{ h: 'Milestone', k: 'label' }, { h: '%', k: 'percent' }, { h: 'Due', k: 'due_stage' }, { h: 'Amount', r: (r) => money(r.amount) },
        { h: 'Received', r: (r) => money(r.received) }, { h: 'Pending', r: (r) => <Badge>{r.pending > 0 ? money(r.pending) : 'Paid'}</Badge> }]} />
      <p className="muted">Total {money(o.total_amount)} - received {money(received)} - pending {money(Math.max(o.total_amount - received, 0))}</p>
    </Card>
    {canPay && <Card title="Record payment"><form onSubmit={add}><Err msg={error} /><div className="grid">
      <Field {...p} name="kind" label="Payment history" type="select" options={[{ value: 'supply', label: 'Supply' }, { value: 'service', label: 'Service' }]} />
      <Field {...p} name="term_id" label="Milestone" type="select" options={o.terms.map((t) => ({ value: t.id, label: `${t.label} (${t.percent}%)` }))} />
      <Field {...p} name="amount" label="Amount" type="number" required />
      <Field {...p} name="payment_date" label="Payment date" type="date" />
      <Field {...p} name="reference" label="Reference / UTR" />
      <Field {...p} name="notes" label="Notes" /></div>
      <button className="btn" style={{ marginTop: 12 }} disabled={busy}>Record</button></form></Card>}
    {['supply', 'service'].map((k) => (
      <Card key={k} title={`${k === 'supply' ? 'Supply' : 'Service'} payment history`}>
        <Table empty="No payments recorded." rows={o.payments.filter((x) => x.kind === k)} cols={[{ h: 'Date', r: (r) => date(r.payment_date) }, { h: 'Milestone', k: 'term_label' },
          { h: 'Amount', r: (r) => money(r.amount) }, { h: 'Reference', k: 'reference' }, { h: 'Notes', k: 'notes' }]} /></Card>))}
    <Card title="Invoices"><Table empty="No invoices yet." rows={o.invoices} cols={[{ h: 'Type', k: 'kind' }, { h: 'Number', k: 'invoice_no' }, { h: 'Date', r: (r) => date(r.invoice_date) },
      { h: 'Amount', r: (r) => money(r.amount) }, { h: 'Status', r: (r) => <Badge>{r.payment_status}</Badge> }]} /></Card>
  </>);
}
