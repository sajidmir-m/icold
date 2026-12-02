import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { Badge, Card, Err, Field, Modal, Page, Table, date, useAction, useForm, useLoad } from '../components/ui.jsx';
import { useMe, ROLE_LABEL } from '../context.js';

export function Vendors() {
  const me = useMe();
  const [rows, reload, error] = useLoad(() => api.get('/vendors'));
  const [edit, setEdit] = useState(null);
  const [view, setView] = useState(null);
  const canEdit = ['admin', 'installation', 'accounts'].includes(me.role);
  return (
    <Page title="Installation vendors" actions={canEdit && <button className="btn" onClick={() => setEdit({ status: 'Active' })}>Add vendor</button>}>
      <Err msg={error} />
      <p className="muted">Vendor prices are not tracked in this phase; this list feeds the installation vendor dropdown.</p>
      <Card><Table rows={rows} onRow={(r) => api.get('/vendors/' + r.id).then(setView)} cols={[{ h: 'Vendor', k: 'name' }, { h: 'Contact', k: 'contact_person' }, { h: 'Phone', k: 'phone' },
        { h: 'Email', k: 'email' }, { h: 'Address', k: 'address' }, { h: 'Status', r: (r) => <Badge>{r.status}</Badge> }]} /></Card>
      {view && (
        <Modal title={view.name} onClose={() => setView(null)}>
          {canEdit && <button className="btn ghost sm" onClick={() => { setEdit(view); setView(null); }}>Edit vendor</button>}
          <h3>Installation history</h3>
          <Table empty="No installations yet." rows={view.installations} cols={[{ h: 'Site', r: (r) => <Link to={'/installations/' + r.id}>{r.brand} - {r.site_name}</Link> }, { h: 'Date', r: (r) => date(r.installation_date) }, { h: 'Status', r: (r) => <Badge>{r.status}</Badge> }]} />
          {['admin', 'accounts', 'operations'].includes(me.role) && <><h3>Bills & payment status</h3>
            <Table empty="No bills." rows={view.bills} cols={[{ h: 'Invoice', k: 'invoice_no' }, { h: 'Received', r: (r) => date(r.bill_receive_date) }, { h: 'Amount', k: 'bill_amount' }, { h: 'Status', r: (r) => <Badge>{r.payment_status}</Badge> }]} /></>}
        </Modal>)}
      {edit && <VendorForm initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </Page>
  );
}
function VendorForm({ initial, onClose, onSaved }) {
  const { form, p } = useForm(initial);
  const { error, run, busy } = useAction();
  return (
    <Modal title={initial.id ? 'Edit vendor' : 'Add vendor'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await (initial.id ? api.put('/vendors/' + initial.id, form) : api.post('/vendors', form)); onSaved(); }); }}><Err msg={error} />
        <div className="grid"><Field {...p} name="name" label="Vendor name" required /><Field {...p} name="contact_person" label="Contact person" /><Field {...p} name="phone" label="Contact number" />
          <Field {...p} name="email" label="Email" type="email" /><Field {...p} name="status" label="Status" type="select" options={['Active', 'Inactive']} /><div className="full"><Field {...p} name="address" label="Address" /></div></div>
        <button className="btn" style={{ marginTop: 12 }} disabled={busy}>Save</button>
      </form>
    </Modal>
  );
}

const STAGES = [['advance', 'Advance'], ['before_dispatch', 'Before dispatch'], ['after_installation', 'After installation'], ['other', 'Other']];
export function Customers() {
  const me = useMe();
  const [rows, reload, error] = useLoad(() => api.get('/customers'));
  const [edit, setEdit] = useState(null);
  const canEdit = ['admin', 'sales', 'operations'].includes(me.role);
  return (
    <Page title="Customers & payment terms" actions={canEdit && <button className="btn" onClick={() => setEdit({ payment_terms: [{ label: 'Advance', percent: 50, due_stage: 'advance' }, { label: 'Before dispatch', percent: 50, due_stage: 'before_dispatch' }] })}>Add customer</button>}>
      <Err msg={error} />
      <Card><Table rows={rows} onRow={canEdit ? setEdit : undefined} cols={[{ h: 'Customer', k: 'name' }, { h: 'Brand / group', k: 'brand' }, { h: 'Type', k: 'customer_type' }, { h: 'Contact', k: 'contact_person' }, { h: 'Phone', k: 'phone' },
        { h: 'Payment terms', r: (r) => r.payment_terms.map((t) => `${t.percent}% ${t.label}`).join(' / ') || '-' }]} /></Card>
      {edit && <CustomerForm initial={edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </Page>
  );
}
function CustomerForm({ initial, onClose, onSaved }) {
  const { form, set, p } = useForm(initial);
  const { error, run, busy } = useAction();
  const terms = form.payment_terms || [];
  const setTerm = (i, k, v) => set('payment_terms', terms.map((t, j) => (j === i ? { ...t, [k]: v } : t)));
  const total = terms.reduce((s, t) => s + Number(t.percent || 0), 0);
  return (
    <Modal title={initial.id ? 'Edit customer' : 'Add customer'} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => { await (initial.id ? api.put('/customers/' + initial.id, form) : api.post('/customers', form)); onSaved(); }); }}><Err msg={error} />
        <div className="grid"><Field {...p} name="name" label="Customer name" required /><Field {...p} name="brand" label="Brand / group" /><Field {...p} name="customer_type" label="Customer type" placeholder="QSR, Group, ..." />
          <Field {...p} name="contact_person" label="Contact person" /><Field {...p} name="phone" label="Phone" /><Field {...p} name="email" label="Email" /></div>
        <h3>Payment terms (must total 100%) <span className={total === 100 ? 'muted' : ''} style={total === 100 ? {} : { color: 'var(--red)' }}>- now {total}%</span></h3>
        {terms.map((t, i) => (
          <div className="row" key={i} style={{ marginBottom: 6 }}>
            <input placeholder="Milestone" value={t.label} onChange={(e) => setTerm(i, 'label', e.target.value)} />
            <input type="number" style={{ maxWidth: 90 }} value={t.percent} onChange={(e) => setTerm(i, 'percent', e.target.value)} />
            <select value={t.due_stage} onChange={(e) => setTerm(i, 'due_stage', e.target.value)}>{STAGES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button type="button" className="link danger" onClick={() => set('payment_terms', terms.filter((_, j) => j !== i))}>remove</button></div>))}
        <button type="button" className="btn ghost sm" onClick={() => set('payment_terms', [...terms, { label: '', percent: 0, due_stage: 'other' }])}>Add milestone</button>
        <p className="muted">"Advance" and "Before dispatch" milestones must be paid before material can be dispatched. Terms are copied to each new order.</p>
        <button className="btn" disabled={busy}>Save</button>
      </form>
    </Modal>
  );
}

export function Users() {
  const [rows, reload, error] = useLoad(() => api.get('/users'));
  const [settings, rs] = useLoad(() => api.get('/settings'));
  const [email, setEmail] = useState('');
  useEffect(() => { if (settings) setEmail(settings.accounts_email || ''); }, [settings]);
  const { form, set, p, setForm } = useForm({ role: 'sales' });
  const { error: e2, run, busy } = useAction();
  const [saved, setSaved] = useState(false);
  return (
    <Page title="Users & settings">
      <Err msg={error || e2} />
      <Card title="Accounts team email">
        <p className="muted">Installation-completion emails go to every Accounts user plus these addresses (comma separated).</p>
        <div className="row"><input value={email} placeholder="accounts@company.com" onChange={(e) => setEmail(e.target.value)} />
          <button className="btn" onClick={() => run(async () => { await api.put('/settings', { accounts_email: email }); rs(); setSaved(true); })}>Save</button>{saved && <span className="muted">Saved</span>}</div>
      </Card>
      <Card title="Users"><Table rows={rows} cols={[{ h: 'Name', k: 'name' }, { h: 'Email', k: 'email' }, { h: 'Role', r: (r) => (
        <select style={{ width: 'auto' }} value={r.role} onChange={(e) => run(async () => { await api.put('/users/' + r.id, { role: e.target.value }); reload(); })}>
          {Object.entries(ROLE_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>) },
        { h: 'Active', r: (r) => <input type="checkbox" checked={r.active} onChange={(e) => run(async () => { await api.put('/users/' + r.id, { active: e.target.checked }); reload(); })} /> },
        { h: '', r: (r) => <button className="link" onClick={() => { const pw = prompt('New password for ' + r.name); if (pw) run(() => api.put('/users/' + r.id, { password: pw })); }}>Reset password</button> }]} /></Card>
      <Card title="Add user"><form onSubmit={(e) => { e.preventDefault(); run(async () => { await api.post('/users', form); setForm({ role: 'sales' }); reload(); }); }}>
        <div className="grid"><Field {...p} name="name" label="Name" required /><Field {...p} name="email" label="Email" type="email" required /><Field {...p} name="password" label="Password" required />
          <Field {...p} name="role" label="Role" type="select" options={Object.entries(ROLE_LABEL).map(([value, label]) => ({ value, label }))} /></div>
        <button className="btn" style={{ marginTop: 12 }} disabled={busy}>Create user</button></form></Card>
    </Page>
  );
}

export function Notifications({ onRead }) {
  const [rows, reload, error] = useLoad(() => api.get('/notifications'));
  useEffect(() => { api.post('/notifications/read').then(() => onRead?.()); }, []); // eslint-disable-line
  return (
    <Page title="Notifications"><Err msg={error} />
      <Card>{rows?.length ? <ul className="timeline">{rows.map((n) => (
        <li key={n.id}><b>{n.link ? <Link to={n.link}>{n.title}</Link> : n.title}</b> <span className="muted">{new Date(n.created_at).toLocaleString()}</span><div>{n.body}</div></li>))}</ul>
        : <p className="muted">No notifications.</p>}</Card>
    </Page>
  );
}

export function EmailLog() {
  const [rows, , error] = useLoad(() => api.get('/email-log'));
  const [open, setOpen] = useState(null);
  return (
    <Page title="Email log"><Err msg={error} />
      <p className="muted">Status "logged" means SMTP is not configured (see server/.env) - the email was recorded but not sent.</p>
      <Card><Table rows={rows} onRow={setOpen} cols={[{ h: 'When', r: (r) => new Date(r.created_at).toLocaleString() }, { h: 'Event', k: 'event' }, { h: 'To', k: 'to_addr' }, { h: 'Subject', k: 'subject' },
        { h: 'Attachments', k: 'attachments' }, { h: 'Status', k: 'status' }]} /></Card>
      {open && <Modal title={open.subject} onClose={() => setOpen(null)}><p className="muted">To {open.to_addr} - {open.status}{open.error && `: ${open.error}`}</p><pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{open.body}</pre></Modal>}
    </Page>
  );
}
