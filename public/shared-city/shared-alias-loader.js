// Issue #77 ②: ?shared=1（既定OFF・localhost 限定）。本体が読む論理パス(ext-3dtiles/…)の取得だけを、共通基盤の内容ハッシュ URL へ差し替える薄い層。
//   - 描画エンジン・補完(?supplement=1)・wardgroups・座標(znorth-neg-v1)は変更しない。Cesium には論理 URL のまま見せる
//     (tileset.json 内の相対 URI は論理パスで解決され、取得の瞬間だけ alias 表で hash URL に置換される。GLB/ids/attrs のバイトは不変)。
//   - alias 表は tools/shared-city/build-ext45-aliases.mjs が ext45-adapter から生成(ext-3dtiles/shared-aliases.json)。
//   - alias 表が無い/不正/未登録パス: 従来経路へそのまま通す(fail-open は「従来経路」であり、別データではない)。件数は window.__lcShared に記録。
//   - 同一オリジン相対 URL のみ。.. / スキーム / 絶対パスを含む alias は表ごと拒否。
export const ALIAS_SCHEMA = 'livecity.shared-aliases/1';
const HASH_URL = /^a\/[a-z0-9-]+\/[0-9a-f]{16}(\.[a-z0-9]+)?$/;
const LOGICAL = /^ext-3dtiles\/[A-Za-z0-9_\-\/.]+$/;

/** 表の検証。戻り値 { ok, reason?, table? }。 */
export function validateAliasTable(t) {
  if (!t || t.schema !== ALIAS_SCHEMA) return { ok: false, reason: 'schema' };
  if (t.coordinateConvention !== 'znorth-neg-v1') return { ok: false, reason: 'coordinateConvention' };
  if (typeof t.urlBase !== 'string' || !/^[A-Za-z0-9_\-]+(\/[A-Za-z0-9_\-]+)*\/$/.test(t.urlBase)) return { ok: false, reason: 'urlBase' };
  if (!t.aliases || typeof t.aliases !== 'object') return { ok: false, reason: 'aliases' };
  const m = new Map();
  for (const [k, v] of Object.entries(t.aliases)) {
    if (!LOGICAL.test(k) || k.includes('..') || !v || !HASH_URL.test(v.url || '')) return { ok: false, reason: 'bad-alias:' + k.slice(0, 80) };
    m.set(k, v);
  }
  return { ok: true, table: { urlBase: t.urlBase, map: m, count: m.size } };
}

/** URL(絶対/相対) → 論理パス。同一オリジンでなければ null。pageBase はページ URL(location.href)。 */
export function toLogical(url, pageBase) {
  let u; try { u = new URL(typeof url === 'string' ? url : (url && url.url) || String(url), pageBase); } catch { return null; }
  const p = new URL(pageBase);
  if (u.origin !== p.origin) return null;
  const dir = new URL('.', p).pathname;
  if (!u.pathname.startsWith(dir)) return null;
  const rel = decodeURIComponent(u.pathname.slice(dir.length));
  return rel.startsWith('ext-3dtiles/') ? rel : null;
}

export function createResolver(table, pageBase) {
  return (url) => { const l = toLogical(url, pageBase); if (l === null) return null; const e = table.map.get(l); return e ? { logical: l, url: table.urlBase + e.url, sha256: e.sha256 } : { logical: l, url: null }; };
}

/** 取得ログ付きでインストール。win は window 相当(テスト用に差し替え可)。 */
export async function installSharedAliases({ win = window, aliasUrl = 'ext-3dtiles/shared-aliases.json', fetchImpl = null } = {}) {
  const S = win.__lcShared = { enabled: true, state: 'loading', aliasCount: 0, hits: 0, misses: 0, passthrough: 0, errors: [], byKind: {}, missPaths: [], hitSample: [], urlBase: null, installedAt: null };
  const origFetch = fetchImpl || win.fetch.bind(win);
  try {
    const r = await origFetch(aliasUrl, { cache: 'no-cache' });
    if (!r.ok) throw new Error('alias table HTTP ' + r.status);
    const v = validateAliasTable(await r.json());
    if (!v.ok) throw new Error('alias table invalid: ' + v.reason);
    const resolve = createResolver(v.table, win.location.href);
    S.aliasCount = v.table.count; S.urlBase = v.table.urlBase;
    const note = (res) => {
      if (!res) { S.passthrough++; return null; }
      if (!res.url) { S.misses++; if (S.missPaths.length < 50) S.missPaths.push(res.logical); return null; }
      S.hits++; const k = (res.url.split('/')[1]) || '?'; S.byKind[k] = (S.byKind[k] || 0) + 1; if (S.hitSample.length < 8) S.hitSample.push(res.logical + ' -> ' + res.url);
      return res.url;
    };
    win.fetch = function (input, init) {
      const method = ((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (method !== 'GET' && method !== 'HEAD') return origFetch(input, init);
      const to = note(resolve(typeof input === 'string' || input instanceof win.URL ? String(input) : input && input.url));
      return origFetch(to ? (typeof input === 'string' || input instanceof win.URL ? to : new win.Request(to, input)) : input, init);
    };
    const XOpen = win.XMLHttpRequest.prototype.open;
    win.XMLHttpRequest.prototype.open = function (method, url, ...rest) {
      if (String(method).toUpperCase() === 'GET') { const to = note(resolve(String(url))); if (to) { this.__lcLogical = String(url); return XOpen.call(this, method, to, ...rest); } }
      return XOpen.call(this, method, url, ...rest);
    };
    S.state = 'ready'; S.installedAt = Date.now();
  } catch (e) { S.state = 'error'; S.errors.push(String(e && e.message || e)); try { console.error('[shared] 共通配信を有効化できません。従来経路のまま続行します:', S.errors[0]); } catch {} }
  return S;
}
