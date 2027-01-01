// People sign in with email and password. Passwords are kept only as scrypt hashes.
import crypto from 'node:crypto';
import { Oops } from '../web/core.js';

const hash = (pw, salt = crypto.randomBytes(16).toString('hex')) => `${salt}:${crypto.scryptSync(pw, salt, 32).toString('hex')}`;
const good = (pw, h) => { const [salt, x] = h.split(':'); return crypto.timingSafeEqual(Buffer.from(x, 'hex'), crypto.scryptSync(pw, salt, 32)) };
const sha = s => crypto.createHash('sha256').update(s).digest('hex'), DUMMY = hash('nobody');

export function openAuth(core, env) {
  const WEEK = 7 * 864e5, put = u => { core.users.set(u.email, u); core.persist('users', u.email, u) }, mail = e => String(e || '').trim().toLowerCase();
  const check = pw => { if (String(pw || '').length < 10) throw new Oops('Use a password of 10 or more characters.') };
  const first = mail(env.ADMIN_EMAIL);
  return {
    /** Makes the first owner. Returns false when there is nobody who could sign in. */
    setup() { if (first && ![...core.users.values()].some(u => u.role === 'owner')) { check(env.ADMIN_PASSWORD); put({ email: first, role: 'owner', pass: hash(env.ADMIN_PASSWORD), sessions: {}, on: true }) } return core.users.size > 0 },
    /** Says who it is when the password is right. */
    knows(email, pw) { const u = core.users.get(mail(email)), ok = good(String(pw || ''), u?.pass || DUMMY); if (!u || !u.on || !ok) throw new Oops('Wrong email or password.', 401); return u.email },
    open(email) { const u = core.users.get(email), now = Date.now(); if (!u?.on) throw new Oops('Wrong email or password.', 401); const token = crypto.randomBytes(32).toString('hex'), sessions = Object.fromEntries(Object.entries(u.sessions).filter(([, t]) => t > now).slice(-9)); sessions[sha(token)] = now + WEEK; put({ ...u, sessions }); return { token, email, role: u.role } },
    who(token) { if (!token) return null; const h = sha(token); if (env.API_TOKEN && env.API_TOKEN.length >= 24 && crypto.timingSafeEqual(Buffer.from(h), Buffer.from(sha(env.API_TOKEN)))) return { email: 'Claude', role: 'editor' }; for (const u of core.users.values()) if (u.on && u.sessions[h] > Date.now()) return { email: u.email, role: u.role }; return null },
    logout(token) { const h = sha(token); for (const u of core.users.values()) if (u.sessions[h]) { const { [h]: _, ...sessions } = u.sessions; put({ ...u, sessions }) } },
    list: () => [...core.users.values()].map(u => ({ email: u.email, role: u.role, on: u.on })),
    save({ email, role, password, on = true }, by) {
      email = mail(email); if (!/^\S+@\S+\.\S+$/.test(email)) throw new Oops('Type a full email address.'); if (!['owner', 'editor', 'checker'].includes(role)) throw new Oops('Choose a role.');
      const old = core.users.get(email); if (!old || password) check(password);
      if (old?.role === 'owner' && (role !== 'owner' || !on) && [...core.users.values()].filter(u => u.role === 'owner' && u.on).length < 2) throw new Oops('The CMS needs at least one owner.');
      put({ email, role, on: !!on, pass: password ? hash(password) : old.pass, sessions: password || !on ? {} : old.sessions }); core.log_(by, `Saved team member ${email} (${role})`);
    },
  };
}
