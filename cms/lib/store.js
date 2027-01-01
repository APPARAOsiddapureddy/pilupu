// Keeps every record as JSON, so new fields never need a database change. Two homes, one way to use them:
// a SQLite file on this computer, or Postgres online (DATABASE_URL), where several copies of the CMS may run at once.
//   read(fn)   fn sees the newest records
//   write(fn)  fn may change records; all its changes are saved together, or none
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Oops, KINDS } from '../web/core.js';

const maps = () => Object.fromEntries(KINDS.map(k => [k, new Map()]));
const pack = docs => zlib.gzipSync(JSON.stringify(KINDS.flatMap(k => [...docs[k]].map(([i, d]) => [k, i, d]))));
const unpack = z => JSON.parse(zlib.gunzipSync(z)).filter(r => KINDS.includes(r[0]));
const shared = docs => ({ docs, dump: () => pack(docs), empty: () => !docs.meta.size, changed() {} });

export const openStore = (env, dir) => { const url = env.DATABASE_URL || env.POSTGRES_URL; return url ? postgres(url, env) : sqlite(path.join(dir, 'cms.db')) };

async function sqlite(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true }); const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(file), docs = maps(), tries = new Map();
  db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; CREATE TABLE IF NOT EXISTS docs (kind TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID');
  const put = db.prepare('INSERT INTO docs (kind, id, data) VALUES (?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data'), del = db.prepare('DELETE FROM docs WHERE kind = ? AND id = ?');
  for (const r of db.prepare('SELECT kind, id, data FROM docs').iterate()) docs[r.kind]?.set(r.id, JSON.parse(r.data));
  const s = {
    ...shared(docs), kind: 'sqlite', rev: 0,
    persist(kind, id, doc) { s.rev++; doc ? put.run(kind, id, JSON.stringify(doc)) : del.run(kind, id) },
    restore(z) { for (const [k, i, d] of unpack(z)) { docs[k].set(i, d); s.persist(k, i, d) } },
    read: async fn => fn(),
    async write(fn) {
      db.exec('BEGIN');
      try { const r = fn(); db.exec('COMMIT'); return r } catch (e) {
        if (e instanceof Oops) { db.exec('COMMIT'); throw e } // a refused change: whatever was already kept stays the same in memory and on disk
        console.error(e); try { db.exec('ROLLBACK') } catch {} console.error('Could not save. Stopping, so the CMS starts again from the last good copy.'); process.exit(1);
      }
    },
    async allow(key, max, ms) { const now = Date.now(), a = (tries.get(key) || []).filter(t => t > now - ms); if (a.length >= max) return false; a.push(now); tries.set(key, a); if (tries.size > 20000) tries.clear(); return true },
    async forget(key) { tries.delete(key) },
    async close() { db.close() },
  };
  return s;
}

/** Each saved change gets the next number (rev). Before every use, a copy of the CMS asks only for what is newer than it has seen.
 *  cms_pack holds everything in one small compressed row, so a new copy starts fast and a free database stays under its monthly traffic limit. */
async function postgres(url, env) {
  const { default: pg } = await import('pg'), pool = new pg.Pool({ connectionString: url, max: 3, idleTimeoutMillis: 5000, connectionTimeoutMillis: 15000, query_timeout: 30000, keepAlive: true }); pool.on('error', () => {});
  if (env.VERCEL) (await import('@vercel/functions')).attachDatabasePool(pool);
  const docs = maps(), LOCK = 7182635401; let seen = -1, since = 0, made = new Map(), turn = Promise.resolve();
  const one = f => { const r = turn.then(f); turn = r.catch(() => {}); return r }; // one at a time, so memory never mixes two states
  const lost = e => !(e instanceof Oops) && (!e.code || /^(08|57P|E[A-Z]+)/.test(e.code)); // the connection, not the question, was the problem
  async function begin() { for (let i = 0; ; i++) { let c; try { c = await pool.connect(); await c.query('BEGIN'); return c } catch (e) { c?.release(e); if (i || !lost(e)) throw e } } }

  const c = await begin();
  try {
    if (!(await c.query("SELECT to_regclass('cms_tries') AS t")).rows[0].t) {
      await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK]);
      await c.query(`CREATE TABLE IF NOT EXISTS cms_docs (kind text NOT NULL, id text NOT NULL, data text, rev bigint NOT NULL, PRIMARY KEY (kind, id)); CREATE INDEX IF NOT EXISTS cms_docs_rev ON cms_docs (rev);
        CREATE TABLE IF NOT EXISTS cms_pack (id int PRIMARY KEY, rev bigint NOT NULL, data text NOT NULL); CREATE TABLE IF NOT EXISTS cms_tries (key text NOT NULL, at timestamptz NOT NULL DEFAULT now()); CREATE INDEX IF NOT EXISTS cms_tries_key ON cms_tries (key, at)`);
    }
    await c.query('COMMIT'); c.release();
  } catch (e) { c.release(e); throw e }

  async function sync(q) {
    const all = seen < 0, p = all && (await q.query('SELECT rev, data FROM cms_pack WHERE id = 1')).rows[0], from = p ? +p.rev : Math.max(seen, 0);
    const { rows } = await q.query('SELECT kind, id, data, rev FROM cms_docs WHERE rev > $1 ORDER BY rev', [from]); // from here on without a pause, so nobody sees a half-filled memory
    if (all) { for (const m of Object.values(docs)) m.clear(); if (p) for (const [k, i, d] of unpack(Buffer.from(p.data, 'base64'))) docs[k].set(i, d); since = 0; seen = from }
    for (const r of rows) { if (docs[r.kind]) r.data === null ? docs[r.kind].delete(r.id) : docs[r.kind].set(r.id, JSON.parse(r.data)); seen = +r.rev } since += rows.length; if (rows.length || all) s.changed();
  }
  const s = {
    ...shared(docs), kind: 'postgres', get rev() { return seen },
    persist(kind, id, doc) { made.set(kind + ' ' + id, [kind, id, doc ? JSON.stringify(doc) : null]) },
    restore(z) { for (const [k, i, d] of unpack(z)) { docs[k].set(i, d); s.persist(k, i, d) } },
    read: fn => one(async () => { for (let i = 0; ; i++) try { await sync(pool); break } catch (e) { seen = -1; if (i || !lost(e)) throw e } return fn() }),
    write: fn => one(async () => {
      const c = await begin(); let out, no, bad;
      try {
        await c.query('SELECT pg_advisory_xact_lock($1)', [LOCK]); await sync(c); made = new Map(); try { out = fn() } catch (e) { if (!(e instanceof Oops)) throw e; no = e }
        const rows = [...made.values()], rev = seen + 1;
        if (rows.length) {
          await c.query('INSERT INTO cms_docs (kind, id, data, rev) SELECT k, i, d, $4 FROM unnest($1::text[], $2::text[], $3::text[]) AS x (k, i, d) ON CONFLICT (kind, id) DO UPDATE SET data = excluded.data, rev = excluded.rev', [rows.map(r => r[0]), rows.map(r => r[1]), rows.map(r => r[2]), rev]);
          if ((since += rows.length) > 400) { await c.query('INSERT INTO cms_pack (id, rev, data) VALUES (1, $1, $2) ON CONFLICT (id) DO UPDATE SET rev = excluded.rev, data = excluded.data', [rev, pack(docs).toString('base64')]); await c.query('DELETE FROM cms_docs WHERE data IS NULL AND rev < $1', [rev - 1000]); since = 0 }
        }
        await c.query('COMMIT'); if (rows.length) seen = rev;
      } catch (e) { bad = e; seen = -1; await c.query('ROLLBACK').catch(() => {}); throw e } // memory may hold half a change: read everything again next time
      finally { c.release(bad) }
      if (no) throw no; return out;
    }),
    async allow(key, max, ms) {
      if (Math.random() < .01) await pool.query("DELETE FROM cms_tries WHERE at < now() - interval '1 day'");
      return (await pool.query("INSERT INTO cms_tries (key) SELECT $1 WHERE (SELECT count(*) FROM cms_tries WHERE key = $1 AND at > now() - $3 * interval '1 millisecond') < $2", [key, max, ms])).rowCount > 0;
    },
    async forget(key) { await pool.query('DELETE FROM cms_tries WHERE key = $1', [key]) },
    close: () => pool.end(),
  };
  return s;
}
