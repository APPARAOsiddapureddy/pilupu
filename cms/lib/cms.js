// The Pilupu CMS as one request handler. server.js runs it on a computer, api/index.js runs it on Vercel.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Core, Oops, route, ASSET_DIR, ASSET_MAX } from '../web/core.js';
import { openStore } from './store.js';
import { openStorage } from './storage.js';
import { openAuth } from './auth.js';

const HERE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..'), WEB = path.join(HERE, 'web');
const MIME = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', css: 'text/css; charset=utf-8', json: 'application/json; charset=utf-8', woff2: 'font/woff2', mp3: 'audio/mpeg', m4r: 'audio/mp4', m4a: 'audio/mp4', wav: 'audio/wav', ogg: 'audio/ogg', jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf', txt: 'text/plain; charset=utf-8' };

export function create(env = process.env) {
  const online = !!env.VERCEL, dir = path.resolve(env.DATA_DIR || path.join(HERE, 'data')), prefix = 'backups/'; let storage, store, core, auth, saved = 0, paused = '', busy = Promise.resolve(), opening;
  const openFiles = async () => { if (storage) return; let secret = ''; if (!online) { fs.mkdirSync(dir, { recursive: true }); const f = path.join(dir, 'secret'); if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 }); secret = fs.readFileSync(f, 'utf8') } storage = await openStorage(env, dir, secret) };
  /** Opens the database once; the pages themselves do not wait for it. After a failure the next request tries again. */
  const ready = () => opening ||= open().catch(e => { opening = null; throw e });
  async function open() {
    await openFiles(); if (online && !env.DATABASE_URL && !env.POSTGRES_URL) throw new Oops('No database yet. In Vercel, open Storage, add a Postgres database to this project, and deploy again.', 503);
    const s = await openStore(env, dir), c = new Core(s.docs, (k, i, d) => s.persist(k, i, d)), a = openAuth(c, env); s.changed = () => c.reindex();
    try {
      let old = null; if (await s.read(s.empty) && storage.kind === 's3') try { old = await storage.get(prefix + 'latest.json.gz') } catch (e) { if (s.kind === 'postgres') throw new Oops(`S3 did not answer (${e.name}), so the CMS cannot look for an old backup. Correct the S3 settings and deploy again.`, 503); paused = `${e.name}: ${e.message}`; console.error('Could not look for an S3 backup, so backups are off until the CMS is restarted.', paused) } // a CMS that could not look for its old backup must never overwrite it
      await s.write(() => {
        if (s.empty() && old) { s.restore(old); c.reindex(); console.log('Restored the CMS from its S3 backup.') } c.setup();
        const f = path.join(HERE, 'seed/seed.json'); if (!c.names.size && fs.existsSync(f)) console.log(`Added ${c.seed(JSON.parse(fs.readFileSync(f, 'utf8')))} names.`);
        if (!a.setup()) throw new Oops('Nobody can sign in yet. Set ADMIN_EMAIL and ADMIN_PASSWORD, then start again.', 503);
      });
    } catch (e) { await s.close().catch(() => {}); throw e }
    store = s; core = c; auth = a; saved = s.rev;
  }

  const backup = () => busy = busy.catch(() => {}).then(async () => { if (storage.kind !== 's3') return; if (paused) throw new Error('backups are off, ' + paused); if (saved === store.rev) return; const n = store.rev, z = store.dump(); await storage.put(prefix + 'latest.json.gz', z, 'application/gzip', { cache: 'no-store' }); await storage.put(`${prefix}${new Date().toISOString().slice(0, 10)}.json.gz`, z, 'application/gzip', { cache: 'no-store' }); saved = n });

  /** Writes the catalog the app reads: one new file, then latest.json that points to it. */
  async function publish(who) {
    const c = await store.read(() => core.catalog()); if (!c.counts.songs) throw new Oops('Nothing to publish yet: no live name has an uploaded song.');
    c.files_url = storage.base; const text = JSON.stringify(c), version = `${new Date(c.made_at).toISOString().replace(/\D/g, '').slice(0, 14)}-${crypto.createHash('sha256').update(text).digest('hex').slice(0, 6)}`;
    await storage.put(`catalog/${version}.json`, zipped(text), 'application/json; charset=utf-8', storage.kind === 's3' ? { encoding: 'gzip' } : {});
    await storage.put('catalog/latest.json', JSON.stringify({ format: 1, version, url: storage.url(`catalog/${version}.json`), made_at: c.made_at, ...c.counts, min_version: c.settings.min_version }), 'application/json; charset=utf-8', { cache: 'public, max-age=60' });
    const done = await store.write(() => core.published(c, version, who)); await backup().catch(e => console.error('Backup failed:', e.message)); return { ...c.counts, version, ready: done };
  }
  const zipped = t => storage.kind === 's3' ? zlib.gzipSync(t) : Buffer.from(t);

  /** Tells whoever connects S3 exactly which part works. The browser half of the test runs in the CMS page. */
  async function testStorage() {
    if (storage.kind === 'none') return [{ name: 'S3 is connected', ok: false, why: 'This CMS has no S3 settings yet.', help: 'Run aws/setup.sh in AWS CloudShell, add the line it prints in Vercel as S3_CODE, and deploy again.' }];
    const key = 'catalog/connection-test.txt', text = `ok ${Date.now()}`, steps = [], step = async (name, fn, help) => { try { await fn(); steps.push({ name, ok: true }) } catch (e) { steps.push({ name, ok: false, why: `${e.name === 'Error' ? '' : e.name + ': '}${e.message}`, help }) } };
    await step('The CMS can save a file', () => storage.put(key, Buffer.from(text), 'text/plain', { cache: 'no-store' }), 'Check the bucket name, the region and the access policy (aws/iam-policy.json).');
    if (steps[0].ok) {
      await step('Phones can read it', async () => { if (storage.kind === 'disk') return; const r = await fetch(storage.url(key), { cache: 'no-store' }); if (!r.ok) throw new Error(`${storage.url(key)} answered ${r.status}`); if (await r.text() !== text) throw new Error('an old copy came back') }, 'Add aws/bucket-policy.json, or set PUBLIC_FILES_URL to the CloudFront address.');
      await step('Anyone can open files in assets/', async () => { if (storage.kind === 'disk') return; const k = ASSET_DIR + '/connection-test.txt'; await storage.put(k, Buffer.from(text), 'text/plain', { cache: 'no-store' }); const r = await fetch(storage.url(k), { cache: 'no-store' }); await storage.remove(k); if (!r.ok) throw new Error(`${storage.url(k)} answered ${r.status}`) }, 'Add assets/* to the bucket policy (aws/bucket-policy.json) and to the key\u2019s policy (aws/iam-policy.json).');
      if (storage.kind === 's3') await step('Backups stay private', async () => { await storage.put(prefix + 'privacy-test.txt', Buffer.from('x'), 'text/plain', { cache: 'no-store' }); const r = await fetch(storage.url(prefix + 'privacy-test.txt'), { cache: 'no-store' }); await storage.remove(prefix + 'privacy-test.txt'); if (r.ok) throw new Error('anyone can read the backups folder, which holds the team’s sign-in data') }, 'Only songs/* and catalog/* may be public. Use aws/bucket-policy.json as it is.');
      await step('Backups work', async () => { if (storage.kind === 'disk') return; await store.write(() => core.log_('CMS', 'Tested the storage')); await backup() }, 'Start the CMS again. It looks for its old backup first, then makes new ones.');
      await storage.remove(key).catch(() => {}); setTimeout(() => storage.remove('catalog/browser-test.txt').catch(() => {}), 60000).unref();
    }
    return steps;
  }

  const slow = async (key, max, minutes, why) => { if (!await store.allow(key, max, minutes * 6e4)) throw new Oops(why, 429) };
  const read = (req, max = 2e6) => new Promise((ok, no) => { if (req.readableEnded) { const b = req.body; return b && typeof b === 'object' && !Buffer.isBuffer(b) ? ok(b) : no(new Oops('Not readable.')) } let n = 0; const b = []; req.on('data', c => { n += c.length; if (n > max) { no(new Oops('Too much data.', 413)); req.destroy() } else b.push(c) }); req.on('end', () => { try { const v = b.length ? JSON.parse(Buffer.concat(b)) : {}; if (v === null || typeof v !== 'object') throw 0; ok(v) } catch { no(new Oops('Not readable.')) } }); req.on('error', no) });
  const csp = () => { const media = ["'self'", 'blob:', ...storage.origins].join(' '); return `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src ${media} data:; media-src ${media}; connect-src ${["'self'", ...storage.origins].join(' ')}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'` };

  async function handle(req, res) {
    let u; try { u = new URL(req.url, 'http://x') } catch { res.writeHead(400); return res.end() }
    const proxy = online || env.TRUST_PROXY, ip = (proxy && String(req.headers['x-forwarded-for'] || '').split(',').pop().trim()) || req.socket.remoteAddress, https = proxy && req.headers['x-forwarded-proto'] === 'https';
    const send = (code, body, h = {}) => { const j = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body ?? null)), z = !online && j.length > 2000 && /gzip/.test(req.headers['accept-encoding'] || '') && !h['Content-Encoding']; res.writeHead(code, { 'Content-Type': MIME.json, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', ...(https && { 'Strict-Transport-Security': 'max-age=31536000' }), ...(z && { 'Content-Encoding': 'gzip' }), ...h }); res.end(z ? zlib.gzipSync(j) : j) };
    try {
      const p = decodeURIComponent(u.pathname); await openFiles();
      /* for the phone app: no sign-in */
      if (p === '/v1/requests' && req.method === 'POST') { const b = await read(req, 4000); await ready(); await slow('ask ' + ip, 30, 60, 'Too many requests. Try again later.'); return send(200, await store.write(() => core.ask({ name: String(b.name || ''), script: String(b.script || ''), gender: b.gender, use: b.use, lang: b.lang, user: b.user, app: b.app }))) }
      if (p === '/v1/requests' && req.method === 'GET') { const ids = (u.searchParams.get('ids') || '').split(','); await ready(); return send(200, await store.read(() => core.myRequests(ids))) }
      if (p === '/health') return send(200, { ok: true, storage: storage.kind });
      if (p.startsWith('/upload/') && storage.kind === 'disk' && req.method === 'PUT') return send(await storage.receive(p.slice(8), u.searchParams, req) ? 200 : 403, {});
      if (p.startsWith('/files/') && storage.kind === 'disk') { if (!/^\/files\/(songs|catalog|assets)\//.test(p)) return send(404, {}); return file(req, res, storage.path(p.slice(7))) }

      if (p.startsWith('/api/')) {
        const bearer = /^Bearer (.+)$/.exec(req.headers.authorization || '')?.[1], token = bearer || /(?:^|; )pilupu=([a-f0-9]+)/.exec(req.headers.cookie || '')?.[1], cookie = (t, age) => ({ 'Set-Cookie': `pilupu=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${age}${https ? '; Secure' : ''}` });
        if (req.method !== 'GET' && !bearer) { const o = req.headers.origin; if (o && new URL(o).host !== req.headers.host) throw new Oops('Wrong site.', 403); if (!/^application\/json/.test(req.headers['content-type'] || '')) throw new Oops('Not readable.', 415) }
        if (p === '/api/login') { const b = await read(req, 4000), key = `login ${ip} ${String(b.email || '').trim().toLowerCase().slice(0, 200)}`, why = 'Too many tries. Wait 15 minutes.'; await ready(); await slow('login ' + ip, 30, 15, why); await slow(key, 6, 15, why); const e = await store.read(() => auth.knows(b.email, b.password)), r = await store.write(() => auth.open(e)); await store.forget(key); return send(200, { email: r.email, role: r.role }, cookie(r.token, 604800)) }
        if (!token) throw new Oops('Please sign in.', 401); await ready(); const who = await store.read(() => auth.who(token)); if (!who) throw new Oops('Please sign in.', 401); const owner = () => { if (who.role !== 'owner') throw new Oops('Only an owner can do this.', 403) }, editor = () => { if (who.role === 'checker') throw new Oops('Your role cannot do this.', 403) };
        const body = req.method === 'GET' ? {} : await read(req);
        switch (`${req.method} ${p}`) {
          case 'POST /api/logout': await store.write(() => auth.logout(token)); return send(200, {}, cookie('', 0));
          case 'GET /api/team': owner(); return send(200, auth.list());
          case 'POST /api/team': owner(); return send(200, await store.write(() => { auth.save(body, who.email); return auth.list() }));
          case 'GET /api/storage': return send(200, { kind: storage.kind, bucket: storage.bucket, region: storage.region, base: storage.base, latest: storage.url('catalog/latest.json') });
          case 'POST /api/storage/test': owner(); return send(200, { steps: await testStorage(), ...(storage.kind !== 'none' && { link: await storage.uploadLink('catalog/browser-test.txt', 'text/plain') }) });
          case 'POST /api/upload': { editor(); const key = core.fileKey(body.song, body.purpose || 'play', body.type); return send(200, { key, ...(await storage.uploadLink(key, body.type)) }) }
          case 'POST /api/uploaded': { editor(); const bytes = await storage.size(body.key); if (!bytes) throw new Oops('The file did not arrive. Try again.'); if (body.bytes && bytes !== body.bytes) throw new Oops('Only part of the file arrived. Try again.'); return send(200, await store.write(() => core.attach(body.song, body.purpose || 'play', { ...body, bytes }, who.email))) }
          /* assets: any picture or file for the app, in one public folder. The browser sends the file straight to S3 with a one-hour signed link. */
          case 'GET /api/assets': return send(200, { folder: ASSET_DIR, max: ASSET_MAX, base: storage.base, items: await store.read(() => core.listAssets()).then(a => a.map(x => ({ ...x, url: storage.url(x.key) }))) });
          case 'POST /api/assets/upload': { editor(); const bytes = +body.bytes, key = core.assetKey(body.name, body.type, bytes); return send(200, { key, url_public: storage.url(key), ...(await storage.uploadLink(key, body.type)) }) }
          case 'POST /api/assets/uploaded': {
            editor(); core.assetId(body.key); const bytes = await storage.size(body.key); if (!bytes) throw new Oops('The file did not arrive. Try again.');
            if (bytes > ASSET_MAX) { await storage.remove(body.key).catch(() => {}); throw new Oops(`A file can be at most ${ASSET_MAX / 1e6} MB.`) } if (body.bytes && bytes !== +body.bytes) throw new Oops('Only part of the file arrived. Try again.');
            const a = await store.write(() => core.addAsset({ ...body, bytes }, who.email)); return send(200, { ...a, url: storage.url(a.key) });
          }
          case 'POST /api/assets/delete': { editor(); const a = await store.write(() => core.removeAsset(String(body.id || ''), who.email)); await storage.remove(a.key).catch(e => console.error('Could not delete', a.key, e.message)); return send(200, { id: a.id }) }
          case 'POST /api/publish': editor(); return send(200, await publish(who.email));
          case 'GET /api/export': return send(200, Buffer.from('\ufeff' + csv(core)), { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': 'attachment; filename="pilupu-names.csv"' });
        }
        const out = await store[req.method === 'GET' ? 'read' : 'write'](() => route(core, req.method, req.url, body, who)); if (out === undefined) throw new Oops('Not found.', 404);
        if (req.method === 'GET' && u.pathname === '/api/start') out.storage = { kind: storage.kind, base: storage.base }; return send(200, out);
      }
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(405, {});
      const f = path.join(WEB, p === '/' ? 'index.html' : p); if (!f.startsWith(WEB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return send(404, { error: 'Not found.' });
      return send(200, fs.readFileSync(f), { 'Content-Type': MIME[f.split('.').pop()] || MIME.txt, 'Cache-Control': f.endsWith('woff2') ? 'public, max-age=86400' : online ? 'public, max-age=0, s-maxage=86400, must-revalidate' : 'no-cache', 'Content-Security-Policy': csp(), 'X-Frame-Options': 'DENY' });
    } catch (e) { if (res.headersSent) return res.destroy(); if (e instanceof Oops || e instanceof URIError || e instanceof TypeError && e.code === 'ERR_INVALID_URL') return send(e.code > 0 ? e.code : 400, { error: e.message }); console.error(e); send(500, { error: storage?.kind === 's3' && e.$metadata ? `S3: ${e.name}` : !store ? 'The database does not answer. Try again in a minute.' : 'Something went wrong on the server.' }) }
  }
  return { handle, ready, backup, get core() { return core }, get storage() { return storage }, async close() { await backup().catch(() => {}); await store?.close() } };
}

function file(req, res, f) {
  if (!fs.existsSync(f)) { res.writeHead(404); return res.end() } const size = fs.statSync(f).size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || ''), type = MIME[f.split('.').pop()] || 'application/octet-stream';
  if (!m) { res.writeHead(200, { 'Content-Type': type, 'Content-Length': size, 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff', 'Access-Control-Allow-Origin': '*' }); return fs.createReadStream(f).pipe(res) }
  const a = m[1] ? +m[1] : Math.max(0, size - +m[2]), b = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1; if (a > b) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end() }
  res.writeHead(206, { 'Content-Type': type, 'Content-Length': b - a + 1, 'Content-Range': `bytes ${a}-${b}/${size}`, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' }); fs.createReadStream(f, { start: a, end: b }).pipe(res);
}
/** A leading = + - @ would run as a formula in a spreadsheet, so it gets a quote mark in front. */
function csv(core) {
  const q = v => { v = String(v ?? ''); if (/^[=+\-@\t]/.test(v)) v = "'" + v; return `"${v.replace(/"/g, '""')}"` }, out = [['ID', 'Name', 'Telugu', 'Gender', 'Status', 'Groups', 'Other spellings', 'Song ID', 'Used as', 'Version', 'Song status', 'Style', 'Singer', 'Seconds', 'File', 'Uploaded', 'Name sung correctly', 'Rights', 'Song link']];
  for (const n of core.names.values()) for (const s of core.songsOf(n.id)) out.push([n.id, n.name, n.scripts.te, n.gender, n.status, n.groups.join(' | '), n.spellings.join(' | '), s.id, s.use, s.version, s.status, s.style, s.voice, s.seconds, s.file_name, s.files.play ? 'Yes' : 'No', s.name_ok, s.rights, s.maker_link]); return out.map(r => r.map(q).join(',')).join('\r\n');
}
