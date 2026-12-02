import React, { useEffect, useState } from 'react';
import { Ctx, ROLE_LABEL } from './context.js';
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import { api, getToken, setToken } from './api.js';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import { Quotations, QuotationDetail } from './pages/Quotations.jsx';
import { Orders, OrderDetail } from './pages/Orders.jsx';
import { Installations, InstallationDetail } from './pages/Installations.jsx';
import { Invoices, Payments, VendorBills } from './pages/Finance.jsx';
import { Vendors, Customers, Users, Notifications, EmailLog } from './pages/Admin.jsx';

// roles allowed to see each nav item (admin sees everything)
const NAV = [
  ['/', 'Dashboard', null],
  ['/quotations', 'Quotations', null],
  ['/orders', 'Orders', null],
  ['/installations', 'Installations', null],
  ['/invoices', 'Invoices', ['accounts', 'sales', 'operations']],
  ['/payments', 'Payments', ['accounts', 'sales']],
  ['/vendor-bills', 'Vendor Bills', ['accounts', 'operations']],
  ['/vendors', 'Vendors', null],
  ['/customers', 'Customers & Terms', null],
  ['/notifications', 'Notifications', null],
  ['/email-log', 'Email Log', ['accounts']],
  ['/users', 'Users & Settings', []],
];

export default function App() {
  const [me, setMe] = useState(null);
  const [ready, setReady] = useState(!getToken());
  const [unread, setUnread] = useState(0);
  const [open, setOpen] = useState(false);
  const loc = useLocation();
  const nav = useNavigate();

  useEffect(() => {
    if (!getToken()) return;
    api.get('/auth/me').then(setMe).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => {
    setOpen(false);
    if (me) api.get('/notifications').then((n) => setUnread(n.filter((x) => !x.is_read).length)).catch(() => {});
  }, [me, loc.pathname]);

  if (!ready) return null;
  if (!me) return (
    <Routes>
      <Route path="/login" element={<Login onLogin={(u) => { setMe(u); nav('/'); }} />} />
      <Route path="*" element={<Navigate to="/login" />} />
    </Routes>
  );
  const logout = () => { setToken(null); setMe(null); nav('/login'); };
  const visible = NAV.filter(([, , roles]) => me.role === 'admin' || roles === null || roles.includes(me.role));

  return (
    <Ctx.Provider value={me}>
      <div className="layout">
        <div className="topbar"><b>Order Workflow</b><button className="btn ghost sm" onClick={() => setOpen(!open)}>Menu</button></div>
        <nav className={`side ${open ? 'open' : ''}`}>
          <div className="brand">Order Workflow</div>
          {visible.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === '/'} className={({ isActive }) => (isActive ? 'active' : '')}>
              {label}{to === '/notifications' && unread > 0 && <span className="dot">{unread}</span>}
            </NavLink>))}
          <div className="who">{me.name}<br />{ROLE_LABEL[me.role]}<br /><button className="link" onClick={logout}>Sign out</button></div>
        </nav>
        <div className="main">
          <Routes>
            <Route path="/" element={<Dashboard />} />
            <Route path="/quotations" element={<Quotations />} />
            <Route path="/quotations/:id" element={<QuotationDetail />} />
            <Route path="/orders" element={<Orders />} />
            <Route path="/orders/:id" element={<OrderDetail />} />
            <Route path="/installations" element={<Installations />} />
            <Route path="/installations/:id" element={<InstallationDetail />} />
            <Route path="/invoices" element={<Invoices />} />
            <Route path="/payments" element={<Payments />} />
            <Route path="/vendor-bills" element={<VendorBills />} />
            <Route path="/vendors" element={<Vendors />} />
            <Route path="/customers" element={<Customers />} />
            <Route path="/notifications" element={<Notifications onRead={() => setUnread(0)} />} />
            <Route path="/email-log" element={<EmailLog />} />
            <Route path="/users" element={<Users />} />
            <Route path="*" element={<Navigate to="/" />} />
          </Routes>
        </div>
      </div>
    </Ctx.Provider>
  );
}
