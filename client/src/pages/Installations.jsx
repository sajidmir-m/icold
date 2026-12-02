import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { api, qs } from '../api.js';
import { Badge, Card, Err, Field, Modal, Page, Stats, Table, date, useAction, useForm, useLoad } from '../components/ui.jsx';
import Docs from '../components/Docs.jsx';
import { useMe } from '../context.js';

const STATUSES = ['Pending', 'In Process', 'Complete', 'On Hold'];

export function Installations() {
  const me = useMe();
  const nav = useNavigate();
  const [sp, setSp] = useSearchParams();
  const f = { brand: sp.get('brand') || '', status: sp.get('status') || '', vendor_id: sp.get('vendor_id') || '', location: sp.get('location') || '',
    search: sp.get('search') || '', missing_docs: sp.get('missing_docs') || '' };
  const setF = (patch) => setSp(Object.fromEntries(Object.entries({ ...f, ...patch }).filter(([, v]) => v)));
  const [data, , error] = useLoad(() => api.get('/installations' + qs(f)), [sp.toString()]);
  const [vendors] = useLoad(() => api.get('/vendors'));
  const [creating, setCreating] = useState(false);
  const s = data?.summary;
  return (
    <Page title="Installation tracker" actions={['admin', 'installation', 'operations'].includes(me.role) && <button className="btn" onClick={() => setCreating(true)}>Add site</button>}>
      <Err msg={error} />
      {s && <Stats onClick={(k) => setF({ status: { Pending: 'Pending', 'In progress': 'In Process', Completed: 'Complete', 'On hold': 'On Hold' }[k] || '', missing_docs: '' })}
        data={{ 'Total sites': s.total, Pending: s.pending, 'In progress': s.in_process, Completed: s.complete, 'On hold': s.on_hold }} />}
      <div className="filters">
        <input placeholder="Search site, brand, location" value={f.search} onChange={(e) => setF({ search: e.target.value })} />
        <select value={f.brand} onChange={(e) => setF({ brand: e.target.value })}><option value="">All brands</option>{data?.brands.map((b) => <option key={b}>{b}</option>)}</select>
        <select value={f.status} onChange={(e) => setF({ status: e.target.value })}><option value="">All statuses</option>{STATUSES.map((x) => <option key={x}>{x}</option>)}</select>
        <select value={f.vendor_id} onChange={(e) => setF({ vendor_id: e.target.value })}><option value="">All vendors</option>{(vendors || []).map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}</select>
        <input placeholder="Location" value={f.location} onChange={(e) => setF({ location: e.target.value })} />
        <label className="row"><input type="checkbox" checked={!!f.missing_docs} onChange={(e) => setF({ missing_docs: e.target.checked ? 'true' : '' })} /> Missing documents</label>
      </div>
      <Card><Table rows={data?.rows} onRow={(r) => nav('/installations/' + r.id)} cols={[
        { h: 'Brand', k: 'brand' }, { h: 'Site', k: 'site_name' }, { h: 'Location', k: 'site_location' }, { h: 'Vendor', k: 'vendor_name' },
        { h: 'Install date', r: (r) => date(r.installation_date) }, { h: 'Store opening', r: (r) => date(r.store_opening_date) },
        { h: 'Status', r: (r) => <Badge>{r.status}</Badge> },
        { h: 'Docs', r: (r) => (r.status === 'Complete' ? (r.has_po && r.has_job_sheet && r.has_service_report ? 'Complete' : <Badge>Missing</Badge>) : '-') }]} /></Card>
      {creating && <SiteForm onClose={() => setCreating(false)} onSaved={(i) => nav('/installations/' + i.id)} />}
    </Page>
  );
}

function VendorSelect({ p, disabled }) {
  const [vendors] = useLoad(() => api.get('/vendors'));
  return <Field {...p} disabled={disabled} name="vendor_id" label="Installation vendor" type="select"
    options={(vendors || []).filter((v) => v.status === 'Active' || String(v.id) === String(p.form.vendor_id)).map((v) => ({ value: v.id, label: v.name }))} />;
}

function SiteFields({ p, d }) {
  return (<>
    <Field {...p} disabled={d} name="brand" label="Brand" required />
    <Field {...p} disabled={d} name="site_name" label="Site name" required />
    <Field {...p} disabled={d} name="site_location" label="Site location" />
    <Field {...p} disabled={d} name="pm_name" label="Project manager" />
    <Field {...p} disabled={d} name="pm_contact" label="Project manager contact" />
    <Field {...p} disabled={d} name="incharge_name" label="Site incharge" />
    <Field {...p} disabled={d} name="incharge_contact" label="Site incharge contact" />
    <Field {...p} disabled={d} name="store_opening_date" label="Store opening date" type="date" />
    <Field {...p} disabled={d} name="survey_method" label="Survey method" type="select" options={['In person', 'WhatsApp', 'Phone', 'Email', 'Other']} />
    <Field {...p} disabled={d} name="po_received_date" label="PO received date" type="date" />
    <Field {...p} disabled={d} name="drawing_approval_status" label="Drawing approval status" />
    <Field {...p} disabled={d} name="dispatch_date" label="Dispatch date" type="date" />
    <Field {...p} disabled={d} name="delivery_date" label="Delivery date" type="date" />
    <Field {...p} disabled={d} name="panel_delivery_status" label="Panel delivery status" type="select" options={['Not dispatched', 'In transit', 'Delivered', 'Not installed / pending']} />
    <Field {...p} disabled={d} name="outdoor_location" label="Outdoor unit location" />
    <Field {...p} disabled={d} name="power_availability" label="Power availability" type="select" options={['Available', 'Not available', 'Partial']} />
    <Field {...p} disabled={d} name="assigned_team" label="Assigned team" />
    <Field {...p} disabled={d} name="installation_date" label="Installation date" type="date" />
    <Field {...p} disabled={d} name="expected_completion" label="Expected completion" type="date" />
    <VendorSelect p={p} disabled={d} />
    <div className="full"><Field {...p} disabled={d} name="survey_details" label="Survey details" type="textarea" /></div>
    <Field {...p} disabled={d} name="work_scope" label="Work scope" type="textarea" />
    <Field {...p} disabled={d} name="material_scope" label="Material scope" type="textarea" />
    <Field {...p} disabled={d} name="remarks" label="Installation remarks" type="textarea" />
  </>);
}

function SiteForm({ onClose, onSaved }) {
  const { p, form } = useForm({});
  const { error, run, busy } = useAction();
  return (
    <Modal title="Add installation site" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); run(async () => onSaved(await api.post('/installations', form))); }}>
        <Err msg={error} /><div className="grid"><SiteFields p={p} /></div>
        <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={busy}>Create</button></div>
      </form>
    </Modal>
  );
}

export function InstallationDetail() {
  const { id } = useParams();
  const me = useMe();
  const [i, reload, error] = useLoad(() => api.get('/installations/' + id), [id]);
  const { form, setForm, p } = useForm({});
  useEffect(() => { if (i) setForm(i); }, [i]); // eslint-disable-line
  const { error: aerr, run, busy } = useAction();
  const [saved, setSaved] = useState(false);
  const [modal, setModal] = useState(null); // 'hold' | 'complete'
  if (!i) return <Page title="Installation"><Err msg={error} /></Page>;
  const canEdit = ['admin', 'installation', 'operations'].includes(me.role) && !(i.status === 'Complete' && me.role !== 'admin');
  const canStatus = ['admin', 'installation'].includes(me.role) && i.status !== 'Complete';
  const save = (e) => { e.preventDefault(); run(async () => { await api.put('/installations/' + id, form); setSaved(true); reload(); setTimeout(() => setSaved(false), 2000); }); };
  const setStatus = (status, remarks) => run(async () => { await api.post(`/installations/${id}/status`, { status, remarks }); setModal(null); reload(); });

  return (
    <Page title={`${i.brand} - ${i.site_name}`} actions={<>
      {i.order_id && <Link className="btn ghost" to={'/orders/' + i.order_id}>Order {i.order_no}</Link>}
      {canStatus && <>
        {i.status !== 'In Process' && <button className="btn ghost" disabled={busy} onClick={() => setStatus('In Process')}>Start / resume</button>}
        {i.status !== 'On Hold' && <button className="btn ghost" onClick={() => setModal('hold')}>Put on hold</button>}
        <button className="btn" onClick={() => setModal('complete')}>Mark complete</button></>}
    </>}>
      <Err msg={error || aerr} />
      <Card><div className="row wrap"><Badge>{i.status}</Badge>
        {i.status === 'On Hold' && <span><b>Hold reason:</b> {i.hold_reason}</span>}
        {i.status === 'Complete' && <span className="muted">Completed {date(i.completed_at)}; accounts team notified.</span>}</div></Card>
      <Card title="Site & installation details">
        <form onSubmit={save}>
          <div className="grid"><SiteFields p={p} d={!canEdit} /></div>
          {canEdit && <div className="row" style={{ marginTop: 14 }}><button className="btn" disabled={busy}>Save</button>{saved && <span className="muted">Saved</span>}</div>}
        </form>
      </Card>
      <Card title="Installation documents">
        <Docs entity="installation" id={i.id} types={['PO', 'Job Sheet', 'Installation Service Report', 'Extra Piping PI', 'Other']} canDelete={me.role !== 'accounts' && i.status !== 'Complete'} />
        {i.status === 'Complete' && <dl className="kv" style={{ marginTop: 12 }}><dt>Completion remarks</dt><dd>{i.completion_remarks || '-'}</dd><dt>Extra piping</dt><dd>{i.extra_piping_details || '-'}</dd></dl>}
      </Card>
      <Card title="Status history">
        <ul className="timeline">{i.history.map((h) => (
          <li key={h.id}><Badge>{h.status}</Badge> <span className="muted">{new Date(h.created_at).toLocaleString()} - {h.user_name}</span>{h.remarks && <div>{h.remarks}</div>}</li>))}</ul>
      </Card>
      {modal === 'hold' && <HoldModal onClose={() => setModal(null)} onSubmit={(r) => setStatus('On Hold', r)} error={aerr} />}
      {modal === 'complete' && <CompleteModal i={i} onClose={() => setModal(null)} onDone={() => { setModal(null); reload(); }} />}
    </Page>
  );
}

function HoldModal({ onClose, onSubmit, error }) {
  const [r, setR] = useState('');
  const quick = ['Piping route not available', 'Power supply not available', 'Panels not installed or delivered', 'Site not ready'];
  return (
    <Modal title="Put installation on hold" onClose={onClose}>
      <Err msg={error} />
      <div className="row wrap" style={{ marginBottom: 10 }}>{quick.map((x) => <button key={x} className="btn ghost sm" onClick={() => setR(x)}>{x}</button>)}</div>
      <Field form={{ r }} set={(_, v) => setR(v)} name="r" label="Hold reason" type="textarea" required />
      <button className="btn" style={{ marginTop: 12 }} disabled={!r.trim()} onClick={() => onSubmit(r)}>Put on hold</button>
    </Modal>
  );
}

function UploadField({ label, type, required, done, onPick }) {
  return <label className="field"><span>{label}{required && ' *'}{done && ' (already uploaded)'}</span><input type="file" multiple onChange={onPick} /></label>;
}

function CompleteModal({ i, onClose, onDone }) {
  const [remarks, setRemarks] = useState('');
  const [piping, setPiping] = useState('');
  const files = React.useRef({});
  const { error, run, busy } = useAction();
  const [existing] = useLoad(() => api.get(`/documents?entity_type=installation&entity_id=${i.id}`));
  const has = (t) => existing?.some((d) => d.doc_type === t);
  const submit = (e) => {
    e.preventDefault();
    run(async () => {
      const f = new FormData();
      f.set('completion_remarks', remarks); f.set('extra_piping_details', piping);
      for (const [k, list] of Object.entries(files.current)) for (const file of list) f.append(k, file);
      await api.post(`/installations/${i.id}/complete`, f);
      onDone();
    });
  };
  const pick = (k) => (e) => { files.current[k] = [...e.target.files]; };
  return (
    <Modal title="Complete installation & submit documents" onClose={onClose}>
      <form onSubmit={submit}><Err msg={error} />
        <div className="grid">
          <UploadField label="Purchase order (PO)" required done={has("PO")} onPick={pick("po")} />
          <UploadField label="Job sheet" required done={has("Job Sheet")} onPick={pick("job_sheet")} />
          <UploadField label="Installation service report" required done={has("Installation Service Report")} onPick={pick("service_report")} />
          <UploadField label="Extra piping PI (if applicable)" done={has("Extra Piping PI")} onPick={pick("extra_piping_pi")} />
          <UploadField label="Other supporting documents" done={has("Other")} onPick={pick("other")} />
          <div className="full"><Field form={{ piping }} set={(_, v) => setPiping(v)} name="piping" label="Extra piping details" /></div>
          <div className="full"><Field form={{ remarks }} set={(_, v) => setRemarks(v)} name="remarks" label="Completion remarks" type="textarea" /></div>
        </div>
        <p className="muted">Submitting emails the Accounts team with the site details and documents so they can raise the service invoice.</p>
        <button className="btn" disabled={busy}>{busy ? 'Submitting...' : 'Submit completion'}</button>
      </form>
    </Modal>
  );
}
