// First start on a Mac or PC: asks for the setup code from AWS and the first owner, checks S3, and writes .env.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { openStorage, readCode } from './lib/storage.js';

const HERE = path.dirname(fileURLToPath(import.meta.url)), ENV = path.join(HERE, '.env'), mac = process.platform === 'darwin';
const tty = process.stdin.isTTY; let feed = null;
/** Asks one question. Hidden answers show nothing while typing. */
async function ask(q, hidden) {
  if (!tty) { feed ||= fs.readFileSync(0, 'utf8').split('\n'); process.stdout.write(q + '\n'); if (!feed.length) throw new Error('No more answers.'); return feed.shift().trim() }
  const out = Object.assign(Object.create(process.stdout), { write: (s, ...a) => hidden && rl.asked ? true : process.stdout.write(s, ...a) }), rl = readline.createInterface({ input: process.stdin, output: out, terminal: true, historySize: 0 });
  return new Promise((ok, no) => { rl.on('SIGINT', () => { rl.close(); process.stdout.write('\n'); process.exit(130) }); rl.on('close', () => no(new Error('Closed.'))); const lines = q.split('\n'), last = lines.pop() + ' '; if (lines.length) process.stdout.write(lines.join('\n') + '\n'); const done = a => { ok(a.trim()); rl.close(); if (hidden) process.stdout.write('\n') }; if (hidden) { process.stdout.write(last); rl.asked = true; rl.question('', done) } else rl.question(last, done) });
}
async function works(c) {
  const env = { S3_BUCKET: c.bucket, AWS_REGION: c.region, S3_ENDPOINT: process.env.S3_ENDPOINT }; process.env.AWS_ACCESS_KEY_ID = c.id; process.env.AWS_SECRET_ACCESS_KEY = c.key; delete process.env.AWS_SESSION_TOKEN;
  const s = await openStorage(env, HERE, 'x'), k = 'catalog/first-start.txt'; await s.put(k, Buffer.from('ok'), 'text/plain', { cache: 'no-store' }); const r = await fetch(s.url(k)); await s.remove(k); if (!r.ok) throw new Error(`phones cannot read the bucket (${r.status})`);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url) && !fs.existsSync(ENV)) {
  console.log('\nPILUPU CMS, FIRST START\n\nStep 1. Connect S3.\nSign in to AWS in your browser first. Then press Enter here: the AWS commands are copied for you and AWS CloudShell opens.\nClick into the black CloudShell window, press Cmd+V, choose Paste, and press Enter. It takes about two minutes.\n');
  await ask('Press Enter when you are signed in to AWS.');
  const script = `cat > pilupu-setup.sh <<'PILUPU_END'\n${fs.readFileSync(path.join(HERE, 'aws/setup.sh'), 'utf8')}PILUPU_END\nbash pilupu-setup.sh\n`;
  if (mac) { spawnSync('pbcopy', { input: script }); spawnSync('open', ['https://console.aws.amazon.com/cloudshell/home?region=ap-south-1']) } else { fs.writeFileSync(path.join(HERE, 'paste-in-cloudshell.txt'), script); console.log('Paste the text of paste-in-cloudshell.txt into AWS CloudShell.') }
  let c; for (;;) {
    c = readCode(await ask('\nPaste the line that starts with PILUPU1- and press Enter (nothing shows while you paste):', true)); if (!c) { console.log('That is not the whole line. Copy it again, from PILUPU1- to its end.'); continue }
    process.stdout.write('Checking S3... '); let err; for (let i = 0; i < 6; i++) { try { await works(c); err = null; break } catch (e) { err = e; await new Promise(r => setTimeout(r, 4000)) } } if (!err) { console.log(`works. Bucket: ${c.bucket}`); break } console.log(`not working yet: ${err.name === 'Error' ? '' : err.name + ' '}${err.message}`);
  }
  console.log('\nStep 2. Your sign-in for the CMS. Choose a new password, not your email password.\n'); let mail, pass;
  do mail = await ask('Your email:'); while (!/^\S+@\S+\.\S+$/.test(mail) && !console.log('Type a full email address.'));
  for (;;) { pass = await ask('New password, 10 or more characters (hidden):', true); if (pass.length < 10) { console.log('Too short.'); continue } if (await ask('Same password again:', true) === pass) break; console.log('They are not the same.') }
  const q = v => { if (/[\n\r]/.test(v)) throw new Error('bad value'); return !v.includes("'") ? `'${v}'` : !v.includes('"') ? `"${v}"` : `\`${v}\`` };
  if (/'/.test(pass) && /"/.test(pass) && /`/.test(pass)) throw new Error('Choose a password without all three kinds of quote marks.');
  fs.writeFileSync(ENV, `ADMIN_EMAIL=${q(mail)}\nADMIN_PASSWORD=${q(pass)}\nS3_BUCKET=${c.bucket}\nAWS_REGION=${c.region}\nAWS_ACCESS_KEY_ID=${c.id}\nAWS_SECRET_ACCESS_KEY=${c.key}\nPUBLIC_FILES_URL=\nAPI_TOKEN=\nCMS_DOMAIN=\n`, { mode: 0o600 });
  if (mac) try { execFileSync('pbcopy', { input: '' }) } catch {} // the setup code must not stay in the clipboard
  console.log('\nSaved on this computer.'); process.exit(0);
}
