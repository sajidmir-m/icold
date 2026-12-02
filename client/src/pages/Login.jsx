import React, { useState } from 'react';
import { api, setToken } from '../api.js';
import { Err } from '../components/ui.jsx';

export default function Login({ onLogin }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = async (e) => {
    e.preventDefault();
    try {
      const r = await api.post('/auth/login', { email, password });
      setToken(r.token);
      onLogin(r.user);
    } catch (err) { setError(err.message); }
  };
  return (
    <div className="login">
      <form className="card" onSubmit={submit}>
        <h1 style={{ marginBottom: 14 }}>Order Workflow</h1>
        <Err msg={error} />
        <label className="field"><span>Email</span><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus /></label>
        <label className="field" style={{ marginTop: 10 }}><span>Password</span><input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required /></label>
        <button className="btn" style={{ marginTop: 16, width: '100%' }}>Sign in</button>
        <p className="muted" style={{ fontSize: 12 }}>Demo: admin@example.com, ops@, sales@, install@, accounts@example.com - password123</p>
      </form>
    </div>
  );
}
