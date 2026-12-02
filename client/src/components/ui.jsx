import React, { useEffect, useState, useCallback } from 'react';
import { api, downloadDoc } from '../api.js';

export const money = (v) => (v == null || v === '' ? '-' : Number(v).toLocaleString('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }));
export const date = (v) => (v ? String(v).slice(0, 10) : '-');
export const dateInput = (v) => (v ? String(v).slice(0, 10) : '');

const TONE = {
  Draft: 'gray', 'Pending Approval': 'amber', Approved: 'blue', 'Submitted to Customer': 'blue', 'Revision Required': 'red',
  Revised: 'amber', Finalized: 'green', 'Order Awarded': 'green', Rejected: 'red',
  Pending: 'gray', 'In Process': 'blue', Complete: 'green', 'On Hold': 'red',
  Paid: 'green', Unpaid: 'red', 'Partially Paid': 'amber', Submitted: 'blue',
  Completed: 'green', 'In Progress': 'blue', 'Not Started': 'gray', Delivered: 'green', Dispatched: 'blue',
};
export const Badge = ({ children }) => {
  const s = String(children ?? '');
  const tone = TONE[s] || (s.includes('Hold') ? 'red' : 'gray');
  return <span className={`badge ${tone}`}>{s || '-'}</span>;
};

export function useLoad(fn, deps = []) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const reload = useCallback(() => fn().then((d) => { setData(d); setError(''); }).catch((e) => setError(e.message)), deps); // eslint-disable-line
  useEffect(() => { reload(); }, [reload]);
  return [data, reload, error];
}

export const Err = ({ msg }) => (msg ? <div className="alert">{msg}</div> : null);
export const Page = ({ title, actions, children }) => (
  <div className="page"><div className="page-head"><h1>{title}</h1><div className="row">{actions}</div></div>{children}</div>
);
export const Card = ({ title, actions, children }) => (
  <section className="card">{(title || actions) && <div className="card-head"><h2>{title}</h2><div className="row">{actions}</div></div>}{children}</section>
);
export const Stats = ({ data, onClick }) => (
  <div className="stats">{Object.entries(data).map(([k, v]) => (
    <div className={`stat ${onClick ? 'click' : ''}`} key={k} onClick={onClick && (() => onClick(k))}>
      <div className="stat-n">{typeof v === 'number' && /Payments|Amount/.test(k) ? money(v) : v}</div><div className="stat-l">{k}</div></div>))}</div>
);

export function Table({ cols, rows, empty = 'Nothing to show yet.', onRow }) {
  if (!rows?.length) return <p className="muted">{empty}</p>;
  return (
    <div className="table-wrap"><table>
      <thead><tr>{cols.map((c) => <th key={c.h}>{c.h}</th>)}</tr></thead>
      <tbody>{rows.map((r, i) => (
        <tr key={r.id ?? i} className={onRow ? 'click' : ''} onClick={onRow && (() => onRow(r))}>
          {cols.map((c) => <td key={c.h}>{c.r ? c.r(r) : r[c.k] ?? '-'}</td>)}</tr>))}</tbody>
    </table></div>
  );
}

// Generic form field. type: text|number|date|textarea|select|checkbox
export function Field({ label, name, form, set, type = 'text', options, required, placeholder, disabled }) {
  const v = form[name] ?? '';
  const common = { id: name, disabled, required, placeholder };
  let input;
  if (type === 'textarea') input = <textarea {...common} rows={3} value={v} onChange={(e) => set(name, e.target.value)} />;
  else if (type === 'select') input = (
    <select {...common} value={v} onChange={(e) => set(name, e.target.value)}>
      <option value="">-- select --</option>
      {options.map((o) => (typeof o === 'object' ? <option key={o.value} value={o.value}>{o.label}</option> : <option key={o}>{o}</option>))}
    </select>);
  else if (type === 'checkbox') input = <input type="checkbox" {...common} checked={!!form[name]} onChange={(e) => set(name, e.target.checked)} />;
  else input = <input {...common} type={type} step={type === 'number' ? 'any' : undefined} value={type === 'date' ? dateInput(v) : v} onChange={(e) => set(name, e.target.value)} />;
  return <label className={`field ${type === 'checkbox' ? 'check' : ''}`}><span>{label}{required && ' *'}</span>{input}</label>;
}

export function useForm(initial) {
  const [form, setForm] = useState(initial || {});
  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }));
  return { form, set, setForm, p: { form, set } };
}

export function Modal({ title, onClose, children }) {
  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal"><div className="card-head"><h2>{title}</h2><button className="btn ghost" onClick={onClose}>✕</button></div>{children}</div>
    </div>
  );
}

// Run an async action, show errors
export function useAction() {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async (fn) => {
    setBusy(true); setError('');
    try { return await fn(); } catch (e) { setError(e.message); return undefined; } finally { setBusy(false); }
  };
  return { error, busy, run, setError };
}

