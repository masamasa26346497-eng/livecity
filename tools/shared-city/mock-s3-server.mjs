// Issue #75 第20段階: テスト専用のローカル S3 互換モックサーバー(loopback 127.0.0.1 のみ・ダミー資格情報・メモリ/一時ディレクトリ保存)。
// 実 S3/R2 ではない。SigV4 を検証し(署名不一致は 403)、PUT(If-Match/If-None-Match)・GET・HEAD・LIST v2(ページング)・ETag を実装。fault 注入付き。
import http from 'node:http'; import crypto from 'node:crypto'; import { signV4 } from './s3-client.mjs';
export function startMockS3({ bucket = 'test-bucket', accessKeyId = 'DUMMYKEYID', secretAccessKey = 'DUMMYSECRET', pageSize = 1000 } = {}) {
  const store = new Map(), stats = { put: 0, get: 0, head: 0, list: 0, forbidden: 0, precondFailed: 0 }, fault = { failNextPuts: 0, status: 500, dropPutAfter: null };
  const etag = (b) => '"' + crypto.createHash('md5').update(b).digest('hex') + '"';
  const srv = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c); const body = Buffer.concat(chunks);
    const u = new URL(req.url, 'http://x'); const ph = req.headers['x-amz-content-sha256'];
    if (!ph || crypto.createHash('sha256').update(body).digest('hex') !== ph) { stats.forbidden++; res.writeHead(400).end('bad payload hash'); return; }
    const hdr = {}; for (const k of (/SignedHeaders=([^,]+)/.exec(req.headers.authorization || '') || [, ''])[1].split(';')) if (k && k !== 'host' && k !== 'x-amz-date' && k !== 'x-amz-content-sha256') hdr[k] = req.headers[k];
    const q = [...u.searchParams.entries()].map(([k, v]) => [k, v]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase())).join('&');
    const amz = req.headers['x-amz-date']; const exp = signV4({ method: req.method, host: req.headers.host, path: u.pathname, query: q, headers: hdr, payloadHash: ph, accessKeyId, secretAccessKey, now: new Date(Date.UTC(+amz.slice(0, 4), +amz.slice(4, 6) - 1, +amz.slice(6, 8), +amz.slice(9, 11), +amz.slice(11, 13), +amz.slice(13, 15))) });
    if (exp.authorization !== req.headers.authorization) { stats.forbidden++; res.writeHead(403).end('SignatureDoesNotMatch'); return; }
    const parts = decodeURIComponent(u.pathname).split('/').filter(Boolean); if (parts[0] !== bucket) { res.writeHead(404).end(); return; } const key = parts.slice(1).join('/');
    if (req.method === 'PUT') {
      stats.put++; if (fault.failNextPuts > 0) { fault.failNextPuts--; res.writeHead(fault.status).end(); return; }
      const cur = store.get(key), im = req.headers['if-match'], inm = req.headers['if-none-match'];
      if ((inm === '*' && cur) || (im && (!cur || cur.etag !== im))) { stats.precondFailed++; res.writeHead(412).end(); return; }
      store.set(key, { body, etag: etag(body) }); res.writeHead(200, { etag: store.get(key).etag }).end(); return;
    }
    if (req.method === 'GET' && !key) {
      stats.list++; const prefix = u.searchParams.get('prefix') || '', tok = u.searchParams.get('continuation-token') || ''; const keys = [...store.keys()].filter((k) => k.startsWith(prefix) && k > tok).sort(); const page = keys.slice(0, pageSize), more = keys.length > pageSize;
      const x = '<?xml version="1.0"?><ListBucketResult>' + page.map((k) => `<Contents><Key>${k.replace(/&/g, '&amp;')}</Key></Contents>`).join('') + (more ? `<IsTruncated>true</IsTruncated><NextContinuationToken>${page[page.length - 1]}</NextContinuationToken>` : '<IsTruncated>false</IsTruncated>') + '</ListBucketResult>';
      res.writeHead(200, { 'content-type': 'application/xml' }).end(x); return;
    }
    const o = store.get(key); if (req.method === 'GET') stats.get++; else if (req.method === 'HEAD') stats.head++;
    if (!o) { res.writeHead(404).end(); return; }
    res.writeHead(200, { etag: o.etag, 'content-length': o.body.length }).end(req.method === 'HEAD' ? undefined : o.body);
  });
  return new Promise((resolve) => srv.listen(0, '127.0.0.1', () => resolve({ endpoint: `http://127.0.0.1:${srv.address().port}`, bucket, accessKeyId, secretAccessKey, store, stats, fault, close: () => new Promise((r) => srv.close(r)) })));
}
