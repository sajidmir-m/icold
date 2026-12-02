import React from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { Card, Err, Page, Stats, Table, useLoad } from '../components/ui.jsx';
import { useMe } from '../context.js';

export default function Dashboard() {
  const me = useMe();
  const nav = useNavigate();
  const [d, , error] = useLoad(() => api.get('/dashboard'));
  if (!d) return <Page title="Dashboard"><Err msg={error} /></Page>;
  const instNav = { Pending: 'Pending', 'In Process': 'In Process', Completed: 'Complete', 'On Hold': 'On Hold' };
  return (
    <Page title={`Welcome, ${me.name}`}>
      {d.management && <Card title="Management"><Stats data={d.management} /></Card>}
      {d.operations && (
        <Card title="Operations">
          <Stats data={d.operations} />
          <h3>Factory-wise production</h3>
          <Table rows={d.factory_wise} cols={[{ h: 'Factory', k: 'factory' }, { h: 'Orders', k: 'orders' }, { h: 'In progress', k: 'in_progress' }, { h: 'Completed', k: 'completed' }]} />
        </Card>)}
      {d.installation && (
        <Card title="Installations">
          <Stats data={d.installation} onClick={(k) => nav(k === 'Missing Documents' ? '/installations?missing_docs=true' : instNav[k] ? `/installations?status=${instNav[k]}` : '/installations')} />
          <div className="grid two">
            <div><h3>Brand-wise</h3>
              <Table rows={d.brand_wise} cols={[{ h: 'Brand', k: 'brand' }, { h: 'Total', k: 'total' }, { h: 'Pending', k: 'pending' }, { h: 'In process', k: 'in_process' }, { h: 'Complete', k: 'complete' }, { h: 'On hold', k: 'on_hold' }]} /></div>
            <div><h3>Vendor-wise assignments</h3>
              <Table rows={d.vendor_wise} cols={[{ h: 'Vendor', k: 'vendor' }, { h: 'Sites', k: 'sites' }, { h: 'Complete', k: 'complete' }]} /></div>
          </div>
        </Card>)}
      {d.accounts && <Card title="Accounts"><Stats data={d.accounts} /></Card>}
      {!Object.keys(d).length && <p className="muted">No dashboard widgets for your role. Use the menu to continue.</p>}
    </Page>
  );
}
