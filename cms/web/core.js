// The CMS itself: names, songs, requests, lists, settings and the app catalog. No network or disk here,
// so the same code runs on the server (server.js) and in the browser preview (preview.js).
import { SCHEMA, FILES, LISTS, APP, MESSAGES } from './schema.js';

export class Oops extends Error { constructor(m, code = 400) { super(m); this.code = code } }
export const KINDS = ['names', 'songs', 'requests', 'lists', 'fields', 'settings', 'users', 'log', 'meta', 'assets'];
/** Pictures and other files for the app. They all go in one public folder; each type maps to the ending its file gets. */
export const ASSET_DIR = 'assets', ASSET_MAX = 50e6, ASSET_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif', 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/mp4': 'm4a', 'audio/ogg': 'ogg', 'video/mp4': 'mp4', 'video/webm': 'webm', 'application/pdf': 'pdf' };
const HOUR = 36e5;

/* ---------- comparing names: the app uses the same rules ---------- */
export const latin = s => String(s || '').toLowerCase().normalize('NFC').replace(/[^\p{L}\p{M}\u200c\u200d ]/gu, ' ').replace(/[\u200c\u200d]/g, '').replace(/\s+/g, ' ').trim();
export const clean = s => latin(s).split(' ').filter(w => w && w !== 'garu' && w !== 'గారు' && w !== 'గారూ' && (w.length > 1 || !/[a-z]/.test(w))).join(' ');
/** How a name sounds: Sumant and Sumanth, Shweta and Swetha come out the same. */
export const near = s => clean(s).replace(/ /g, '').replace(/aa+/g, 'a').replace(/ee+|ea/g, 'i').replace(/oo+/g, 'u').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/([tdbkgpjcs])h/g, '$1').replace(/z/g, 'j').replace(/ou|au/g, 'o').replace(/e/g, 'i').replace(/([a-z])\1+/g, '$1').replace(/h$/, '');
const isName = s => { const c = clean(s); return !/\d/.test(s) && [...c.replace(/ /g, '')].length > 1 && c.length <= 40 && c.split(' ').length <= 4 };
const nice = s => clean(s).split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
const today = t => { const d = new Date(t + 5.5 * HOUR); return d.toISOString().slice(0, 10) }; // India date

export class Core {
  /** docs: {names: Map, ...}. persist(kind, id, doc) is called for every change; doc null means deleted. */
  constructor(docs, persist, clock = Date.now) {
    this.persist = persist; this.now = clock; for (const k of KINDS) this[k] = docs[k] || new Map();
    this.reindex();
  }
  /** Needed after records changed from outside, such as by another copy of the CMS. */
  reindex() {
    this.byName = new Map(); this.byFile = new Map(); this.words = new Map();
    for (const s of this.songs.values()) this.#indexSong(s); for (const n of this.names.values()) this.#indexName(n);
  }
  #put(kind, id, doc) { this[kind].set(id, doc); this.persist(kind, id, doc); return doc }
  /** Lists and settings for an empty CMS. */
  setup() {
    if (this.meta.has('setup')) return;
    for (const [k, [label, items]] of Object.entries(LISTS)) if (!this.lists.has(k)) this.#put('lists', k, { label, items: items.map(([id, label, te]) => ({ id, label, te, on: true })) });
    this.#put('settings', 'app', { ...Object.fromEntries(APP.map(a => [a[0], a[3]])), messages: Object.fromEntries(MESSAGES.map(m => [m[0], { te: m[2], en: m[3], on: true }])) });
    this.#put('meta', 'setup', { at: this.now(), schema: 1 });
  }
  /** Fills an empty CMS with the first names and their songs. */
  seed(rows) {
    if (this.names.size) return 0; const t = this.now(); let sn = 0;
    for (const r of rows) {
      const id = 'N' + String(r.no).padStart(4, '0'), who = { by: 'starter list', at: t };
      const n = { id, name: r.name, scripts: { te: r.te }, spellings: r.spellings, say: '', type: 'first', gender: r.gender, status: 'live', featured: r.rank <= 10, rank: r.rank, groups: [r.group], regions: r.regions, source: 'starter', notes: '', extra: {}, created: who, updated: who };
      this.#put('names', id, n); this.#indexName(n);
      r.songs.forEach(([version, sec, file, link, off]) => {
        const s = { id: 'S' + String(++sn).padStart(5, '0'), name_id: id, version, main: version === 'A', use: 'ringtone', lang: 'te', style: r.style, voice: r.voice, address: 'garu', occasion: 'everyday', energy: r.energy, title: '', theme: r.theme, lyrics: r.lyrics, lyrics_roman: r.roman,
          status: off ? 'check' : 'live', access: 'free', product: '', from: '', until: '', name_ok: 'no_check', check_note: off, checked_by: '', checked_at: '', maker: 'suno', maker_model: r.model, maker_account: '', maker_link: link, prompt: r.prompt, made_at: '', rights: 'open', rights_note: '', credit: '', file_name: file, seconds: sec, notes: '', files: {}, extra: {}, created: who, updated: who };
        this.#put('songs', s.id, s); this.#indexSong(s);
      });
    }
    return rows.length;
  }

  #indexSong(s) { if (!this.byName.has(s.name_id)) this.byName.set(s.name_id, new Set()); this.byName.get(s.name_id).add(s.id); if (s.file_name) this.byFile.set(s.file_name.toLowerCase(), s.id) }
  #terms(n) { return [n.name, ...Object.values(n.scripts || {}), ...(n.spellings || [])].map(clean).filter(Boolean) }
  #indexName(n) { for (const w of this.#terms(n)) if (!this.words.has(w)) this.words.set(w, n.id) }
  #reindexName(old, n) { if (old) for (const w of this.#terms(old)) if (this.words.get(w) === n.id) this.words.delete(w); this.#indexName(n) }
  find(q) { return this.names.get(this.words.get(clean(q))) }
  /** Names that may be the one asked for: written the same in Telugu, or sounding the same. */
  like(name, script) { const c = script && clean(script), v = near(name), out = []; for (const n of this.names.values()) if ((c && Object.values(n.scripts).some(x => clean(x) === c)) || [n.name, ...n.spellings].some(x => near(x) === v)) { out.push({ id: n.id, name: n.name, te: n.scripts.te || '', live: this.#songsForApp(n).length > 0 }); if (out.length > 2) break } return out }
  songsOf(id) { return [...(this.byName.get(id) || [])].map(i => this.songs.get(i)).filter(Boolean).sort((a, b) => a.use.localeCompare(b.use) || a.version.localeCompare(b.version)) }
  log_(who, what, id = '') { const k = this.now().toString(36) + Math.random().toString(36).slice(2, 5); this.#put('log', k, { at: this.now(), who, what, id }); if (this.log.size > 3000) { const old = [...this.log.keys()].sort()[0]; this.log.delete(old); this.persist('log', old, null) } }

  /* ---------- checking what is typed ---------- */
  #option(list, v, label) { if (!this.lists.get(list)?.items.some(i => i.id === v)) throw new Oops(`${label}: “${v}” is not in the list.`); return v }
  #value(f, v) {
    const bad = m => { throw new Oops(`${f.label}: ${m}`) }, [type, list] = f.type.split(':');
    if (v == null) v = '';
    switch (type) {
      case 'text': case 'long': v = String(v).trim(); if (v.length > (type === 'text' ? 300 : 8000)) bad('too long.'); return v;
      case 'link': v = String(v).trim(); if (v && !/^https:\/\/\S+$/.test(v)) bad('must start with https://'); return v;
      case 'number': if (v === '') return null; v = Number(v); if (!Number.isFinite(v)) bad('must be a number.'); return v;
      case 'time': if (v === '') return null; return Number(v) || bad('must be a time.');
      case 'yes': return v === true || v === 'true';
      case 'date': if (v && !/^\d{4}-\d\d-\d\d$/.test(v)) bad('must be a date.'); return v;
      case 'words': return [...new Set((Array.isArray(v) ? v : String(v).split(',')).map(x => String(x).trim()).filter(Boolean))].slice(0, 60);
      case 'scripts': { const o = {}; for (const [k, x] of Object.entries(v || {})) if (String(x).trim()) o[this.#option('langs', k, f.label)] = String(x).trim().slice(0, 120); return o }
      case 'pick': if (v === '') return ''; if (!f.options.some(o => o[0] === v)) bad(`“${v}” is not a choice.`); return v;
      case 'list': return v === '' ? '' : this.#option(list, v, f.label);
      case 'lists': return [...new Set((Array.isArray(v) ? v : []).map(x => this.#option(list, x, f.label)))];
    }
  }
  fieldsOf(kind) { return SCHEMA[kind].flatMap(s => s.fields).concat([...this.fields.values()].filter(f => f.on === kind).map(f => ({ ...f, extra: 1 }))) }
  #merge(kind, old, patch) {
    const out = { ...old, extra: { ...old.extra } };
    for (const f of this.fieldsOf(kind)) { const src = f.extra ? patch.extra : patch; if (src && f.key in src && !f.auto) { const v = this.#value(f, src[f.key]); if (f.extra) out.extra[f.key] = v; else out[f.key] = v } if (f.req && !out[f.key]) throw new Oops(`${f.label} is needed.`) }
    return out;
  }

  /* ---------- names ---------- */
  #nextId(map, letter, pad) { let m = 0; for (const k of map.keys()) m = Math.max(m, +k.slice(1)); if (letter === 'N') m = Math.max(m, 2000); return letter + String(m + 1).padStart(pad, '0') }
  saveName(id, patch, who) {
    const old = id ? this.names.get(id) : null; if (id && !old) throw new Oops('This name does not exist.', 404);
    const t = { by: who, at: this.now() };
    const n = this.#merge('name', old || { id: this.#nextId(this.names, 'N', 4), scripts: {}, spellings: [], say: '', type: 'first', gender: 'any', status: 'draft', featured: false, rank: null, groups: [], regions: [], source: 'manual', notes: '', extra: {}, created: t }, patch);
    if (!isName(n.name)) throw new Oops('Name in English: type a real name, in letters.');
    for (const w of this.#terms(n)) { const o = this.names.get(this.words.get(w)); if (o && o.id !== n.id) throw new Oops(`“${w}” already belongs to ${o.name} (${o.id}).`, 409) }
    if (n.status === 'live' && !n.scripts.te) throw new Oops('Add the Telugu spelling before making this name live.');
    n.updated = t; this.#put('names', n.id, n); this.#reindexName(old, n); this.log_(who, old ? `Changed ${n.name}` : `Added ${n.name}`, n.id); return n;
  }
  /** One name per line: Lakshmi, లక్ష్మి, female, Laxmi | Lachmi */
  addMany(text, who) {
    const added = [], problems = [];
    for (const [i, line] of String(text).split('\n').entries()) {
      if (!line.trim()) continue; const [name, te, g, sp] = line.split(/,|\t/).map(x => x.trim()), gender = { f: 'female', m: 'male' }[(g || '').toLowerCase()[0]] || 'any';
      try { const n = this.saveName(null, { name, scripts: te ? { te } : {}, gender, spellings: (sp || '').split('|') }, who); this.newSong(n.id, {}, who); this.newSong(n.id, {}, who); added.push(n) } catch (e) { if (!(e instanceof Oops)) throw e; problems.push({ line: i + 1, text: line, why: e.message }) }
    }
    return { added, problems };
  }
  listNames({ q = '', status = '', group = '', need = '', page = 0, size = 50 } = {}) {
    const c = clean(q), id = String(q).trim().toUpperCase(), hits = [];
    for (const n of this.names.values()) {
      if (status && n.status !== status) continue; if (group && !n.groups.includes(group)) continue;
      const songs = this.songsOf(n.id); if (need && !songs.some(s => NEED[need](s, n)) && !(need === 'file' && !songs.length)) continue;
      let score = 0; if (q) { if (n.id === id) score = 4; else for (const t of this.#terms(n)) score = Math.max(score, t === c ? 3 : t.startsWith(c) ? 2 : c && t.includes(c) ? 1 : 0); if (!score) continue }
      hits.push([score, n]);
    }
    hits.sort((a, b) => b[0] - a[0] || (a[1].rank ?? 1e9) - (b[1].rank ?? 1e9) || a[1].name.localeCompare(b[1].name));
    return { total: hits.length, rows: hits.slice(page * size, page * size + +size).map(([, n]) => ({ ...n, songs: this.songsOf(n.id).map(s => ({ id: s.id, version: s.version, use: s.use, status: s.status, name_ok: s.name_ok, play: s.files.play?.key || '' })) })) };
  }
  name(id) { const n = this.names.get(id); if (!n) throw new Oops('This name does not exist.', 404); return { ...n, songs: this.songsOf(id), requests: [...this.requests.values()].filter(r => r.name_id === id) } }

  /* ---------- songs and their files ---------- */
  newSong(name_id, patch, who) {
    const n = this.names.get(name_id); if (!n) throw new Oops('This name does not exist.', 404);
    const use = patch.use || 'ringtone', mine = this.songsOf(name_id).filter(s => s.use === use), t = { by: who, at: this.now() };
    let v = 'A'; while (mine.some(s => s.version === v)) v = String.fromCharCode(v.charCodeAt(0) + 1);
    const base = { id: this.#nextId(this.songs, 'S', 5), name_id, version: v, main: !mine.length, use, lang: 'te', style: '', voice: n.gender === 'any' ? '' : n.gender, address: 'garu', occasion: 'everyday', energy: '', title: '', theme: '', lyrics: '', lyrics_roman: '', status: 'draft', access: 'free', product: '', from: '', until: '', name_ok: 'no_check', check_note: '', checked_by: '', checked_at: '', maker: '', maker_model: '', maker_account: '', maker_link: '', prompt: '', made_at: '', rights: 'open', rights_note: '', credit: '', file_name: `${n.name} ${v}.mp3`, seconds: null, notes: '', files: {}, extra: {}, created: t };
    if (use !== 'ringtone') base.file_name = `${n.name} ${use} ${v}.mp3`;
    const s = this.#merge('song', base, patch); s.updated = t; this.#put('songs', s.id, s); this.#indexSong(s); this.log_(who, `Added version ${s.version} for ${n.name}`, n.id); return s;
  }
  saveSong(id, patch, who) {
    const old = this.songs.get(id); if (!old) throw new Oops('This song does not exist.', 404);
    const s = this.#merge('song', old, patch), t = this.now();
    if (this.songsOf(old.name_id).some(x => x.id !== id && x.use === s.use && x.version === s.version)) throw new Oops(`Version ${s.version} already exists for this name.`, 409);
    if (s.access === 'paid' && !s.product) throw new Oops('A paid song needs its Play Store product ID.');
    if (s.from && s.until && s.from > s.until) throw new Oops('“Show until” is before “Show from”.');
    if (s.name_ok !== old.name_ok) { s.checked_by = s.name_ok === 'no_check' ? '' : who; s.checked_at = s.name_ok === 'no_check' ? '' : today(t); if (s.name_ok === 'no' && s.status === 'live') s.status = 'rejected'; if (s.name_ok === 'yes' && ['check', 'draft', 'rejected'].includes(old.status) && !('status' in patch)) s.status = 'live' }
    s.updated = { by: who, at: t }; if (old.file_name) this.byFile.delete(old.file_name.toLowerCase()); this.#put('songs', id, s); this.#indexSong(s);
    if (s.main && !old.main) for (const o of this.songsOf(s.name_id)) if (o.id !== id && o.use === s.use && o.main) this.#put('songs', o.id, { ...o, main: false, updated: s.updated });
    this.log_(who, `Changed ${this.names.get(s.name_id).name} version ${s.version}`, s.name_id); return s;
  }
  /** Finds the song a file belongs to: exact file name first, then "Name A.mp3". */
  matchFile(file) {
    const base = String(file).split(/[\\/]/).pop(), hit = this.byFile.get(base.toLowerCase()); if (hit) return this.songs.get(hit);
    const m = base.replace(/\.[a-z0-9]+$/i, '').match(/^(.*?)[\s_-]+([A-Z])$/i); if (!m) return null;
    const words = m[1].replace(/^NR TE \d+\s*/i, '').replace(/[_-]+/g, ' '), use = this.lists.get('uses').items.find(u => new RegExp(`\\b${u.id}\\b`, 'i').test(words))?.id || 'ringtone', n = this.find(words.replace(new RegExp(`\\b${use}\\b`, 'i'), ''));
    return n ? this.songsOf(n.id).find(s => s.use === use && s.version === m[2].toUpperCase()) || null : null;
  }
  /** Each upload gets a new address, so phones never keep an old copy. */
  fileKey(song_id, purpose, type) { const s = this.songs.get(song_id), f = FILES.find(x => x[0] === purpose); if (!s || !f) throw new Oops('Unknown song or file type.', 404); const ok = purpose === 'cover' ? /^image\/(jpeg|png|webp)$/ : /^audio\//; if (!ok.test(type || '')) throw new Oops(`${f[1]}: this file type cannot be used.`); const ext = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/mp4': purpose === 'iphone' ? 'm4r' : 'm4a', 'audio/x-m4a': 'm4a', 'audio/ogg': 'ogg', 'image/png': 'png', 'image/webp': 'webp', 'image/jpeg': 'jpg' }[type] || f[2]; return `songs/${song_id}/${purpose}-${((s.files[purpose]?.rev || 0) + 1)}-${this.now().toString(36)}.${ext}` }
  attach(song_id, purpose, info, who) {
    const s = this.songs.get(song_id); if (!s) throw new Oops('This song does not exist.', 404); if (!info.key?.startsWith(`songs/${song_id}/${purpose}-`)) throw new Oops('This file does not belong to this song.');
    const sec = info.seconds > 0 && info.seconds < 3600 ? Math.round(info.seconds * 10) / 10 : null, t = this.now(), first = !s.files[purpose];
    const n = { ...s, files: { ...s.files, [purpose]: { key: info.key, rev: (s.files[purpose]?.rev || 0) + 1, bytes: info.bytes, type: info.type, seconds: sec, name: String(info.name || '').slice(0, 200), at: t, by: who } }, updated: { by: who, at: t } };
    if (purpose === 'play') { if (sec) n.seconds = sec; if (!first) { n.name_ok = 'no_check'; n.checked_by = n.checked_at = '' } if (s.status === 'draft') n.status = 'check' }
    this.#put('songs', song_id, n); this.log_(who, `Uploaded ${this.names.get(s.name_id).name} version ${s.version}`, s.name_id); return n;
  }
  /** A new address in the assets folder for every upload, so a file is never overwritten and phones can keep it forever. */
  assetKey(name, type, bytes) {
    const ext = ASSET_TYPES[type]; if (!ext) throw new Oops('This file type cannot be uploaded. Use a picture, a sound, an mp4 or webm video, or a PDF.');
    if (!(bytes > 0)) throw new Oops('This file is empty.'); if (bytes > ASSET_MAX) throw new Oops(`A file can be at most ${ASSET_MAX / 1e6} MB.`);
    const base = String(name || '').replace(/\.[^.]*$/, '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'file';
    return `${ASSET_DIR}/${this.now().toString(36)}-${Math.random().toString(36).slice(2, 8).padEnd(6, '0')}-${base}.${ext}`;
  }
  assetId(key) { const m = new RegExp(`^${ASSET_DIR}/([a-z0-9]+-[a-z0-9]{6}-[a-z0-9-]+\\.[a-z0-9]+)$`).exec(String(key || '')); if (!m) throw new Oops('This is not a file of the assets folder.'); return m[1] }
  addAsset(info, who) {
    const id = this.assetId(info.key), type = Object.keys(ASSET_TYPES).includes(info.type) ? info.type : '', t = this.now();
    const a = { id, key: info.key, name: String(info.name || '').slice(0, 200), type, bytes: info.bytes, at: t, by: who }; this.#put('assets', id, a); this.log_(who, `Uploaded the file ${a.name || id}`); return a;
  }
  listAssets() { return [...this.assets.values()].sort((a, b) => b.at - a.at) }
  removeAsset(id, who) { const a = this.assets.get(id); if (!a) throw new Oops('This file does not exist.', 404); this.assets.delete(id); this.persist('assets', id, null); this.log_(who, `Deleted the file ${a.name || id}`); return a }
  /** The next song a person should listen to. */
  toCheck(skip = []) { const no = new Set(skip); let left = 0, next = null; for (const n of this.listNames({ size: 1e6 }).rows) for (const x of n.songs) if (x.play && x.name_ok === 'no_check') { left++; if (!next && !no.has(x.id)) next = this.songs.get(x.id) } return { left, song: next, name: next && this.names.get(next.name_id) } }

  /** The same change on many names or all their songs. */
  bulk({ ids, what, value }, who) {
    let done = 0; const problems = [];
    for (const id of ids || []) try {
      if (what === 'status') this.saveName(id, { status: value }, who); else if (what === 'group') { const n = this.names.get(id); this.saveName(id, { groups: [...n.groups, value] }, who) } else if (what === 'featured') this.saveName(id, { featured: value === 'yes' }, who);
      else if (what === 'songs') for (const s of this.songsOf(id)) this.saveSong(s.id, { status: value }, who); else throw new Oops('Unknown change.'); done++;
    } catch (e) { if (!(e instanceof Oops)) throw e; problems.push({ id, why: e.message }) }
    return { done, problems };
  }

  /* ---------- requests ---------- */
  /** From the app. The same name asked twice joins one row. */
  ask({ name, script = '', gender = 'any', use = 'ringtone', lang = 'te', user = '', app = '' }) {
    const set = this.settings.get('app'); if (!set.ask_on) throw new Oops('Requests are closed for now.', 403);
    if (!isName(name)) throw new Oops('Please type a name.'); this.#option('uses', use, 'Used as'); this.#option('langs', lang, 'Song language'); user = String(user).slice(0, 80);
    const have = this.find(name) || (script && this.find(script)); if (have && this.#songsForApp(have).some(s => s.use === use)) return { ready: true, name_id: have.id };
    const open = [...this.requests.values()].filter(r => !['ready', 'closed'].includes(r.status)), same = open.find(r => r.use === use && r.lang === lang && (clean(r.name) === clean(name) || (script && r.script && clean(r.script) === clean(script))));
    if (user && !same?.users.includes(user) && open.filter(r => r.users.includes(user)).length >= set.max_open) throw new Oops(`You already have ${set.max_open} names being made.`, 429);
    const t = this.now();
    if (same) { if (user && same.users.includes(user)) return this.#mine(same); return this.#mine(this.#put('requests', same.id, { ...same, asks: same.asks + 1, users: user ? [...same.users, user].slice(-500) : same.users, script: same.script || String(script).slice(0, 120), gender: same.gender === 'any' ? this.#g(gender) : same.gender, last_at: t })) }
    const id = 'R' + t.toString(36) + Math.random().toString(36).slice(2, 6);
    return this.#mine(this.#put('requests', id, { id, name: nice(name), script: String(script).trim().slice(0, 120), gender: this.#g(gender), say: '', use, lang, status: 'waiting', asks: 1, users: user ? [user] : [], asked_at: t, last_at: t, due_at: t + set.promise_hours * HOUR, ready_at: null, close_reason: '', name_id: have?.id || '', owner: '', notes: '', app: String(app).slice(0, 20), extra: {} }));
  }
  #g(g) { return ['female', 'male'].includes(g) ? g : 'any' }
  #mine(r) { return { id: r.id, name: r.name, status: r.status, due_at: r.due_at, name_id: r.name_id, why: r.close_reason } }
  myRequests(ids) { return ids.slice(0, 20).map(i => this.requests.get(i)).filter(Boolean).map(r => this.#mine(r)) }
  listRequests(status = 'open') { return [...this.requests.values()].filter(r => status === 'all' || (status === 'open' ? !['ready', 'closed'].includes(r.status) : r.status === status)).sort((a, b) => status === 'open' ? a.due_at - b.due_at : b.asked_at - a.asked_at).map(({ users, ...r }) => ({ ...r, late: r.due_at < this.now() && !['ready', 'closed'].includes(r.status), like: r.status === 'waiting' ? this.like(r.name, r.script) : [], for: this.names.get(r.name_id)?.name || '' })) }
  saveRequest(id, patch, who) { const old = this.requests.get(id); if (!old) throw new Oops('This request does not exist.', 404); const r = this.#merge('request', old, patch); if (r.status === 'closed' && !r.close_reason) throw new Oops('Say why it is closed; the user sees it.'); if (r.status === 'ready' && old.status !== 'ready') throw new Oops('A request becomes ready by itself when its song is published.'); this.log_(who, `Request ${r.name}: ${r.status}`); return this.#put('requests', id, r) }
  /** The asked-for name is another spelling of one we have: keep the spelling, use its songs. */
  sameName(id, name_id, who) {
    const r = this.requests.get(id), n = this.names.get(name_id); if (!r || !n) throw new Oops('This request or name does not exist.', 404); const o = this.find(r.name); if (o && o.id !== n.id) throw new Oops(`“${r.name}” already belongs to ${o.name}.`, 409);
    if (!o) this.saveName(n.id, { spellings: [...n.spellings, r.name] }, who); this.log_(who, `${r.name} is the same as ${n.name}`, n.id); return this.#put('requests', id, { ...r, name_id: n.id, status: 'checking' });
  }
  /** Turns a request into a name with two empty versions, ready for its songs. */
  startRequest(id, who) {
    const r = this.requests.get(id); if (!r) throw new Oops('This request does not exist.', 404); let n = this.names.get(r.name_id) || this.find(r.name);
    if (!n && r.script && (n = this.find(r.script))) throw new Oops(`${r.script} is already ${n.name}. Use “Same as ${n.name}” instead.`, 409); if (!n) { n = this.saveName(null, { name: r.name, scripts: r.script ? { te: r.script } : {}, gender: r.gender, say: r.say, status: r.script ? 'live' : 'draft', source: 'request' }, who); }
    if (!this.songsOf(n.id).some(s => s.use === r.use)) for (let i = 0; i < 2; i++) this.newSong(n.id, { use: r.use, lang: r.lang }, who);
    this.#put('requests', id, { ...r, name_id: n.id, status: r.status === 'waiting' ? 'making' : r.status }); return this.name(n.id);
  }

  /* ---------- lists, own fields, settings ---------- */
  saveList(kind, items, who) {
    const l = this.lists.get(kind); if (!l) throw new Oops('Unknown list.', 404); const ids = new Set();
    const out = items.map(i => { const label = String(i.label || '').trim(); if (!label) throw new Oops('Every choice needs a name.'); const id = i.id || label.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'x' + this.now().toString(36); if (!/^[a-z0-9-]{1,40}$/.test(id) || ids.has(id)) throw new Oops(`“${label}” is there twice.`); ids.add(id); return { id, label, te: String(i.te || '').trim(), on: i.on !== false } });
    for (const i of l.items) if (!ids.has(i.id)) throw new Oops(`${i.label} may be in use, so switch it off instead of removing it.`);
    this.log_(who, `Changed the list ${l.label}`); return this.#put('lists', kind, { ...l, items: out, at: this.now() });
  }
  saveField(f, who) {
    const old = f.id && this.fields.get(f.id), label = String(f.label || '').trim(), key = old?.key || label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''); if (!label || !key) throw new Oops('Name the field, in English letters.');
    const on = old?.on || f.on, type = old?.type || f.type; if (!SCHEMA[on]) throw new Oops('Choose where the field belongs.'); if (!['text', 'long', 'number', 'yes', 'date', 'link', 'pick'].includes(type)) throw new Oops('Choose a field type.');
    if (!old && this.fieldsOf(on).some(x => x.key === key)) throw new Oops('This field already exists.', 409);
    const options = type === 'pick' ? [...new Set((f.options || []).map(o => String(Array.isArray(o) ? o[1] : o).trim()).filter(Boolean))].map(o => [o.toLowerCase().replace(/[^a-z0-9]+/g, '-'), o]) : undefined; if (type === 'pick' && !options.length) throw new Oops('Add at least one choice.');
    const id = old?.id || `${on}.${key}`; this.log_(who, `Saved the field ${label}`); return this.#put('fields', id, { id, on, key, label, type, options, help: String(f.help || ''), app: !!f.app, at: this.now() });
  }
  saveSettings(p, who) {
    const old = this.settings.get('app'), out = { ...old, messages: { ...old.messages } };
    for (const [k, label, type] of APP) if (k in p) out[k] = this.#value({ label, type }, p[k]);
    if (!(out.promise_hours >= 1) || !(out.max_open >= 1) || !(out.home_count >= 1)) throw new Oops('Hours, open requests and home names must be 1 or more.');
    for (const [k] of MESSAGES) if (p.messages?.[k]) { const m = p.messages[k]; if (!String(m.te || '').trim() || !String(m.en || '').trim()) throw new Oops('Each notification needs Telugu and English.'); out.messages[k] = { te: m.te.trim().slice(0, 300), en: m.en.trim().slice(0, 300), on: m.on !== false } }
    out.at = this.now(); this.log_(who, 'Changed app settings'); return this.#put('settings', 'app', out);
  }

  /* ---------- the app's catalog ---------- */
  #songsForApp(n) { return n.status !== 'live' ? [] : this.songsOf(n.id).filter(s => s.status === 'live' && s.files.play) }
  catalog() {
    const pick = (kind, d) => { const o = {}; for (const f of this.fieldsOf(kind)) if (f.app) { const v = f.extra ? d.extra?.[f.key] : d[f.key]; if (v !== '' && v != null && v !== false && !(Array.isArray(v) && !v.length)) o[f.key] = v } return o };
    const names = []; let songs = 0;
    for (const n of this.names.values()) { const ss = this.#songsForApp(n); if (!ss.length) continue; songs += ss.length; names.push({ id: n.id, ...pick('name', n), songs: ss.map(s => ({ id: s.id, ...pick('song', s), files: Object.fromEntries(Object.entries(s.files).filter(([k]) => k !== 'master').map(([k, f]) => [k, { key: f.key, bytes: f.bytes, seconds: f.seconds }])) })) }) }
    names.sort((a, b) => (a.rank ?? 1e9) - (b.rank ?? 1e9) || a.name.localeCompare(b.name));
    const { at, ...settings } = this.settings.get('app');
    return { format: 1, made_at: this.now(), counts: { names: names.length, songs }, settings, lists: Object.fromEntries([...this.lists].filter(([k]) => k !== 'makers').map(([k, l]) => [k, l.items.filter(i => i.on).map(({ id, label, te }) => ({ id, label, te }))])), names };
  }
  published(c, version, who) {
    this.#put('meta', 'published', { at: c.made_at, by: who, version, ...c.counts }); this.log_(who, `Published ${c.counts.names} names, ${c.counts.songs} songs`); const ready = [];
    for (const r of this.requests.values()) if (!['ready', 'closed'].includes(r.status)) { const n = this.names.get(r.name_id) || this.find(r.name) || (r.script && this.find(r.script)); if (n && this.#songsForApp(n).some(s => s.use === r.use)) { this.#put('requests', r.id, { ...r, status: 'ready', ready_at: this.now(), name_id: n.id }); ready.push(r.name) } }
    return ready;
  }
  summary() {
    const c = { names: this.names.size, songs: this.songs.size, uploaded: 0, checked: 0, wrong: 0, rights: 0, bytes: 0, live_names: 0, live_songs: 0, waiting: 0, late: 0, changed: 0 }, p = this.meta.get('published'), since = p?.at || 0;
    for (const s of this.songs.values()) { if (s.files.play) c.uploaded++; if (s.name_ok === 'yes') c.checked++; if (s.name_ok === 'no') c.wrong++; if (s.rights !== 'ok') c.rights++; for (const f of Object.values(s.files)) c.bytes += f.bytes || 0; if (s.updated.at > since && (s.files.play || since)) c.changed++ }
    for (const n of this.names.values()) { const k = this.#songsForApp(n).length; if (k) { c.live_names++; c.live_songs += k } if (since && n.updated.at > since) c.changed++ }
    for (const k of ['lists', 'fields', 'settings']) for (const x of this[k].values()) if (since && x.at > since) c.changed++;
    for (const r of this.requests.values()) if (!['ready', 'closed'].includes(r.status)) { c.waiting++; if (r.due_at < this.now()) c.late++ }
    return { ...c, published: p || null };
  }
}
export const NEED = { file: s => !s.files.play, check: s => s.files.play && s.name_ok === 'no_check', wrong: s => s.name_ok === 'no', off: s => s.status === 'check', rights: s => s.rights !== 'ok' };

/* ---------- one address book for the server and the preview ---------- */
const ROLE = { checker: 1, editor: 2, owner: 3 };
/** Returns the answer, or undefined when the address is not one of these. who = {email, role} */
export function route(core, method, path, body, who) {
  const need = r => { if ((ROLE[who.role] || 0) < ROLE[r]) throw new Oops('Your role cannot do this.', 403) }, by = who.email, u = new URL(path, 'http://x'), q = Object.fromEntries(u.searchParams), [a, id, more] = u.pathname.replace(/^\/api\//, '').split('/').map(decodeURIComponent), at = `${method} ${a}${id ? '/:id' : ''}${more ? '/' + more : ''}`;
  switch (at) {
    case 'GET start': return { who, schema: SCHEMA, files: FILES, app: APP, messages: MESSAGES, lists: Object.fromEntries(core.lists), fields: [...core.fields.values()], settings: core.settings.get('app') };
    case 'GET summary': return core.summary();
    case 'GET names': return core.listNames(q);
    case 'GET names/:id': return core.name(id);
    case 'POST names': need('editor'); return core.saveName(null, body, by);
    case 'POST many': need('editor'); return core.addMany(body.text, by);
    case 'PATCH names/:id': need('editor'); return core.saveName(id, body, by);
    case 'POST names/:id/songs': need('editor'); return core.newSong(id, body, by);
    case 'POST bulk': need('editor'); return core.bulk(body, by);
    case 'PATCH songs/:id': if (who.role === 'checker') { const { name_ok, check_note } = body; body = { ...(name_ok && { name_ok }), ...(check_note != null && { check_note }) } } else need('editor'); return core.saveSong(id, body, by);
    case 'POST match': return body.files.slice(0, 5000).map(f => { const s = core.matchFile(f); return s && { id: s.id, version: s.version, name: core.names.get(s.name_id).name, te: core.names.get(s.name_id).scripts.te, have: s.files.play ? { bytes: s.files.play.bytes, name: s.files.play.name } : null } });
    case 'GET check': return core.toCheck((q.skip || '').split(',').filter(Boolean));
    case 'GET requests': return core.listRequests(q.status);
    case 'POST requests': need('editor'); return core.ask({ ...body, user: '', app: 'cms' });
    case 'PATCH requests/:id': need('editor'); return core.saveRequest(id, body, by);
    case 'POST requests/:id/start': need('editor'); return core.startRequest(id, by);
    case 'POST requests/:id/same': need('editor'); return core.sameName(id, body.name_id, by);
    case 'PUT lists/:id': need('editor'); return core.saveList(id, body.items, by);
    case 'POST fields': need('owner'); return core.saveField(body, by);
    case 'PUT settings': need('editor'); return core.saveSettings(body, by);
    case 'GET log': return [...core.log.values()].sort((x, y) => y.at - x.at).slice(0, 200);
    case 'GET catalog': return core.catalog();
  }
}
