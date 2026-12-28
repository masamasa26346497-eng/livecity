// Issue #75 第20段階: 依存なしの S3 互換クライアント(SigV4・path-style・node:crypto + fetch のみ)。city-vault の Backend 契約(put/get/head/list/getTagged/putIf)を実装。
// 安全: 既定で endpoint は loopback(127.0.0.1/localhost/::1)のみ許可。実 Cloudflare R2 等の外部ホストは LIVECITY_VAULT_ALLOW_REMOTE=yes が無い限り拒否(本ジョブでは使わない)。
// 秘密値(access key / secret)はエラー文・ログ・JSON に出さない。
import crypto from 'node:crypto';
const hmac = (k, d) => crypto.createHmac('sha256', k).update(d).digest();
const hex = (b) => crypto.createHash('sha256').update(b).digest('hex');
const enc = (s) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const encPath = (p) => p.split('/').map(enc).join('/');
export const isLoopbackHost = (h) => ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(h);

export function signV4({ method, host, path, query = '', headers = {}, payloadHash, accessKeyId, secretAccessKey, region = 'auto', service = 's3', now = new Date() }) {
  const amz = now.toISOString().replace(/[:-]|\.\d{3}/g, ''), day = amz.slice(0, 8);
  const h = { ...headers, host, 'x-amz-date': amz, 'x-amz-content-sha256': payloadHash };
  const names = Object.keys(h).map((k) => k.toLowerCase()).sort();
  const lc = Object.fromEntries(Object.entries(h).map(([k, v]) => [k.toLowerCase(), String(v).trim()]));
  const canon = [method, path, query, names.map((n) => `${n}:${lc[n]}\n`).join(''), names.join(';'), payloadHash].join('\n');
  const scope = `${day}/${region}/${service}/aws4_request`, sts = ['AWS4-HMAC-SHA256', amz, scope, hex(canon)].join('\n');
  const key = hmac(hmac(hmac(hmac('AWS4' + secretAccessKey, day), region), service), 'aws4_request');
  const sig = crypto.createHmac('sha256', key).update(sts).digest('hex');
  return { ...lc, authorization: `AWS4-HMAC-SHA256 Credential=${accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${sig}` };
}

export class S3Backend {
  constructor({ endpoint, bucket, accessKeyId, secretAccessKey, region = 'auto', fetchImpl = fetch, maxRetries = 2 }) {
    const u = new URL(endpoint); this.url = u; this.bucket = bucket;
    if (!isLoopbackHost(u.hostname) && process.env.LIVECITY_VAULT_ALLOW_REMOTE !== 'yes') throw new Error('S3 endpoint は loopback のみ許可(外部ホストは別承認 LIVECITY_VAULT_ALLOW_REMOTE=yes が必要。本ビルドでは未使用)');
    if (!/^[a-z0-9][a-z0-9.-]{1,61}$/.test(bucket || '')) throw new Error('bucket 名が不正');
    Object.defineProperty(this, '_cred', { value: { accessKeyId, secretAccessKey }, enumerable: false }); // JSON/ログに出ない
    this.region = region; this.fetch = fetchImpl; this.maxRetries = maxRetries; this.puts = 0; this.gets = 0; this.heads = 0; this.lists = 0; this.bytesPut = 0; this.failAfterPuts = null; this.retries = 0;
  }
  async _req(method, key, { query = '', body, headers = {} } = {}) {
    const path = '/' + this.bucket + (key ? '/' + encPath(key) : ''), payload = body || Buffer.alloc(0), ph = hex(payload);
    for (let a = 0; ; a++) {
      const sh = signV4({ method, host: this.url.host, path, query, headers, payloadHash: ph, region: this.region, ...this._cred });
      let res; try { res = await this.fetch(`${this.url.origin}${path}${query ? '?' + query : ''}`, { method, headers: sh, body: body && method === 'PUT' ? body : undefined }); } catch (e) { if (a < this.maxRetries) { this.retries++; continue; } throw new Error('S3 通信失敗: ' + e.message); }
      if (res.status >= 500 && a < this.maxRetries) { this.retries++; await res.arrayBuffer(); continue; }
      return res;
    }
  }
  async put(key, buf) {
    if (this.failAfterPuts != null && this.puts >= this.failAfterPuts) throw new Error('INJECTED put failure');
    const r = await this._req('PUT', key, { body: buf, headers: { 'content-type': 'application/octet-stream' } }); if (r.status !== 200) throw new Error('S3 PUT 失敗: ' + r.status); await r.arrayBuffer(); this.puts++; this.bytesPut += buf.length;
  }
  async putIf(key, buf, expectTag) {
    const r = await this._req('PUT', key, { body: buf, headers: expectTag ? { 'if-match': expectTag } : { 'if-none-match': '*' } }); await r.arrayBuffer();
    if (r.status === 412 || r.status === 409) { const { VaultConflict } = await import('./city-vault.mjs'); throw new VaultConflict(key); }
    if (r.status !== 200) throw new Error('S3 条件付き PUT 失敗: ' + r.status); this.puts++; this.bytesPut += buf.length;
  }
  async get(key) { this.gets++; const r = await this._req('GET', key); if (r.status === 404) { await r.arrayBuffer(); return null; } if (r.status !== 200) throw new Error('S3 GET 失敗: ' + r.status); return Buffer.from(await r.arrayBuffer()); }
  async getTagged(key) { this.gets++; const r = await this._req('GET', key); if (r.status === 404) { await r.arrayBuffer(); return null; } if (r.status !== 200) throw new Error('S3 GET 失敗: ' + r.status); return { buf: Buffer.from(await r.arrayBuffer()), tag: r.headers.get('etag') }; }
  async head(key) { this.heads++; const r = await this._req('HEAD', key); if (r.status === 404) return null; if (r.status !== 200) throw new Error('S3 HEAD 失敗: ' + r.status); return { bytes: Number(r.headers.get('content-length')) }; }
  async list(prefix) {
    this.lists++; const out = []; let tok = '';
    for (;;) {
      const q = ['list-type=2', 'prefix=' + enc(prefix.replace(/\/?$/, '/')), ...(tok ? ['continuation-token=' + enc(tok)] : [])].sort().join('&');
      const r = await this._req('GET', '', { query: q }); if (r.status !== 200) throw new Error('S3 LIST 失敗: ' + r.status); const x = await r.text();
      for (const m of x.matchAll(/<Key>([^<]*)<\/Key>/g)) out.push(m[1].replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
      const n = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(x); if (!n) break; tok = n[1];
    }
    return out;
  }
}
