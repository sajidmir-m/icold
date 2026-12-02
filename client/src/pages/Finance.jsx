import React, { useState } from 'react';
import { api, qs } from '../api.js';
import { Badge, Card, Err, Field, Modal, Page, Stats, Table, date, money, useAction, useForm, useLoad } from '../components/ui.jsx';
import Docs from '../components/Docs.jsx';
import { useMe } from '../context.js';

export function Invoices() {
  const me = useMe();
  const [f, setF] = useState({ kind: '', payment_status: '', search: '' });
  const [data, reload, error] = useLoad(() => api.get('/invoices' + qs(f)), [f.kind, f.payment_status, f.search]);
  const [form, setForm] = useState(null);
  const [selected, setSelected] = useState(null);
  const s = data?.summary;
  const canCreate = ['admin', 'accounts', 'operations'].includes(me.role);
  return (
    <Page title="Invoices" actions={canCreate && <>
      <button className="btn" onClick={() => setForm({ kind: 'supply' })}>New supply invoice</button>
      {me.role !== 'operations' && <button className="btn ghost" onClick={() => setForm({ kind: 'service' })}>New service invoice</button>}</>}>
      <Err msg={error} />
      {s && <Stats data={{ 'Supply invoices': s.supply_total, 'Service invoices': s.service_total, Generated: s.generated, 'Pending to generate': s.pending, Paid: s.paid, Unpaid: s.unpaid, 'Unpaid amount': s.unpaid_amount }} />}
      <div className="filters">
        <input placeholder="Search invoice, customer, site, brand" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} />
        <select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="">Supply & service</option><option value="supply">Supply</option><option value="service">Service</option></select>
        <select value={f.payment_status} onChange={(e) => setF({ ...f, payment_status: e.target.value })}><option value="">Any payment status</option><option>Paid</option><option>Partially Paid</option><option>Unpaid</option></select>
      </div>
      <Card><Table rows={data?.rows} onRow={setSelected} cols={[
        { h: 'Type', k: 'kind' }, { h: 'Number', k: 'invoice_no' }, { h: 'Date', r: (r) => date(r.invoice_date) }, { h: 'Customer', k: 'customer_name' },
        { h: 'Site / order', r: (r) => r.site_name || r.order_no || '-' }, { h: 'Brand', k: 'brand' }, { h: 'Amount', r: (r) => money(r.amount) },
        { h: 'Status', r: (r) => <Badge>{r.payment_status}</Badge> }, { h: 'Paid on', r: (r) => date(r.payment_received_date) }, { h: 'Files', k: 'doc_count' }]} /></Card>
      {form && <InvoiceForm initial={form} onClose={() => setForm(null)} onSaved={() => { setForm(null); reload(); }} />}
      {selected && (
        <Modal title={`${selected.kind} invoice ${selected.invoice_no}`} onClose={() => { setSelected(null); reload(); }}>
          <Docs entity="invoice" id={selected.id} types={['Invoice', 'PO', 'Job Sheet', 'Extra Piping PI', 'Other']} canDelete={me.role === 'accounts' || me.role === 'admin'} />
          {['admin', 'accounts'].includes(me.role) && selected.payment_status !== 'Paid' &&
            <p className="muted">Record payments against this invoice from the Payments page; status updates automatically.</p>}
        </Modal>)}
    </Page>
  );
}

function InvoiceForm({ initial, onClose, onSaved }) {
  const { form, set, p } = useForm(initial);
  const [orders] = useLoad(() => api.get('/orders'));
  const [inst] = useLoad(() => api.get('/installations?status=Complete'));
  const { error, run, busy } = useAction();
  const service = form.kind === 'service';
  const onInst = (v) => { set('installation_id', v); const i = inst?.rows.find((x) => String(x.id) === String(v)); if (i) { set('order_id', i.order_id || ''); set('site_name', i.site_name); set('brand', i.brand); } };
  return (
    <Modal title={`New ${form.kind} invoice`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post('/invoices', form); onSaved(); }); }}><Err msg={error} />
        <div className="grid">
          <Field {...p} name="invoice_no" label="Invoice number" required />
          <Field {...p} name="invoice_date" label="Invoice date" type="date" />
          {service && <Field form={form} set={(_, v) => onInst(v)} name="installation_id" label="Completed installation" type="select" required
            options={(inst?.rows || []).map((i) => ({ value: i.id, label: `${i.brand} - ${i.site_name}` }))} />}
          <Field {...p} name="order_id" label="Order" type="select" required={!service} options={(orders || []).map((o) => ({ value: o.id, label: `${o.order_no} - ${o.customer_name}` }))} />
          {service && <><Field {...p} name="site_name" label="Site name" /><Field {...p} name="brand" label="Brand" /></>}
          <Field {...p} name="amount" label={service ? 'Service amount' : 'Supply amount'} type="number" required />
          <div className="full"><Field {...p} name="remarks" label="Remarks" /></div>
        </div>
        <p className="muted">Upload the invoice document, PO, job sheet and extra piping PI after saving (click the invoice row).</p>
        <button className="btn" disabled={busy}>Save</button>
      </form>
    </Modal>
  );
}

export function Payments() {
  const [kind, setKind] = useState('');
  const [rows, , error] = useLoad(() => api.get('/payments' + qs({ kind })), [kind]);
  const [sum] = useLoad(() => api.get('/payments/summary'));
  const money0 = (v) => money(v);
  return (
    <Page title="Customer payments">
      <Err msg={error} />
      <Card title="Order-wise position">
        <Table rows={sum} cols={[{ h: 'Order', k: 'order_no' }, { h: 'Customer', k: 'customer_name' }, { h: 'Site', k: 'site_name' }, { h: 'Order total', r: (r) => money0(r.total_amount) },
          { h: 'Supply received', r: (r) => money0(r.supply_received) }, { h: 'Service received', r: (r) => money0(r.service_received) }, { h: 'Pending', r: (r) => money0(r.pending) }]} />
        <p className="muted">Record payments on the order page (Payments & invoices tab).</p>
      </Card>
      <Card title="Payment history" actions={<select style={{ width: 'auto' }} value={kind} onChange={(e) => setKind(e.target.value)}>
        <option value="">Supply & service</option><option value="supply">Supply history</option><option value="service">Service history</option></select>}>
        <Table rows={rows} cols={[{ h: 'Date', r: (r) => date(r.payment_date) }, { h: 'Type', k: 'kind' }, { h: 'Order', k: 'order_no' }, { h: 'Customer', k: 'customer_name' },
          { h: 'Milestone', k: 'term_label' }, { h: 'Amount', r: (r) => money0(r.amount) }, { h: 'Reference', k: 'reference' }, { h: 'Recorded by', k: 'recorded_by_name' }]} />
      </Card>
    </Page>
  );
}

const BILL_STATUS = ['Pending Approval', 'Approved', 'Submitted', 'Paid', 'Unpaid'];
export function VendorBills() {
  const me = useMe();
  const [f, setF] = useState({ search: '', payment_status: '', from: '', to: '', sub_from: '', sub_to: '', approver: '', min: '', max: '' });
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const [data, reload, error] = useLoad(() => api.get('/vendor-bills' + qs(f)), [JSON.stringify(f)]);
  const [edit, setEdit] = useState(null);
  const s = data?.summary;
  return (
    <Page title="Vendor bills" actions={['admin', 'accounts'].includes(me.role) && <button className="btn" onClick={() => setEdit({})}>Add vendor bill</button>}>
      <Err msg={error} />
      {s && <Stats data={{ 'Total bills': s.total, 'Total bill amount': s.total_amount, 'Paid bills': s.paid, 'Unpaid bills': s.unpaid, 'Pending approval': s.pending_approval, 'Total paid amount': s.paid_amount, 'Total outstanding amount': s.outstanding }} />}
      <div className="filters">
        <input placeholder="Vendor or invoice no." value={f.search} onChange={set('search')} />
        <select value={f.payment_status} onChange={set('payment_status')}><option value="">All</option><option value="Paid">Paid</option><option value="Unpaid">Unpaid (all not paid)</option>{BILL_STATUS.map((x) => <option key={x}>{x}</option>)}</select>
        <input placeholder="Approver" value={f.approver} onChange={set('approver')} />
        <label className="row">Received <input type="date" value={f.from} onChange={set('from')} /> to <input type="date" value={f.to} onChange={set('to')} /></label>
        <label className="row">Submitted <input type="date" value={f.sub_from} onChange={set('sub_from')} /> to <input type="date" value={f.sub_to} onChange={set('sub_to')} /></label>
        <input type="number" placeholder="Min amount" value={f.min} onChange={set('min')} /><input type="number" placeholder="Max amount" value={f.max} onChange={set('max')} />
      </div>
      <Card><Table rows={data?.rows} onRow={setEdit} cols={[
        { h: 'Vendor', k: 'vendor_name' }, { h: 'Invoice no.', k: 'invoice_no' }, { h: 'Site', k: 'site_name' }, { h: 'Received', r: (r) => date(r.bill_receive_date) },
        { h: 'Amount', r: (r) => money(r.bill_amount) }, { h: 'Approved by', r: (r) => [r.approved_by, r.approved_by_2].filter(Boolean).join(', ') || '-' },
        { h: 'Submitted', r: (r) => date(r.submission_date) }, { h: 'Status', r: (r) => <Badge>{r.payment_status}</Badge> }, { h: 'Released', r: (r) => date(r.payment_release_date) }]} /></Card>
      {edit && <BillForm initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </Page>
  );
}

function BillForm({ initial, onClose, onSaved }) {
  const me = useMe();
  const { form, p } = useForm(initial);
  const [vendors] = useLoad(() => api.get('/vendors'));
  const [inst] = useLoad(() => api.get('/installations'));
  const { error, run, busy } = useAction();
  const isNew = !initial.id;
  const full = ['admin', 'accounts'].includes(me.role);
  const d = !full; // operations may only record approvals
  return (
    <Modal title={isNew ? 'Add vendor bill' : `Vendor bill ${initial.invoice_no}`} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await (isNew ? api.post('/vendor-bills', form) : api.put('/vendor-bills/' + initial.id, form)); onSaved(); }); }}>
        <Err msg={error} />
        <div className="grid">
          <Field {...p} disabled={d || !isNew} name="vendor_id" label="Vendor" type="select" required options={(vendors || []).map((v) => ({ value: v.id, label: v.name }))} />
          <Field {...p} disabled={d} name="invoice_no" label="Invoice number" required />
          <Field {...p} disabled={d} name="installation_id" label="Site (optional)" type="select" options={(inst?.rows || []).map((i) => ({ value: i.id, label: `${i.brand} - ${i.site_name}` }))} />
          <Field {...p} disabled={d} name="bill_receive_date" label="Bill receive date" type="date" />
          <Field {...p} disabled={d} name="bill_amount" label="Bill amount" type="number" required />
          <Field {...p} name="approved_by" label="Approved by (1)" />
          <Field {...p} name="approved_by_2" label="Approved by (2)" />
          <Field {...p} disabled={d} name="submission_date" label="Submission date" type="date" />
          <Field {...p} name="payment_status" label="Payment status" type="select" options={BILL_STATUS} />
          <Field {...p} disabled={d} name="payment_release_date" label="Payment release date" type="date" />
          <div className="full"><Field {...p} name="remarks" label="Remarks" type="textarea" /></div>
        </div>
        <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={busy}>Save</button></div>
        {!isNew && <><h3>Bill document</h3><Docs entity="vendor_bill" id={initial.id} types={['Bill', 'Other']} canDelete={full} /></>}
        {isNew && <p className="muted">Save first, then reopen the bill to upload the bill document.</p>}
      </form>
    </Modal>
  );
}
