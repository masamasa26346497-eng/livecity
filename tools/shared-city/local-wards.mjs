// Issue #77: ユーザーPC(%LOCALAPPDATA%\LiveCity-3DTiles-Out-24 等)に既にある区別の変換済み3D Tilesを、読み取り専用で「検証→自動採用」する。
//   採用 = 既存本体の /ext-3dtiles/<ward>/ 経路(?ext45=1)へ localhost から配信すること。コピー・移動・書換え・外部送信・再変換は一切しない。
//   区ごとの整合検証(source.json / build-report.json / tileset.json extras / registry の区コード)を通った区だけ adopted。
//   足りない/食い違う区は unconfirmed / rejected とし、本体に偽建物を足さない(UI は従来どおり「未配信」)。
//   出力は匿名(区ID・件数・理由コードのみ。絶対パス・ユーザー名なし)。CI からユーザーPCは読めないため、実PCでの結果は launcher 実行時にのみ得られる。
import fs from 'node:fs'; import path from 'node:path';
const readJsonSafe = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return null; } };
const isDir = (d) => { try { return fs.statSync(d).isDirectory(); } catch { return false; } };
const NESTED = ['pc23'];
const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** 1 区ディレクトリの整合検証(読むのは小さな JSON 3 種 + tiles/ の件数のみ)。reasons は機械可読コード。 */
export function validateLocalWard(dir, ward) {
  const r = { ward: ward.id, code: ward.code, status: 'unconfirmed', reasons: [], buildings: null, tiles: null, checks: {} };
  const ts = readJsonSafe(path.join(dir, 'tileset.json')), src = readJsonSafe(path.join(dir, 'source.json')), br = readJsonSafe(path.join(dir, 'build-report.json')), vr = readJsonSafe(path.join(dir, 'verify-report.json'));
  if (!ts) r.reasons.push('tileset-missing'); if (!src) r.reasons.push('source-missing'); if (!br) r.reasons.push('build-report-missing');
  if (!ts || !src || !br) return r; // 3 種が揃わない区は採用しない(未確認)
  const tot = br.totals || {}, b = num(tot.buildings), sb = num(tot.sourceBuildings), uc = num(tot.uniqueCanonicalIds), sk = num(tot.skipped), ex = (ts.extras || {});
  r.buildings = b; r.tiles = num(br.selectedTiles) ?? num(ex.tiles);
  const bad = [];
  if (String(src.wardCode) !== ward.code) bad.push('wardCode-mismatch');
  if (src.wardId && src.wardId !== ward.id) bad.push('wardId-mismatch');
  if (!b || b <= 0) bad.push('buildings-zero-or-missing');
  if (b != null && sb != null && b !== sb) bad.push('buildings-vs-source');
  if (b != null && uc != null && b !== uc) bad.push('buildings-vs-uniqueCanonicalIds');
  if (sk != null && sk !== 0) bad.push('skipped-nonzero');
  if (ex.buildings != null && b != null && num(ex.buildings) !== b) bad.push('tileset-extras-vs-report');
  if (vr && (vr.ok === false || vr.pass === false || vr.passed === false)) bad.push('verify-report-failed');
  const td = path.join(dir, 'tiles'); const glb = isDir(td) ? fs.readdirSync(td).filter((f) => f.endsWith('.glb')).length : 0; r.glbFiles = glb;
  if (!glb) bad.push('no-glb-tiles');
  r.checks = { sourceYear: /2024/.test(String(src.source || '')) ? 'plateau-2024' : /2025/.test(String(src.source || '')) ? 'plateau-2025-claimed' : 'unknown', verifyReport: vr ? 'present' : 'missing', skipped: sk, sentinelHeightFallbacks: num(tot.heightFallbacks) };
  if (bad.length) { r.status = 'rejected'; r.reasons.push(...bad); } else { r.status = 'adopted'; if (!vr) r.reasons.push('verify-report-missing(採用するが検証証跡は無い)'); }
  return r;
}

/** tiles root(直下と pc23/ 配下)から区を探す。同一区の複数 attempt は最大 attempt を採用候補にする。 */
export function discoverLocalWards({ tilesRoot, layersRoot, registry }) {
  const out = { schema: 'livecity-local-wards/1', readOnly: true, wards: [], adopted: [], rejected: [], unconfirmed: [], notFound: [], totals: { adoptedBuildings: 0 } };
  const byId = new Map(registry.wards.map((w) => [w.id, w])); const cand = new Map();
  if (tilesRoot && isDir(tilesRoot)) {
    const scan = (base) => { let es = []; try { es = fs.readdirSync(base, { withFileTypes: true }); } catch { /* noop */ } for (const e of es) {
      if (!e.isDirectory() || e.name.startsWith('.')) continue; if (base === tilesRoot && NESTED.includes(e.name)) { scan(path.join(base, e.name)); continue; }
      const m = /^(?:osaka-)?(.+?)(?:-a(\d+))?$/.exec(e.name); const w = m && byId.get(m[1]); if (!w) continue; const at = m[2] ? +m[2] : 0; const prev = cand.get(w.id);
      if (!prev || at >= prev.attempt) cand.set(w.id, { w, dir: path.join(base, e.name), attempt: at }); } };
    scan(tilesRoot);
  }
  for (const w of registry.wards) {
    const c = cand.get(w.id);
    if (!c) { out.notFound.push(w.id); out.wards.push({ ward: w.id, code: w.code, status: 'not-found', reasons: ['no-directory'] }); continue; }
    const v = validateLocalWard(c.dir, w); v.attempt = c.attempt; v.dir = c.dir; // dir は出力前に除去(内部用)
    const ld = layersRoot && path.join(layersRoot, 'osaka-' + w.id, 'layers'); const ld2 = layersRoot && path.join(layersRoot, w.id, 'layers');
    const lay = [ld, ld2].find((d) => d && isDir(d) && fs.existsSync(path.join(d, 'layers-report.json'))); v.layersDir = lay || null; v.hasLayers = !!lay;
    out.wards.push(v); (v.status === 'adopted' ? out.adopted : v.status === 'rejected' ? out.rejected : out.unconfirmed).push(w.id); if (v.status === 'adopted') out.totals.adoptedBuildings += v.buildings;
  }
  out.totals.wardsAdopted = out.adopted.length; out.totals.wardsRejected = out.rejected.length; out.totals.wardsUnconfirmed = out.unconfirmed.length; out.totals.wardsNotFound = out.notFound.length;
  return out;
}
/** 匿名サマリ(絶対パスを含めない) */
export function anonymize(d) { return { ...d, wards: d.wards.map(({ dir, layersDir, ...r }) => r) }; }
/** createMainServer の localWards 引数へ(採用区のみ) */
export function toServerWards(d) { return d.wards.filter((w) => w.status === 'adopted').map((w) => ({ id: w.ward, code: w.code, dir: w.dir, layersDir: w.layersDir, buildings: w.buildings })); }
