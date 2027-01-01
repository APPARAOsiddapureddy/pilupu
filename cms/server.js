// Runs the CMS on a computer.  npm start   (settings come from the environment, see .env.example)
import http from 'node:http';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { create } from './lib/cms.js';

export async function start(env = process.env) {
  const cms = create(env); await cms.ready(); const server = http.createServer(cms.handle), timer = setInterval(() => cms.backup().catch(e => console.error('Backup failed:', e.message)), 10 * 6e4); timer.unref();
  await new Promise((ok, no) => server.once('error', no).listen(+(env.PORT ?? 8080), env.HOST || '127.0.0.1', ok)); // only this computer, unless HOST says otherwise
  console.log(`Pilupu CMS on port ${server.address().port}. Songs: ${cms.storage.kind === 's3' ? 'S3 bucket ' + cms.storage.bucket : 'this computer (connect S3 to keep them online)'}.`);
  return { port: server.address().port, core: cms.core, storage: cms.storage, backup: cms.backup, close: async () => { clearInterval(timer); server.close(); server.closeAllConnections?.(); await cms.close() } };
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const s = await start().catch(e => { console.error(e.message); process.exit(1) }); for (const x of ['SIGTERM', 'SIGINT']) process.on(x, () => s.close().then(() => process.exit(0)));
}
