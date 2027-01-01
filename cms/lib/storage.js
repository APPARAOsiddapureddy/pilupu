// Where song files live. With S3_CODE or S3_BUCKET set: Amazon S3 (or any S3-compatible store).
// Without it: the data folder on a computer, for trying things out, or nowhere on Vercel, which has no disk of its own.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { Oops } from '../web/core.js';

const FOREVER = 'public, max-age=31536000, immutable';

/** Reads the one line that aws/setup.sh prints: bucket, region and the CMS key. */
export function readCode(text) {
  const m = /PILUPU1-([A-Za-z0-9+/=]+)/.exec(String(text).replace(/\s+/g, '')); if (!m) return null;
  const [bucket, region, id, key, ...rest] = Buffer.from(m[1], 'base64').toString().split('\n');
  return !rest.length && /^[a-z0-9.-]{3,63}$/.test(bucket) && /^[a-z]{2}(-[a-z]+)+-\d$/.test(region) && /^[A-Z0-9]{16,128}$/.test(id) && /^[A-Za-z0-9/+=]{30,}$/.test(key || '') ? { bucket, region, id, key } : null;
}

export async function openStorage(env, dataDir, secret) {
  const code = env.S3_CODE ? readCode(env.S3_CODE) : null; if (env.S3_CODE && !code) throw new Oops('S3_CODE is not the whole line. Copy it again, from PILUPU1- to its end.', 503);
  if (code || env.S3_BUCKET) {
    const { S3Client, PutObjectCommand, HeadObjectCommand, GetObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3'), { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
    // S3_* names come first. On Vercel, Neon adds AWS_* values for its own storage (and AWS_ENDPOINT_URL_S3 with them): those keys cannot open our bucket.
    const own = !env.AWS_ENDPOINT_URL_S3, id = env.S3_ACCESS_KEY_ID || own && env.AWS_ACCESS_KEY_ID, key = env.S3_SECRET_ACCESS_KEY || own && env.AWS_SECRET_ACCESS_KEY;
    const Bucket = code?.bucket || env.S3_BUCKET, region = code?.region || env.S3_REGION || own && env.AWS_REGION || 'ap-south-1', endpoint = env.S3_ENDPOINT || undefined;
    // Only the keys given to the CMS, never ~/.aws or a profile: on a shared computer those may belong to another (office) account.
    // A local S3-compatible test server (S3_ENDPOINT) may still use the library's own lookup.
    const credentials = code ? { accessKeyId: code.id, secretAccessKey: code.key } : id && key ? { accessKeyId: id, secretAccessKey: key } : null;
    if (!credentials && !endpoint) throw new Oops(`S3_BUCKET is set, but S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY are not. Add both ${env.VERCEL ? 'in Vercel and deploy again' : 'to .env: the CMS never borrows keys from ~/.aws'}.`, 503);
    // WHEN_REQUIRED: otherwise the upload links carry an empty-file checksum and S3 refuses every browser upload.
    // The address is always given: otherwise the library follows AWS_ENDPOINT_URL_S3, which Neon sets on Vercel for its own storage.
    const s3 = new S3Client({ region, endpoint: endpoint || `https://s3.${region}.amazonaws.com`, ...(credentials && { credentials }), forcePathStyle: !!endpoint, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' });
    const direct = endpoint ? `${endpoint.replace(/\/$/, '')}/${Bucket}` : `https://${Bucket}.s3.${region}.amazonaws.com`, base = (env.PUBLIC_FILES_URL || direct).replace(/\/$/, '');
    return {
      kind: 's3', bucket: Bucket, region, base, origins: [...new Set([new URL(base).origin, new URL(direct).origin])],
      url: k => `${base}/${k}`,
      uploadLink: async (key, type) => ({ method: 'PUT', url: await getSignedUrl(s3, new PutObjectCommand({ Bucket, Key: key, ContentType: type }), { expiresIn: 3600, signableHeaders: new Set(['content-type']) }), headers: { 'Content-Type': type, 'Cache-Control': FOREVER } }),
      size: async key => { try { return (await s3.send(new HeadObjectCommand({ Bucket, Key: key }))).ContentLength } catch (e) { if (e.$metadata?.httpStatusCode === 404) return null; throw e } },
      put: (key, data, type, o = {}) => s3.send(new PutObjectCommand({ Bucket, Key: key, Body: data, ContentType: type, CacheControl: o.cache || FOREVER, ContentEncoding: o.encoding })),
      get: async key => { try { return Buffer.from(await (await s3.send(new GetObjectCommand({ Bucket, Key: key }))).Body.transformToByteArray()) } catch (e) { if (e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404) return null; throw e } },
      remove: key => s3.send(new DeleteObjectCommand({ Bucket, Key: key })),
    };
  }
  if (env.VERCEL) { const no = async () => { throw new Oops('S3 is not connected yet, so songs cannot be saved.', 503) }; return { kind: 'none', bucket: '', region: '', base: '', origins: [], url: () => '', uploadLink: no, size: no, put: no, get: no, remove: no } }
  const root = path.join(dataDir, 'files'), sign = (k, t) => crypto.createHmac('sha256', secret).update(`${k}|${t}`).digest('hex'), at = k => { const p = path.join(root, k); if (!p.startsWith(root + path.sep) || k.includes('..')) throw new Error('bad key'); return p };
  return {
    kind: 'disk', bucket: '', region: '', base: '/files', origins: [], url: k => `/files/${k}`,
    uploadLink: async (key, type) => { const t = Date.now() + 36e5; return { method: 'PUT', url: `/upload/${key}?t=${t}&s=${sign(key, t)}`, headers: { 'Content-Type': type } } },
    receive: async (key, q, req) => { const s = Buffer.from(String(q.get('s') || '')), good = Buffer.from(sign(key, q.get('t'))); if (+q.get('t') < Date.now() || s.length !== good.length || !crypto.timingSafeEqual(s, good)) return false; fs.mkdirSync(path.dirname(at(key)), { recursive: true }); let n = 0; await pipeline(req, async function* (src) { for await (const c of src) { n += c.length; if (n > 60e6) throw new Error('too big'); yield c } }, fs.createWriteStream(at(key))); return true },
    size: async key => fs.existsSync(at(key)) ? fs.statSync(at(key)).size : null,
    put: async (key, data) => { fs.mkdirSync(path.dirname(at(key)), { recursive: true }); fs.writeFileSync(at(key), data) },
    get: async key => fs.existsSync(at(key)) ? fs.readFileSync(at(key)) : null, remove: async key => fs.rmSync(at(key), { force: true }), path: at,
  };
}
