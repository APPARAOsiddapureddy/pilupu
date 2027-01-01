// npm test. Uses this computer's disk. TEST_S3_ENDPOINT runs the same tests on an S3-compatible server,
// TEST_DATABASE_URL (an address ending in /, for a user who may create databases) on Postgres.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { start } from '../server.js';

const S3 = process.env.TEST_S3_ENDPOINT, PG = process.env.TEST_DATABASE_URL, dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'pilupu-')), PW = 'test-password-1';
const base = { PORT: 0, ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: PW, API_TOKEN: 'x'.repeat(32), ...(S3 && { S3_ENDPOINT: S3, S3_BUCKET: 'pilupu-test', AWS_REGION: 'ap-south-1' }) };
/** With Postgres, every data folder stands for one database of its own. */
const dbs = new Map(), home = async d => { if (!PG) return { DATA_DIR: d }; if (!dbs.has(d)) { const { default: pg } = await import('pg'), name = 'pilupu_test_' + process.pid + '_' + dbs.size, c = new pg.Client({ connectionString: PG + 'postgres' }); await c.connect(); await c.query(`DROP DATABASE IF EXISTS ${name}`); await c.query(`CREATE DATABASE ${name}`); await c.end(); dbs.set(d, name) } return { DATA_DIR: d, DATABASE_URL: PG + dbs.get(d) } };
async function client(port, email = 'owner@example.com', password = PW) {
  const url = `http://127.0.0.1:${port}`, r = await fetch(url + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) }); assert.equal(r.status, 200); const cookie = r.headers.get('set-cookie').split(';')[0];
  return async (method, p, body, code = 200) => { const x = await fetch(url + '/api/' + p, { method, headers: { cookie, ...(body && { 'Content-Type': 'application/json' }) }, body: body && JSON.stringify(body) }), j = await x.json(); assert.equal(x.status, code, `${method} ${p}: ${JSON.stringify(j).slice(0, 200)}`); return j };
}
const upload = async (api, port, song, bytes = 5000, type = 'audio/mpeg') => { const l = await api('POST', 'upload', { song, type }), u = l.url.startsWith('http') ? l.url : `http://127.0.0.1:${port}${l.url}`, r = await fetch(u, { method: 'PUT', headers: l.headers, body: Buffer.alloc(bytes, 7) }); assert.equal(r.status, 200, await r.text()); return api('POST', 'uploaded', { song, key: l.key, type, bytes, seconds: 29.96, name: 'a.mp3' }) };
if (S3) { const { S3Client, CreateBucketCommand } = await import('@aws-sdk/client-s3'); await new S3Client({ region: 'ap-south-1', endpoint: S3, forcePathStyle: true }).send(new CreateBucketCommand({ Bucket: 'pilupu-test', CreateBucketConfiguration: { LocationConstraint: 'ap-south-1' } })).catch(() => {}) }

test('the whole job: names, upload, publish, request, notify', async t => {
  const d = dir(), s = await start({ ...base, ...await home(d) }), api = await client(s.port), pub = (m, p, b) => fetch(`http://127.0.0.1:${s.port}${p}`, { method: m, headers: { 'Content-Type': 'application/json' }, body: b && JSON.stringify(b) }).then(async r => [r.status, await r.json()]); t.after(() => s.close());
  let sum = await api('GET', 'summary'); assert.deepEqual([sum.names, sum.songs, sum.uploaded], [1500, 3000, 0]);
  await api('POST', 'publish', {}, 400);
  const m = await api('POST', 'match', { files: ['NR TE 001 Lakshmi Garu A.mp3', 'x/NR TE 2000 Hussain Vali Garu B.mp3', 'Laxmi B.mp3', 'unknown.mp3'] }); assert.deepEqual(m.map(x => x && x.name + x.version), ['LakshmiA', 'Hussain ValiB', 'LakshmiB', null]);
  await upload(api, s.port, m[0].id); await upload(api, s.port, m[2].id);
  const l = (await api('GET', 'names?q=laxmi')).rows[0]; assert.equal(l.id, 'N0001'); assert.ok(l.songs.every(x => x.play));
  let p = await api('POST', 'publish', {}); assert.deepEqual([p.names, p.songs], [1, 2]);
  const latest = JSON.parse(await s.storage.get('catalog/latest.json')); let raw = await s.storage.get(`catalog/${latest.version}.json`); if (raw[0] === 0x1f) raw = zlib.gunzipSync(raw); const cat = JSON.parse(raw), n = cat.names[0];
  assert.equal(n.name, 'Lakshmi'); assert.ok(n.spellings.includes('Laxmi')); assert.ok(n.songs[0].main); assert.equal(n.songs[0].files.play.seconds, 30); for (const k of ['notes', 'prompt', 'rights', 'maker_link', 'lyrics', 'name_ok']) assert.ok(!(k in n) && !(k in n.songs[0]), k + ' must stay in the CMS');
  // the same file can be read by a phone, and a second upload gets a new address
  const again = await upload(api, s.port, m[0].id, 6000); assert.notEqual(again.files.play.key, n.songs[0].files.play.key); assert.equal(again.files.play.rev, 2);
  // requests
  let [c1, r1] = await pub('POST', '/v1/requests', { name: 'sumant garu', user: 'u1' }); assert.equal(c1, 200); assert.equal(r1.status, 'waiting'); assert.equal(r1.name, 'Sumant');
  const [, r2] = await pub('POST', '/v1/requests', { name: 'Sumant', user: 'u2', script: 'సుమంత్x', gender: 'male' }); assert.equal(r2.id, r1.id);
  assert.deepEqual((await pub('POST', '/v1/requests', { name: 'LAXMI', user: 'u1' }))[1], { ready: true, name_id: 'N0001' });
  for (const bad of ['5', 'a', '', '<b>1</b>']) assert.equal((await pub('POST', '/v1/requests', { name: bad }))[0], 400);
  for (const x of ['Abcde', 'Fghij']) await pub('POST', '/v1/requests', { name: x, user: 'u1' }); assert.equal((await pub('POST', '/v1/requests', { name: 'Klmno', user: 'u1' }))[0], 429);
  const open = await api('GET', 'requests'), q = open.find(r => r.name === 'Sumant'); assert.equal(q.asks, 2); assert.ok(!('users' in q)); await api('PATCH', 'requests/' + q.id, { status: 'ready' }, 400); await api('PATCH', 'requests/' + q.id, { status: 'closed' }, 400); assert.equal(q.like[0].name, 'Sumanth');
  // Sumant is Sumanth in Telugu: one tap, no new song
  await api('PATCH', 'requests/' + q.id, { script: 'సుమంత్' }); await api('POST', `requests/${q.id}/start`, {}, 409);
  const [, dup] = await pub('POST', '/v1/requests', { name: 'Shwetaa', user: 'u9' }), w = (await api('GET', 'requests')).find(r => r.id === dup.id), sw = w.like[0]; assert.equal(sw.name, 'Swetha'); await api('POST', `requests/${dup.id}/same`, { name_id: sw.id }); assert.ok((await api('GET', 'names/' + sw.id)).spellings.includes('Shwetaa')); await upload(api, s.port, (await api('GET', 'names/' + sw.id)).songs[0].id);
  await api('PATCH', 'requests/' + q.id, { script: 'సుమంత్త' });
  const sn = await api('POST', `requests/${q.id}/start`, {}); assert.equal(sn.name, 'Sumant'); assert.equal(sn.songs.length, 2); const f = await api('POST', 'match', { files: ['Sumant A.mp3', 'Sumant B.mp3'] }); await upload(api, s.port, f[0].id); await upload(api, s.port, f[1].id);
  for (const x of f) await api('PATCH', 'songs/' + x.id, { name_ok: 'yes' });
  p = await api('POST', 'publish', {}); assert.deepEqual(p.ready.sort(), ['Shwetaa', 'Sumant']); assert.equal((await pub('GET', '/v1/requests?ids=' + r1.id))[1][0].status, 'ready');
  sum = await api('GET', 'summary'); assert.equal(sum.changed, 0); assert.equal(sum.live_names, 3);
});

test('mistakes are refused', async t => {
  const s = await start({ ...base, S3_BUCKET: '', ...await home(dir()) }), api = await client(s.port); t.after(() => s.close());
  await api('POST', 'names', { name: 'Laxmi', scripts: { te: 'x' } }, 409); await api('POST', 'names', { name: '1234' }, 400); await api('POST', 'names', { name: 'Newname', status: 'live' }, 400); await api('POST', 'names', { name: 'Newname', gender: 'robot' }, 400); await api('PATCH', 'names/N9999', {}, 404);
  const n = await api('POST', 'names', { name: 'Newname', scripts: { te: 'న్యూనేమ్' } }); assert.equal(n.id, 'N2001'); await api('PATCH', 'names/N2001', { spellings: ['Ramesh'] }, 409);
  const many = await api('POST', 'many', { text: 'Abcxyz, అబ్, female, Abcxyzz|Abxyz\nLakshmi\n\nQqqaaa' }); assert.deepEqual([many.added.length, many.problems.length, many.problems[0].line], [2, 1, 2]);
  await api('PATCH', 'songs/S00001', { version: 'B' }, 409); await api('PATCH', 'songs/S00001', { access: 'paid' }, 400); await api('PATCH', 'songs/S00001', { from: '2027-01-10', until: '2027-01-01' }, 400); await api('PATCH', 'songs/S00001', { maker_link: 'javascript:alert(1)' }, 400);
  await api('PATCH', 'songs/S00002', { main: true }); assert.deepEqual((await api('GET', 'names/N0001')).songs.map(x => x.main), [false, true]);
  await api('POST', 'upload', { song: 'S00001', type: 'text/html' }, 400); await api('POST', 'uploaded', { song: 'S00001', key: 'songs/S00002/play-1-x.mp3', bytes: 1 }, 400);
  // own field, sent to the app
  await api('POST', 'fields', { on: 'song', label: 'Caller tune code', type: 'text', app: true }); await api('POST', 'fields', { on: 'song', label: 'Style', type: 'text' }, 409); const l = await api('PATCH', 'songs/S00001', { extra: { caller_tune_code: '5678' } }); assert.equal(l.extra.caller_tune_code, '5678');
  await upload(api, s.port, 'S00001'); assert.equal((await api('GET', 'catalog')).names[0].songs[0].caller_tune_code, '5678');
  // lists: add yes, remove no
  const langs = (await api('GET', 'start')).lists.langs.items; await api('PUT', 'lists/langs', { items: [...langs, { label: 'Hindi', te: '' }] }); await api('PATCH', 'names/N0001', { scripts: { te: 'లక్ష్మి', hindi: 'लक्ष्मी' } }); await api('PUT', 'lists/langs', { items: [{ id: 'te', label: 'Telugu' }] }, 400);
  await api('PUT', 'settings', { max_open: 0 }, 400);
});

test('who may do what', async t => {
  const d = dir(), s = await start({ ...base, S3_BUCKET: '', ...await home(d) }), url = `http://127.0.0.1:${s.port}`, api = await client(s.port);
  const raw = (p, o = {}) => fetch(url + p, o).then(r => r.status), J = { 'Content-Type': 'application/json' };
  for (const p of ['/api/names', '/api/start', '/api/export', '/api/catalog', '/api/team']) assert.equal(await raw(p), 401); assert.equal(await raw('/files/backups/latest.db.gz'), 404); assert.equal(await raw('/files/..%2f..%2fsecret'), 404); assert.equal(await raw('/..%2fserver.js'), 404); assert.equal(await raw('/%'), 400); assert.equal(await raw('/upload/songs/S00001/play-1-x.mp3?t=9999999999999&s=00', { method: 'PUT', body: 'x' }), 403);
  await api('POST', 'team', { email: 'c@example.com', role: 'checker', password: 'short' }, 400); await api('POST', 'team', { email: 'c@example.com', role: 'checker', password: 'checker-pass-1' }); await api('POST', 'team', { email: 'owner@example.com', role: 'editor' }, 400);
  const ch = await client(s.port, 'c@example.com', 'checker-pass-1'); await ch('PATCH', 'names/N0001', { name: 'X' }, 403); await ch('POST', 'publish', {}, 403); await ch('GET', 'team', undefined, 403); await ch('POST', 'upload', { song: 'S00001', type: 'audio/mpeg' }, 403); const c = await ch('PATCH', 'songs/S00001', { name_ok: 'no', check_note: 'wrong', status: 'live', prompt: 'hacked' }); assert.equal(c.status, 'rejected'); assert.notEqual(c.prompt, 'hacked'); assert.equal(c.checked_by, 'c@example.com');
  assert.equal(await raw('/api/names', { headers: { authorization: 'Bearer ' + 'x'.repeat(32) } }), 200); assert.equal(await raw('/api/team', { headers: { authorization: 'Bearer ' + 'x'.repeat(32) } }), 403); assert.equal(await raw('/api/names', { headers: { authorization: 'Bearer nope' } }), 401);
  assert.equal(await raw('/api/login', { method: 'POST', headers: { ...J, origin: 'https://evil.example' }, body: '{}' }), 403);
  const codes = []; for (let i = 0; i < 8; i++) codes.push(await raw('/api/login', { method: 'POST', headers: J, body: JSON.stringify({ email: 'owner@example.com', password: 'wrong' }) })); assert.equal(codes[0], 401); assert.equal(codes.at(-1), 429);
  if (!PG) assert.ok(!fs.readFileSync(path.join(d, 'cms.db')).includes('checker-pass-1')); await s.close();
  // everything is still there after a restart
  const s2 = await start({ ...base, S3_BUCKET: '', ...await home(d) }); t.after(() => s2.close()); assert.equal(s2.core.songs.get('S00001').name_ok, 'no'); assert.equal(s2.core.names.size, 1500);
});

test('a lost server comes back from its S3 backup', { skip: !S3 }, async () => {
  const s = await start({ ...base, ...await home(dir()) }), api = await client(s.port); await api('PATCH', 'names/N0002', { notes: 'kept' }); await s.close();
  const s2 = await start({ ...base, ...await home(dir()) }); assert.equal(s2.core.names.get('N0002').notes, 'kept'); await s2.close();
});

test('two copies of the CMS share one database', { skip: !PG }, async t => {
  const env = { ...base, S3_BUCKET: '', ...await home(dir()) }, [a, b] = await Promise.all([start(env), start(env)]), A = await client(a.port), B = await client(b.port); t.after(() => Promise.all([a.close(), b.close()])); // both start on an empty database at the same moment
  assert.deepEqual([(await A('GET', 'summary')).names, (await B('GET', 'summary')).names], [1500, 1500]);
  const x = await A('POST', 'names', { name: 'Newname', scripts: { te: 'న్యూనేమ్' } }); await B('POST', 'names', { name: 'newname' }, 409); assert.equal((await B('GET', 'names?q=newname')).rows[0].id, x.id);
  // many changes at once from both: none is lost, no number is used twice
  const word = i => 'Qa' + String(i).replace(/./g, d => 'bcdfghjklm'[d]) + 'a', made = await Promise.all([...Array(60)].map((_, i) => (i % 2 ? A : B)('POST', 'names', { name: word(i + 100) }))); assert.equal(new Set(made.map(n => n.id)).size, 60);
  await Promise.all([...Array(40)].map((_, i) => (i % 2 ? A : B)('PATCH', 'names/' + made[i].id, { notes: 'n' + i }))); for (const c of [A, B]) { const s = await c('GET', 'summary'); assert.equal(s.names, 1561); for (let i = 0; i < 40; i += 7) assert.equal((await c('GET', 'names/' + made[i].id)).notes, 'n' + i) }
  // a refused change leaves nothing behind, and a new copy sees exactly the same
  await A('PATCH', 'names/' + made[0].id, { status: 'live' }, 400); const c = await start(env), C = await client(c.port); assert.deepEqual(await C('GET', 'names/' + made[0].id), await A('GET', 'names/' + made[0].id)); await c.close();
  const out = await A('POST', 'logout', {}); await A('GET', 'names', undefined, 401); await B('GET', 'names');
});

test('on Vercel: pages open without a database, and every missing piece is named', async t => {
  const { create } = await import('../lib/cms.js'), http = await import('node:http'), up = async env => { const c = create({ VERCEL: '1', ...env }), s = http.createServer(c.handle); await new Promise(r => s.listen(0, '127.0.0.1', r)); t.after(async () => { s.closeAllConnections(); s.close(); await c.close() }); return s.address().port };
  const J = { 'Content-Type': 'application/json' }, sign = p => fetch(`http://127.0.0.1:${p}/api/login`, { method: 'POST', headers: J, body: JSON.stringify({ email: 'owner@example.com', password: PW }) }).then(async r => [r.status, (await r.json()).error || '', r.headers.get('set-cookie') || '']);
  const p = await up({}); for (const f of ['/', '/app.js', '/core.js', '/health']) assert.equal((await fetch(`http://127.0.0.1:${p}${f}`)).status, 200, f); for (const f of ['/seed.json', '/server.js', '/lib/auth.js', '/.env', '/upload/songs/x']) assert.equal((await fetch(`http://127.0.0.1:${p}${f}`)).status, 404, f);
  let r = await sign(p); assert.equal(r[0], 503); assert.match(r[1], /database/); if (!PG) return;
  const { DATABASE_URL } = await home(dir()); r = await sign(await up({ DATABASE_URL })); assert.equal(r[0], 503); assert.match(r[1], /ADMIN_EMAIL/);
  const q = await up({ DATABASE_URL, ADMIN_EMAIL: 'owner@example.com', ADMIN_PASSWORD: PW }), api = await client(q); assert.equal((await api('GET', 'start')).storage.kind, 'none'); await api('POST', 'upload', { song: 'S00001', type: 'audio/mpeg' }, 503); assert.equal((await api('POST', 'storage/test', {})).steps[0].ok, false);
  const s = await fetch(`http://127.0.0.1:${q}/api/login`, { method: 'POST', headers: { ...J, 'x-forwarded-proto': 'https' }, body: JSON.stringify({ email: 'owner@example.com', password: PW }) }); assert.match(s.headers.get('set-cookie'), /Secure/);
});

test('songs go to our bucket, even when Neon adds its own storage settings on Vercel', async t => {
  const names = ['AWS_ENDPOINT_URL_S3', 'AWS_REGION'], old = names.map(n => process.env[n]); t.after(() => names.forEach((n, i) => old[i] === undefined ? delete process.env[n] : process.env[n] = old[i])); process.env.AWS_ENDPOINT_URL_S3 = 'https://other.example'; process.env.AWS_REGION = 'us-east-1';
  const { openStorage } = await import('../lib/storage.js'), code = 'PILUPU1-' + Buffer.from(['pilupu-songs-1', 'ap-south-1', 'A'.repeat(20), 's'.repeat(40)].join('\n')).toString('base64'), s = await openStorage({ VERCEL: '1', S3_CODE: code }, '', ''), link = await s.uploadLink('songs/a.mp3', 'audio/mpeg');
  assert.match(JSON.stringify(link), /https:\/\/pilupu-songs-1\.s3\.ap-south-1\.amazonaws\.com\/songs\/a\.mp3/); assert.equal(s.base, 'https://pilupu-songs-1.s3.ap-south-1.amazonaws.com');
});

test('assets: one public folder, signed upload links, nothing overwritten', async t => {
  const s = await start({ ...base, ...await home(dir()) }), api = await client(s.port); t.after(() => s.close());
  const put = async (name, type, bytes) => { const l = await api('POST', 'assets/upload', { name, type, bytes }); assert.match(l.key, /^assets\/[a-z0-9]+-[a-z0-9]{6}-[a-z0-9-]+\.[a-z0-9]+$/); const u = l.url.startsWith('http') ? l.url : `http://127.0.0.1:${s.port}${l.url}`, r = await fetch(u, { method: 'PUT', headers: l.headers, body: Buffer.alloc(bytes, 1) }); assert.equal(r.status, 200); return [l, await api('POST', 'assets/uploaded', { key: l.key, name, type, bytes })] };
  const [l1, a1] = await put('Home Banner (1).PNG', 'image/png', 3000), [, a2] = await put('Home Banner (1).PNG', 'image/png', 4000);
  assert.ok(a1.key.endsWith('-home-banner-1.png')); assert.notEqual(a1.key, a2.key); assert.equal(a1.bytes, 3000);
  const got = await api('GET', 'assets'); assert.equal(got.folder, 'assets'); assert.deepEqual(got.items.map(x => x.id), [a2.id, a1.id]);
  const f = await fetch(`http://127.0.0.1:${s.port}` + (got.items[1].url.startsWith('http') ? new URL(got.items[1].url).pathname : got.items[1].url)); if (!S3) { assert.equal(f.status, 200); assert.equal((await f.arrayBuffer()).byteLength, 3000) }
  // refused: wrong type, too big, empty, a key outside the folder, a file that never arrived, a size that does not match
  await api('POST', 'assets/upload', { name: 'x.html', type: 'text/html', bytes: 10 }, 400); await api('POST', 'assets/upload', { name: 'x.svg', type: 'image/svg+xml', bytes: 10 }, 400);
  await api('POST', 'assets/upload', { name: 'big.mp4', type: 'video/mp4', bytes: 60e6 }, 400); await api('POST', 'assets/upload', { name: 'e.png', type: 'image/png', bytes: 0 }, 400);
  await api('POST', 'assets/uploaded', { key: 'songs/S00001/play-1-x.mp3', bytes: 1 }, 400); await api('POST', 'assets/uploaded', { key: 'assets/../backups/latest.json.gz' }, 400);
  const l3 = await api('POST', 'assets/upload', { name: 'never.png', type: 'image/png', bytes: 10 }); await api('POST', 'assets/uploaded', { key: l3.key, bytes: 10 }, 400);
  await api('POST', 'assets/uploaded', { key: l1.key, name: 'x', type: 'image/png', bytes: 999 }, 400);
  // delete removes the record and the file
  await api('POST', 'assets/delete', { id: a1.id }); assert.deepEqual((await api('GET', 'assets')).items.map(x => x.id), [a2.id]); assert.equal(await s.storage.size(a1.key), null); await api('POST', 'assets/delete', { id: a1.id }, 404);
});

test('S3 never borrows keys from ~/.aws', async () => {
  const { openStorage } = await import('../lib/storage.js');
  await assert.rejects(openStorage({ S3_BUCKET: 'my-bucket', AWS_REGION: 'ap-south-1' }, dir(), 'x'), /never borrows keys/);
  const s = await openStorage({ S3_BUCKET: 'my-bucket', AWS_REGION: 'ap-south-1', AWS_ACCESS_KEY_ID: 'AKIAEXAMPLEEXAMPLE12', AWS_SECRET_ACCESS_KEY: 'x'.repeat(40) }, dir(), 'x'); assert.equal(s.kind, 's3');
  const l = await s.uploadLink('assets/abc-123456-x.png', 'image/png'); assert.match(l.url, /^https:\/\/my-bucket\.s3\.ap-south-1\.amazonaws\.com\/assets\/abc-123456-x\.png\?.*X-Amz-Credential=AKIAEXAMPLEEXAMPLE12.*X-Amz-Expires=3600/); assert.match(l.url, /X-Amz-SignedHeaders=content-type%3Bhost|X-Amz-SignedHeaders=content-type;host/);
});

test('on Vercel the S3_* keys open our bucket, and the AWS_* keys that Neon adds are never used for it', async () => {
  const { openStorage } = await import('../lib/storage.js'), neon = { VERCEL: '1', DATABASE_URL: 'x', AWS_ENDPOINT_URL_S3: 'https://neon.example', AWS_REGION: 'ap-southeast-1', AWS_ACCESS_KEY_ID: 'NEONKEYNEONKEY00000', AWS_SECRET_ACCESS_KEY: 'n'.repeat(40) };
  await assert.rejects(openStorage({ ...neon, S3_BUCKET: 'my-bucket' }, '', ''), /S3_ACCESS_KEY_ID/);
  const s = await openStorage({ ...neon, S3_BUCKET: 'my-bucket', S3_REGION: 'ap-south-1', S3_ACCESS_KEY_ID: 'OURKEYOURKEY00000000', S3_SECRET_ACCESS_KEY: 'o'.repeat(40) }, '', ''), l = await s.uploadLink('assets/abc-123456-x.png', 'image/png');
  assert.match(l.url, /^https:\/\/my-bucket\.s3\.ap-south-1\.amazonaws\.com\/assets\//); assert.match(l.url, /X-Amz-Credential=OURKEYOURKEY00000000/); assert.equal((await openStorage(neon, '', '')).kind, 'none');
});
