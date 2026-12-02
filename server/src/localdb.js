// Starts a local Postgres (no Docker needed) on port 15432 with user/pass/db = icold.
// Usage: npm run db:local   (keep it running, then start the API)
import EmbeddedPostgres from 'embedded-postgres';
import fs from 'fs';
import path from 'path';

const dir = path.resolve(process.cwd(), '.pgdata2');
const fresh = !fs.existsSync(path.join(dir, 'PG_VERSION'));
const pg = new EmbeddedPostgres({ databaseDir: dir, user: 'icold', password: 'icold', port: Number(process.env.PGPORT || 15432), persistent: true });
if (fresh) await pg.initialise();
await pg.start();
try { await pg.createDatabase('icold'); } catch { /* already exists */ }
console.log('Postgres ready: postgres://icold:icold@localhost:' + (process.env.PGPORT || 15432) + '/icold');
process.on('SIGINT', async () => { await pg.stop(); process.exit(0); });
