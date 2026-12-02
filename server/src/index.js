import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { migrate } from './db.js';
import { router as core } from './routes/core.js';
import { router as orders } from './routes/orders.js';
import { router as inst, publicRouter } from './routes/installations.js';
import { router as finance } from './routes/finance.js';

export function createApp() {
  const app = express();
  app.use(cors());
  app.use(express.json({ limit: '2mb' }));
  // order matters: public (token) document downloads, then core (login + global auth), then the rest
  app.use('/api', publicRouter, core, orders, inst, finance);
  app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

  const dist = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');
  if (fs.existsSync(dist)) {
    app.use(express.static(dist));
    app.get('*', (req, res) => res.sendFile(path.join(dist, 'index.html')));
  }
  app.use((err, req, res, next) => {
    console.error(err);
    const status = err.code === '23503' ? 400 : err.status || 500;
    const msg = err.code === '23503' ? 'Referenced record does not exist or is still in use'
      : err.code === '22P02' || err.code === '22007' ? 'Invalid value in one of the fields'
      : err.code === '23514' ? 'Invalid value for a constrained field'
      : err.message;
    res.status(status === 500 && err.code ? 400 : status).json({ error: msg });
  });
  return app;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  for (let i = 1; ; i++) {
    try { await migrate(); break; } catch (e) {
      if (e.code !== 'ECONNREFUSED' && e.name !== 'AggregateError' || i >= 30) throw e;
      console.log(`Waiting for Postgres on :15432 ... (${i}/30). Start it with: npm run db:local`);
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const port = process.env.PORT || 4000;
  createApp().listen(port, () => console.log(`API on http://localhost:${port}`));
}
