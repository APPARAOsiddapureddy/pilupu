// Pilupu Android app screens. Runs inside the app; "Native" is the Kotlin bridge (see Bridge.kt).
// The names and songs come from the CMS: /data/catalog.json, kept fresh by Songs.kt. Before the first list arrives, names.json is used, and only the songs that build.sh found in songs/ can play (songs.json):
// [no, name, telugu, voice, style, secondsA, secondsB, otherSpellings].
{
if (!Element.prototype.replaceChildren) Element.prototype.replaceChildren = function (...n) { while (this.firstChild) this.removeChild(this.firstChild); this.append(...n) }; // WebView before 86
const N = window.Native || window.FakeNative;
const $ = i => document.getElementById(i), all = s => [...document.querySelectorAll(s)];
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e };
const SVG = 'http://www.w3.org/2000/svg';
const icon = (n, f) => { const s = document.createElementNS(SVG, 'svg'), u = document.createElementNS(SVG, 'use'); s.setAttribute('class', 'i' + (f ? ' f' : '')); s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', '#' + n); s.append(u); return s };
const info = JSON.parse(N.info());
document.documentElement.dataset.theme = info.dark ? 'dark' : 'light';

/* ---------- saved on this phone ---------- */
let me = { name: '', te: '', mail: '', noti: false, lang: info.telugu ? 'te' : 'en', mine: [], set: null, played: false, rows: {}, since: 0 };
try { me = { ...me, ...JSON.parse(N.load() || '{}') } } catch {}
const save = () => N.save(JSON.stringify(me));
const T = (en, te) => me.lang === 'te' ? te : en;
const rows = () => me.rows;

/* ---------- names and search ---------- */
let names = [], index = new Map();
const latin = s => s.toLowerCase().replace(/[^a-z\u0c00-\u0c7f ]/g, ' ').replace(/\s+/g, ' ').trim();
const clean = s => latin(s).split(' ').filter(w => w && w !== 'garu' && w !== 'గారు' && (w.length > 1 || /[\u0c00-\u0c7f]/.test(w))).join(' '); // drops "garu" and initials
const same = s => clean(s).replace(/ /g, '').replace(/aa+/g, 'a').replace(/ee+/g, 'i').replace(/oo+/g, 'u').replace(/w/g, 'v').replace(/([a-z])\1+/g, '$1');
const near = s => same(s).replace(/x/g, 'ks').replace(/([tdbkgpjcs])h/g, '$1').replace(/z/g, 'j').replace(/h$/, '').replace(/ou|au/g, 'o').replace(/e/g, 'i').replace(/([a-z])\1+/g, '$1');
const gap = (a, b) => { if (Math.abs(a.length - b.length) > 1) return 9; let p = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const c = [i]; for (let j = 1; j <= b.length; j++) c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1])); p = c } return p[b.length] };
function build() {
  const put = (k, n) => { if (k && !index.has(k)) index.set(k, n) };
  for (const n of names) { put(clean(n.en), n); put(clean(n.te), n) }
  for (const n of names) for (const a of n.alt) put(clean(a), n);
  for (const n of names) { n.sm = same(n.en); n.nr = near(n.en); put(n.sm, n) }
}
const find = q => index.get(clean(q)) || index.get(same(q));
const isName = q => { const c = clean(q); return !/\d/.test(q) && c.replace(/ /g, '').length > 1 && c.length <= 28 && c.split(' ').length <= 3 && (/[\u0c00-\u0c7f]/.test(c) || /[aeiouy]/.test(c)) };
function starts(q, max) { const c = clean(q) || latin(q), s = same(q), out = []; if (!c) return out; for (const n of names) if (clean(n.en).startsWith(c) || n.te.startsWith(c) || (s && n.sm.startsWith(s)) || n.alt.some(a => clean(a).startsWith(c))) { out.push(n); if (out.length >= max) break } return out }
function close(q) {
  const out = [], add = n => { if (n && !out.includes(n)) out.push(n) }, w = clean(q).split(' '), r = near(q);
  if (w.length > 1) w.forEach(x => add(find(x)));
  for (const n of names) if (n.nr === r) add(n);
  if (r.length > 4) for (const n of names) if (out.length < 4 && n.nr[0] === r[0] && gap(n.nr, r) === 1) add(n);
  return out.slice(0, 4);
}
const keyOf = q => { const c = clean(q).replace(/ /g, '-'); return /^[a-z-]+$/.test(c) ? c : 'te-' + [...c].map(x => x.codePointAt(0).toString(16)).join('') };
const nice = q => clean(q).split(' ').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

/* ---------- sound (played by the phone's own player) ---------- */
let now = null; // {id, no, v, len}
const song = (n, v) => n.songs[v].file, online = f => f.startsWith('online:'), tag = (n, v) => (n.songs[v] || n.songs[0]).v;
function stop() { if (now) { now = null; N.stop(); paint() } }
function play(n, v, loop) { const id = n.no + '-' + v, was = now && now.id; stop(); if (was === id && !loop) return; now = { id, no: n.no, v, wait: online(song(n, v)) }; if (!me.played) { me.played = true; save() } N.play(song(n, v), !!loop); paint() }
setInterval(() => { if (!now || !cur || now.no !== cur.no) return; const b = $('trk-' + now.v), p = JSON.parse(N.pos()); if (b && p[1] > 0) b.style.width = Math.min(100, p[0] / p[1] * 100) + '%' }, 250);
function paint() {
  for (const b of all('.pb[data-id]')) { const on = !!now && now.id === b.dataset.id; b.classList.toggle('on', on); b.classList.toggle('wait', on && now.wait); b.replaceChildren(icon(on ? 'pause' : 'play', 1)); b.setAttribute('aria-label', (on ? 'Pause ' : 'Play ') + b.dataset.n) }
  const here = !!now && !now.wait && !!cur && now.no === cur.no; $('fstage').classList.toggle('playing', here); if (cur) for (const v of cur.songs.keys()) if ($('trk-' + v) && !(here && now.v === v)) $('trk-' + v).style.width = 0;
}
function pb(n, v = 0) { const b = el('button', 'pb'); b.type = 'button'; b.dataset.id = n.no + '-' + v; b.dataset.n = n.en; b.onclick = e => { e.stopPropagation(); play(n, v) }; return b }

/* ---------- screens ---------- */
let scr = 's-in', trail = [], cur = null, ver = 0, miss = '', rk = '';
function show(id, back) { if (!back && scr !== id) trail.push(scr); if (id === 's-home') trail = []; scr = id; for (const s of all('#app>.scr')) s.hidden = s.id !== id; $(id).scrollTop = 0; $('toast').hidden = true; N.bar(info.dark || ['s-found', 's-req', 's-call'].includes(id)) }
function goBack() { stop(); const p = trail.pop() || (me.name ? 's-home' : 's-in'); if (p === 's-home') home(); else show(p, 1) }
let tt; function toast(m) { $('toast').textContent = m; $('toast').hidden = false; clearTimeout(tt); tt = setTimeout(() => $('toast').hidden = true, 4500) }
const when = t => new Date(t).toLocaleString(me.lang === 'te' ? 'te-IN' : 'en-IN', { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
function nameRow(n) { const d = el('div', 'nm'), b = el('button'); b.append(el('b', '', n.te), el('span', '', n.songs.length ? n.en : n.en + T(' · coming soon', ' · త్వరలో వస్తుంది'))); b.onclick = () => found(n); d.append(b); if (n.songs.length) d.append(pb(n)); return d }
function askRow(q) { const k = keyOf(q); if (me.mine.includes(k) && rows()[k]) return reqRow(k); const b = el('button', 'ask'); b.append(el('span', '', T(`“${nice(q)}” is not here yet. Get it in 24 hours`, `“${nice(q)}” ఇంకా లేదు. 24 గంటల్లో పొందండి`)), icon('go')); b.onclick = () => missing(q); return b }
function home() { show('s-home'); list() }
function list() {
  const q = $('q').value.trim(), out = [];
  if (q) {
    const f = find(q), l = starts(q, 40); if (f) { const i = l.indexOf(f); if (i >= 0) l.splice(i, 1); l.unshift(f) }
    const ask = !f && isName(q);
    if (ask && l.length < 3) out.push(askRow(q));
    if (!l.length && ask) { const c = close(q); if (c.length) out.push(el('div', 'lh', T('Did you mean', 'మీరు వెతికేది ఇదేనా')), ...c.map(nameRow)) }
    out.push(...l.map(nameRow)); if (ask && l.length > 2) out.push(askRow(q));
    if (!isName(q) && !l.length) out.push(el('p', 'msg', T('Please type a name.', 'దయచేసి ఒక పేరు టైప్ చేయండి.')));
  } else {
    const mine = find(me.name);
    if (mine) { const c = el('div', 'card'), b = el('button', 't'); b.style.textAlign = 'left'; b.append(el('small', '', T('Your ringtone', 'మీ రింగ్‌టోన్')), el('div', 'big', mine.te), el('small', '', mine.en)); b.onclick = () => found(mine); c.append(b); if (mine.songs.length) c.append(pb(mine)); out.push(c) }
    else if (isName(me.name) && !me.mine.includes(keyOf(me.name))) out.push(askRow(me.name));
    const open = me.mine.filter(k => rows()[k] && rows()[k].status !== 'ready');
    if (open.length) out.push(el('div', 'lh', T('Being made for you', 'మీ కోసం తయారవుతోంది')), ...open.map(reqRow));
    out.push(el('div', 'lh', T('Popular names', 'ఎక్కువగా వెతికే పేర్లు')), ...names.filter(n => n !== mine && n.songs.length).slice(0, 10).map(nameRow));
  }
  $('home-body').replaceChildren(...out); paint();
}
const reqRow = k => { const r = rows()[k], b = el('button', 'set'), s = el('span'), late = r.due < Date.now(); s.append(el('b', '', r.te || r.name), el('div', 'small', r.status === 'ready' ? T('Ready to play', 'రెడీ') : late ? T('We need a little more time', 'ఇంకొంచెం సమయం కావాలి') : T('Ready by ', 'రెడీ అయ్యే సమయం: ') + when(r.due))); b.append(s, icon('go')); b.onclick = () => r.status === 'ready' ? found(find(r.name)) : requested(k); return b };
function found(n) {
  if (!n) return; if (cur !== n) { stop(); ver = me.set && me.set.no === n.no && n.songs[me.set.v] ? me.set.v : 0 } cur = n; $('f-te').textContent = n.te; $('f-en').textContent = n.en;
  $('vers').replaceChildren(...n.songs.map((s, v) => { const d = el('div', 'ver'), t = el('button', 'tx'), k = el('div', 'trk'), i = el('i'), p = pb(n, v); i.id = 'trk-' + v; k.append(i); t.append(el('b', '', T('Version ', 'వెర్షన్ ') + s.v), k); d.id = 'ver-' + v; const go = p.onclick; p.onclick = e => { pick(v); go(e) }; t.onclick = () => pick(v); d.append(p, t, el('span', 'small', Math.round(s.sec) + ' s')); return d }));
  const on = n.songs.length > 0; $('f-note').textContent = on ? '' : T('We have sung this name. Its song comes online soon and will then play here by itself.', 'ఈ పేరు పాట రెడీగా ఉంది. త్వరలో ఆన్‌లైన్‌లోకి వస్తుంది, అప్పుడు దానంతట అదే ఇక్కడ వినిపిస్తుంది.'); $('f-note').hidden = on; $('b-set').hidden = $('b-wa').hidden = !on;
  show('s-found'); if (on) pick(ver); paint();
}
function pick(v) { ver = v; for (const x of cur.songs.keys()) $('ver-' + x).classList.toggle('sel', x === v); const f = song(cur, v); if (online(f)) N.fetch(f); setBtn() }
const isSet = () => cur && me.set && me.set.no === cur.no && me.set.v === ver;
const setBtn = () => $('b-set').replaceChildren(...(isSet() ? [icon('ok'), T('This is your ringtone. Test a call', 'ఇదే మీ రింగ్‌టోన్. టెస్ట్ కాల్ చేయండి')] : [T(`Set version ${tag(cur, ver)} as ringtone`, `వెర్షన్ ${tag(cur, ver)} ను రింగ్‌టోన్‌గా పెట్టండి`)]));
function missing(q) { stop(); const k = keyOf(q); if (me.mine.includes(k) && rows()[k]) return requested(k); miss = q; $('m-name').textContent = nice(q); const c = close(q).filter(n => n.songs.length); $('m-close').replaceChildren(...(c.length ? [el('div', 'lh', T('Close names you can play now', 'ఇప్పుడే వినగలిగే దగ్గరి పేర్లు')), ...c.map(nameRow)] : [])); show('s-miss'); paint() }
function requested(k) { const r = rows()[k]; if (!r) return; rk = k; $('r-name').textContent = r.te || r.name; $('r-due').textContent = when(r.due); $('r-te').value = r.te || ''; voice(r.voice || ''); tell(); show('s-req'); trail = ['s-home'] }
const tell = () => { $('r-tell').textContent = me.noti ? T('We will send you a notification.', 'మీకు నోటిఫికేషన్ పంపిస్తాం.') : T('Notifications are off, so check back here.', 'నోటిఫికేషన్లు ఆఫ్‌లో ఉన్నాయి. ఇక్కడే చూడండి.'); $('r-allow').hidden = me.noti };
let vc = ''; const voice = v => { vc = v; $('r-f').setAttribute('aria-pressed', v === 'F'); $('r-m').setAttribute('aria-pressed', v === 'M') };
function profile() { $('p-av').textContent = me.name[0]; $('p-name').textContent = me.name; $('p-mail').textContent = me.mail; const l = [], s = me.set && names.find(n => n.no === me.set.no); if (s) l.push(nameRow(s)); l.push(...me.mine.filter(k => rows()[k]).map(reqRow)); $('p-list').replaceChildren(...(l.length ? l : [el('p', 'msg small', T('Nothing here yet. Search a name to begin.', 'ఇంకా ఏమీ లేదు. ఒక పేరు వెతకండి.'))])); show('s-prof'); paint() }
function lang() { document.documentElement.lang = me.lang; for (const e of all('[data-te]')) { if (e.dataset.en == null) e.dataset.en = e.textContent; e.textContent = me.lang === 'te' ? e.dataset.te : e.dataset.en } $('q').placeholder = T('Search your name', 'మీ పేరు వెతకండి'); $('l-en').setAttribute('aria-pressed', me.lang === 'en'); $('l-te').setAttribute('aria-pressed', me.lang === 'te'); $('b-prof').textContent = (me.name || 'P')[0]; $('set-noti').setAttribute('aria-checked', me.noti) }

/* ---------- set as ringtone ---------- */
const closeSheet = () => $('veil').hidden = true;
function sheet(title, text, btns) { $('sheet').replaceChildren(el('h2', '', title), el('p', '', text), ...btns.map(([t, f, c]) => { const b = el('button', 'btn ' + (c || ''), t); b.onclick = f; return b })); $('veil').hidden = false }
const doSet = () => { closeSheet(); N.setRingtone(song(cur, ver), `Pilupu ${cur.en} ${tag(cur, ver)}`) };
function onSet(r) {
  if (r.ok) { me.set = { no: cur.no, v: ver, en: cur.en }; save(); setBtn(); return sheet(T('Done', 'అయిపోయింది'), T(`${cur.en} is now this phone’s ringtone.`, `ఇప్పుడు ఈ ఫోన్ రింగ్‌టోన్ ${cur.te}.`), [[T('Try a test call', 'టెస్ట్ కాల్ చేయండి'), call], [T('Close', 'మూసేయండి'), closeSheet, 'alt']]) }
  if (r.why === 'denied') return toast(T('Permission was not given, so the ringtone did not change.', 'అనుమతి ఇవ్వలేదు, అందుకే రింగ్‌టోన్ మారలేదు.'));
  if (r.why === 'offline') return noNet();
  if (r.saved) return sheet(T('One more step', 'ఇంకొక్క స్టెప్'), T(`This phone wants you to pick it yourself. In Sound settings, open Ringtone and choose “Pilupu ${cur.en} ${tag(cur, ver)}”.`, `ఈ ఫోన్‌లో మీరే ఎంచుకోవాలి. Sound settings లో Ringtone తెరిచి “Pilupu ${cur.en} ${tag(cur, ver)}” ఎంచుకోండి.`), [[T('Open sound settings', 'Sound settings తెరవండి'), () => { closeSheet(); N.soundSettings() }], [T('Close', 'మూసేయండి'), closeSheet, 'alt']]);
  toast(T('The ringtone could not be saved. Please send us feedback from Settings.', 'రింగ్‌టోన్ సేవ్ అవ్వలేదు. Settings నుండి మాకు చెప్పండి.'));
}
const noNet = () => toast(T('No internet. Please check your connection and try again.', 'ఇంటర్నెట్ లేదు. కనెక్షన్ చూసి మళ్లీ ప్రయత్నించండి.'));
function call() { closeSheet(); show('s-call'); play(cur, ver, true) }

/* ---------- missing names ---------- */
const DAY = 864e5, open = () => me.mine.filter(k => rows()[k] && rows()[k].status !== 'ready');
function ask(q) {
  if (open().length >= 3) return toast(T('You already have 3 names being made. Ask again when one is ready.', 'ఇప్పటికే 3 పేర్లు తయారవుతున్నాయి. ఒకటి రెడీ అయ్యాక అడగండి.'));
  const k = keyOf(q), t = Date.now(); me.rows[k] = { name: nice(q), te: /[\u0c00-\u0c7f]/.test(q) ? clean(q) : '', voice: '', asked: t, due: t + DAY, status: 'waiting' };
  if (!me.mine.includes(k)) me.mine.push(k); save(); N.watch(k, t + DAY); $('q').value = ''; requested(k);
}
// a newer list can bring a requested name: then the request is done
function settle() { let ch = false; for (const k of open()) if (index.get(clean(rows()[k].name)) || (rows()[k].te && index.get(clean(rows()[k].te)))) { rows()[k].status = 'ready'; ch = true } if (ch) save() }

/* ---------- phone events ---------- */
const go = to => { if (!me.name) return; closeSheet(); stop(); if (to === 'search') { $('q').value = ''; home(); $('q').focus() } else if (to === 'profile') profile(); else if (to && to.startsWith('name:')) { const n = find(to.slice(5)); n ? found(n) : home() } };
window.onNative = (ev, a) => ({
  ended() { if (now) { now = null; paint() } }, playing() { if (now && now.wait) { now.wait = false; paint() } }, offline() { noNet() }, catalog() { busy = load(true) },
  account() { if (a) { me.mail = a; const g = a.split('@')[0].split(/[^a-zA-Z]+/)[0]; if (g.length > 2 && g.length < 14) $('demo-name').value = g[0].toUpperCase() + g.slice(1).toLowerCase() } $('d-mail').textContent = a || ''; if (a) show('s-demo'); else { $('b-skip').hidden = false; toast(T('No Google account was chosen.', 'Google అకౌంట్ ఎంచుకోలేదు.')) } },
  noti() { me.noti = a.on; save(); $('set-noti').setAttribute('aria-checked', a.on); if (scr === 's-noti') home(); if (scr === 's-req') tell(); if (a.on) toast(T('Notifications are on.', 'నోటిఫికేషన్లు ఆన్ అయ్యాయి.')) },
  set() { onSet(a) }, open() { busy.then(() => go(a)) },
  insets() { const s = document.documentElement.style; s.setProperty('--st', a[0] + 'px'); s.setProperty('--nb', a[1] + 'px') }
})[ev]();
window.onBack = () => { if (!$('veil').hidden) { closeSheet(); return true } if (scr === 's-call') { endCall(); return true } if (scr === 's-home' && $('q').value) { $('q').value = ''; list(); return true } if (scr === 's-home' || scr === 's-in') return false; if (scr === 's-noti') return true; goBack(); return true };

/* ---------- buttons ---------- */
$('b-google').onclick = () => N.pickAccount(); $('b-skip').onclick = () => show('s-demo');
$('f-demo').onsubmit = e => { e.preventDefault(); const n = $('demo-name').value; if (!isName(n)) return toast(T('Please type a name.', 'దయచేసి ఒక పేరు టైప్ చేయండి.')); $('demo-name').blur(); const f = find(n); me.name = nice(n); me.te = f ? f.te : me.name; me.since = Date.now(); save(); N.welcome(); lang(); show('s-noti') };
$('b-allow').onclick = () => N.askNoti(); $('b-later').onclick = () => { me.noti = false; save(); home() }; $('r-allow').onclick = () => N.askNoti();
$('set-noti').onclick = () => { if (me.noti) { me.noti = false; save(); $('set-noti').setAttribute('aria-checked', false) } else N.askNoti() };
$('q').onfocus = () => $('q').select();
$('q').oninput = () => { stop(); list() };
$('f-q').onsubmit = e => { e.preventDefault(); const q = $('q').value, f = find(q); if (!f && !isName(q)) return; $('q').blur(); f ? found(f) : missing(q) };
$('b-req').onclick = () => ask(miss); $('r-f').onclick = () => voice('F'); $('r-m').onclick = () => voice('M');
$('f-det').onsubmit = e => { e.preventDefault(); const te = $('r-te').value.trim(); if (te && !/^[\u0c00-\u0c7f\u200c\u200d .]+$/.test(te)) return toast(T('Please type it in Telugu letters.', 'దయచేసి తెలుగులో టైప్ చేయండి.')); Object.assign(rows()[rk], { te, voice: vc }); save(); $('r-te').blur(); $('r-name').textContent = te || rows()[rk].name; toast(T('Saved. Thank you!', 'సేవ్ అయింది. ధన్యవాదాలు!')) };
$('r-send').onclick = () => { const r = rows()[rk]; N.mail(`Pilupu name request: ${r.name}`, `Name: ${r.name}${r.te ? '\nTelugu: ' + r.te : ''}${r.voice ? '\nVoice: ' + { F: 'Female', M: 'Male' }[r.voice] : ''}`) };
$('b-set').onclick = () => { if (isSet()) return call(); stop(); if (N.canSet()) return doSet(); sheet(T('One permission, one time', 'ఒక్కసారి అనుమతి ఇవ్వండి'), T('Android will now open a page. Turn on “Allow modifying system settings” for Pilupu, then come back. We use it only to set the ringtone you choose.', 'ఇప్పుడు Android ఒక పేజీ తెరుస్తుంది. Pilupu కు “Allow modifying system settings” ఆన్ చేసి వెనక్కి రండి. మీరు ఎంచుకున్న రింగ్‌టోన్ పెట్టడానికి మాత్రమే దీన్ని వాడతాం.'), [[T('Continue', 'కొనసాగండి'), doSet], [T('Not now', 'తర్వాత'), closeSheet, 'alt']]) };
$('b-wa').onclick = () => { stop(); N.shareSong(song(cur, ver), `Pilupu ${cur.en}`, `${cur.te} పేరుతో రింగ్‌టోన్ వినండి! Pilupu`) };
$('veil').onclick = e => { if (e.target === $('veil')) closeSheet() };
function endCall() { stop(); trail.pop(); show('s-found', 1); toast(T('That is how your phone will ring.', 'మీ ఫోన్ ఇలా మోగుతుంది.')) }
$('c-no').onclick = $('c-yes').onclick = endCall; $('b-prof').onclick = () => { stop(); profile() };
for (const l of ['en', 'te']) $('l-' + l).onclick = () => { me.lang = l; save(); lang() };
const out = () => { stop(); const l = me.lang; me = { name: '', te: '', mail: '', noti: false, lang: l, mine: [], set: null, played: false, rows: {}, since: 0 }; trail = []; $('q').value = ''; N.wipe(); save(); lang(); show('s-in', 1) };
$('b-out').onclick = () => sheet(T('Sign out?', 'సైన్ అవుట్ చేయాలా?'), T('Your requests on this phone will be removed. The ringtone you set stays.', 'ఈ ఫోన్‌లోని మీ రిక్వెస్ట్‌లు తొలగిపోతాయి. పెట్టిన రింగ్‌టోన్ అలాగే ఉంటుంది.'), [[T('Sign out', 'సైన్ అవుట్'), () => { closeSheet(); out() }], [T('Cancel', 'వద్దు'), closeSheet, 'alt']]);
$('b-del').onclick = () => sheet('Delete account?', 'Your name, email, requests and choices will be removed from this phone. The ringtone you set stays until you change it.', [['Delete account', () => { closeSheet(); out() }], ['Keep my account', closeSheet, 'alt']]);
$('b-feed').onclick = () => N.mail('Pilupu feedback', `\n\nVersion ${info.version}, ${info.phone}, Android ${info.android}`);
$('b-test').onclick = () => { $('t-notes').replaceChildren(...JSON.parse(N.notes()).map(([kind, w, te, en]) => { const b = el('button', 'set'), s = el('span'); s.append(el('div', 'small', w), el('div', '', te), el('div', 'small', en)); b.append(s, icon('go')); b.onclick = () => { if (!me.noti) return N.askNoti(); N.testNote(kind) }; return b })); show('s-test') };
for (const b of all('[data-go]')) b.onclick = () => show(b.dataset.go); for (const b of all('[data-back]')) b.onclick = goBack; for (const b of all('[data-home]')) b.onclick = () => { stop(); $('q').value = ''; home() };

/* ---------- start ---------- */
$('ver').textContent = `Pilupu ${info.version}, test build`;
lang(); show(me.name ? 's-home' : 's-in', 1);
if (me.set && typeof me.set.no === 'number') { me.set.no = 'N' + String(me.set.no).padStart(4, '0'); save() } // version 0.2 kept plain numbers
const day = () => { const d = new Date(); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10) };
const mine = s => s.files && s.files.play && (s.use || 'ringtone') === 'ringtone' && (s.access || 'free') === 'free' && !(s.from && s.from > day()) && !(s.until && s.until < day()); // the app leaves out what it does not know
const fromCms = c => c.names.map(n => ({ no: n.id, en: n.name, te: (n.scripts && n.scripts.te) || n.name, alt: n.spellings || [], songs: n.songs.filter(mine).map(s => ({ v: s.version, file: 'online:' + s.files.play.key, sec: s.files.play.seconds || s.seconds || 30 })) })).filter(n => n.songs.length);
const fromBuild = (a, have) => a.map(r => { const no = String(r[0]).padStart(4, '0'); return { no: 'N' + no, en: r[1], te: r[2], alt: r[7], songs: ['a', 'b'].filter(v => have.includes(no + v)).map(v => ({ v: v.toUpperCase(), file: `songs/${no}${v}.mp3`, sec: r[v === 'a' ? 5 : 6] })) } });
const older = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0); return false };
function update(s) { if (s && s.min_version && older(info.version, s.min_version)) sheet(T('Please update Pilupu', 'Pilupu ను అప్‌డేట్ చేయండి'), s.update_text || T('This version is too old for the newest songs.', 'కొత్త పాటల కోసం కొత్త వెర్షన్ కావాలి.'), [[T('Update', 'అప్‌డేట్'), () => N.store()], [T('Later', 'తర్వాత'), closeSheet, 'alt']]) }
/** [again]: a newer list came while the app is open. What is on the screen stays; the home list is drawn again. */
let busy = Promise.resolve();
async function load(again) {
  let a = [], s = null;
  try { const r = await fetch('/data/catalog.json'); if (r.ok) { const c = await r.json(); a = fromCms(c); s = c.settings } } catch {}
  if (!a.length) { if (again) return; a = fromBuild(await (await fetch('names.json')).json(), await (await fetch('songs.json')).json()) }
  names = a; index = new Map(); build(); settle();
  if (again) { if (scr === 's-home') list(); else if (cur && ['s-found', 's-call'].includes(scr) && !now) { const n = names.find(x => x.no === cur.no); if (n && scr === 's-found') { const v = Math.max(0, Math.min(ver, n.songs.length - 1)); cur = n; trail.pop(); scr = ''; found(n); if (n.songs.length) pick(v) } } }
  else { if (me.name) { if (me.noti && !info.notiOn) { me.noti = false; save(); lang() } home() } N.ready() }
  update(s);
}
load();
}
