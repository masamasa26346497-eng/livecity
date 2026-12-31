#!/usr/bin/env node
// 24区検収表(匿名・集計のみ)。docs/supplement/ward24-manifest.json と各区の匿名集計から生成する。
//   node tools/supplement/ward24-acceptance.mjs --out docs/supplement/ward24-acceptance.md
// 独立ゲート(各 pass/fail/unmeasured)。未測定は「未測定」であり 0 ではない。分母0(0/0)は pass にしない。
// complete は全ゲート pass の区のみ。CI(headless SwiftShader)は実GPUではないため windowsGpu ゲートは CI では pass にならない。
// 注意: inWardTotals はチャンク間で同一Overture候補を重複計上し得る。表にはチャンク横断で一意化した unique 値を使い、inWardTotals とは区別する。
import fs from 'node:fs';
import { isMainModule } from '../lib/paths.js';
// 初回/安定後の表記。数値フィールドが欠落(undefined/非有限)なら「undefined」と書かず「集計値なし(未取得)」にし、過去の持続件数は履歴として保持する。再検査は累計に二重加算しない。
export const fvsText = (f) => { const n = (v) => (Number.isFinite(v) ? String(v) : '未集計'); const hasCum = Number.isFinite(f.persistentCumulative), hasThis = Number.isFinite(f.persistentThisBatch), hasTr = Number.isFinite(f.transientUnconfirmedThisBatch); const hist = (!hasCum && /持続(\d+)/.test(f.note || '')) ? '・履歴(note記載・本ファイル未集計): 持続' + (f.note.match(/持続(\d+)/)[1]) + '保持' : ''; return '初回/安定後(--control): 持続' + n(f.persistentCumulative) + '(累計)・今回持続' + n(f.persistentThisBatch) + '・一過性未確定' + n(f.transientUnconfirmedThisBatch) + '(他は未取得)' + ((!hasCum || !hasThis || !hasTr) ? '・数値欠落=未集計(成功扱いしない)' : '') + hist; };

const rd = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** 統合overlayの重複/区外重心が信頼できる集計か。anonymize の誤キー修正前の集計(notClassifiedExcluded キー無し)は 0 が常に出力されていたため『未検証』。 */
export function overlayIntegrity(a) {
  const c = a && a.mergedOverlayCounts;
  if (!c) return { verified: false, text: '未測定' };
  if (!('notClassifiedExcluded' in c)) return { verified: false, text: '未検証(旧anonymize誤キー: 重複/区外0は無効)' };
  return { verified: true, text: `重複${c.duplicateIds}/区外${c.outsideWardCentroid}/未分類除外${c.notClassifiedExcluded}` };
}
export const GATES = ['supplementChunks', 'browserAllChunks', 'existing3d', 'mainConnection', 'roadsRivers', 'overlapExisting', 'holdUnknown', 'realEvidence', 'windowsGpu'];
const num = (v) => typeof v === 'number' && Number.isFinite(v);

/** 区別集計の差異(wards/*.json の uniqueInWardOutsideRegressionBbox / 旧 inWardUnique)を { unique, matched, hold, new, holdByReason } に正規化。 */
export function uniqueOf(a) {
  if (!a) return null;
  const u = a.uniqueInWardOutsideRegressionBbox || a.inWardUnique || null;
  return u && num(u.unique) ? u : null;
}
export function browserOf(a, sep) {
  const b = sep || (a && a.browser) || null;
  if (!b) return null;
  return { chunksVerified: b.chunksVerified ?? b.chunksChecked, chunksOk: b.chunksOk, attempted: b.attempted ?? b.sampled, picked: b.picked, panelShown: b.panelShown ?? b.panelOk, idMismatch: b.idMismatch ?? 0, jsErrors: b.jsErrors ?? 0, failedTiles: b.failedTiles ?? b.tileFailed ?? 0 };
}
const st = (ok, measured) => (!measured ? 'unmeasured' : ok ? 'pass' : 'fail');

export function evalGates(w, a, b, e2e, ex = null, cov = null) {
  const g = {};
  const total = a && a.chunksTotal;
  const supOk = !!a && total > 0 && a.chunksDone === total && !a.chunksFailed && !a.chunksNotJudgeable && !a.chunksBlockedConverterSkip && !a.chunksSkippedBudget && !a.chunksNotRun;
  g.supplementChunks = st(supOk, !!a && total > 0);
  const bOk = !!b && total > 0 && b.chunksVerified === total && b.chunksOk === b.chunksVerified && b.attempted > 0 && b.picked === b.attempted && b.panelShown === b.attempted && !b.idMismatch && !b.jsErrors && !b.failedTiles;
  g.browserAllChunks = st(bOk, !!b && b.attempted > 0);
  const rt = w.repoTiles && w.repoTiles.present ? w.repoTiles.buildings : null;
  const lp = w.localPc && w.localPc.status === 'measured';
  // 部分カバレッジ(partial)や期待棟数未満は合格にしない。PC実測(localPc measured)は区全体の棟数と期待値を満たす場合のみ。
  const sets = (w.repoTiles && w.repoTiles.sets) || [], exp = w.expectedBuildings && num(w.expectedBuildings.value) ? w.expectedBuildings.value : null;
  const fullRepo = num(rt) && rt > 0 && sets.length > 0 && sets.every((x) => x.partial === false) && exp !== null && rt >= exp;
  const fullLocal = lp && w.localPc && num(w.localPc.buildings) && exp !== null && w.localPc.buildings >= exp;
  // 公式PLATEAU2025から区全域を再生成した実測(docs/supplement/existing3d/<code>.json)。合格条件: 変換で棟を落とさず(skipped=0)、canonicalId一意、
  // 区を覆う3次メッシュが全て lock 内(欠落メッシュ0)。lock外メッシュを含む区は部分とみなし fail(0棟/完成とは扱わない)。
  const exConv = ex && ex.conversion, exFull = !!exConv && exConv.skipped === 0 && exConv.buildingsBuilt > 0 && exConv.buildingsBuilt === exConv.inWardN03 && exConv.uniqueCanonicalIds === exConv.buildingsBuilt && !!cov && cov.fullyCoveredByLock === true;
  g.existing3d = st(fullRepo || fullLocal || exFull, num(rt) || lp || !!exConv);
  if (!e2e && ex && ex.mainE2E && typeof ex.mainE2E === 'object') e2e = { buildingState: ex.mainE2E.buildingState, clicks: ex.mainE2E.clicks, positionGate: ex.mainE2E.positionGate };
  const mcOk = g.existing3d === 'pass' && !!e2e && e2e.buildingState === 'ready' && e2e.clicks && e2e.clicks.tried > 0 && e2e.clicks.panelMatch === e2e.clicks.tried && (((w.repoTiles && w.repoTiles.sets && w.repoTiles.sets[0] && w.repoTiles.sets[0].positionGate) || e2e.positionGate) || {}).pass === true;
  g.mainConnection = st(mcOk, !!e2e);
  const rr = e2e && e2e.roadsRiversAlignment;
  g.roadsRivers = st(rr && typeof rr === 'object' && rr.pass === true, rr && typeof rr === 'object');
  const ov = a && a.overlapExisting;
  g.overlapExisting = st(ov && ov.over50pct === 0 && (ov.over5pct === undefined || ov.over5pct === 0), !!ov && num(ov.over50pct));
  const u = uniqueOf(a);
  // 未解決の保留/判定不能を合格にしない。根拠付き除外(a.holdResolved.excluded: 件数)を差し引いた未解決が0で、判定不能・converter-skipも0のときだけ pass。
  const resolved = a && a.holdResolved && num(a.holdResolved.excluded) ? a.holdResolved.excluded : 0;
  const unresolved = u && num(u.hold) ? u.hold - resolved : null;
  const unj = a ? (a.chunksNotJudgeable || 0) + (a.chunksBlockedConverterSkip || 0) : 0;
  // 実処理分母必須: 全チャンクが done(chunksDone===chunksTotal>0)でなければ保留/unknownの完全性を主張できない(未処理チャンクの0件を「保留0」と読まない)。
  const allDone = !!a && total > 0 && a.chunksDone === total;
  g.holdUnknown = st(allDone && !!u && unresolved === 0 && unj === 0 && a.adopted === 0 && a.publishable === false, !!u && !!u.holdByReason && !!a && a.chunksDone > 0);
  // 実データ証拠: 全チャンク実処理済み(done===total>0)・実測値(provenance!=='reported')が必要。部分処理は fail、0チャンク処理は未測定。
  g.realEvidence = st(!!a && !!a.inputs && total > 0 && a.chunksDone === total && overlayIntegrity(a).verified, !!a && !!a.inputs && a.provenance !== 'reported' && a.chunksDone > 0);
  g.windowsGpu = st(false, false); // CI から実GPUは測れない
  return g;
}

export function buildRows(manifest, wardAggs, browser = {}, e2eByCode = {}, exByCode = {}, covByCode = {}, roadsByCode = {}, sameSceneByCode = {}, chunkRecheckByCode = {}) {
  return manifest.wards.map((w) => {
    const a = wardAggs[w.code] || null, b = browserOf(a, browser[w.code]), e2e = e2eByCode[w.code] || null, u = uniqueOf(a);
    const gates = evalGates(w, a, b, e2e, (exByCode || {})[w.code], (covByCode || {})[w.code]);
    const supp = a ? `${a.chunksDone}/${a.chunksTotal}完了` + (a.chunksNotJudgeable ? ` 判定不能${a.chunksNotJudgeable}` : '') + (a.chunksBlockedConverterSkip ? ` converter-skip${a.chunksBlockedConverterSkip}` : '') + (a.chunksFailed ? ` 失敗${a.chunksFailed}` : '') + (a.chunksSkippedBudget ? ` 予算skip${a.chunksSkippedBudget}` : '') : '未実行';
    const mo = a && (a.mergedOverlayCounts ? a.mergedOverlayCounts.buildings : a.mergedOverlay && a.mergedOverlay.buildings);
    const exr = (exByCode || {})[w.code], cv = (covByCode || {})[w.code];
    const regen = exr && exr.conversion && num(exr.conversion.buildingsBuilt) ? exr.conversion.buildingsBuilt : '未測定';
    const lockCov = cv ? (cv.fullyCoveredByLock === true ? '全域(lock内)' : cv.fullyCoveredByLock === false ? '部分(lock外あり)' : '未測定') : '未測定';
    const ss = (sameSceneByCode || {})[w.code];
    const sameScene = ss && ss.supplement && ss.existing ? `標本のみ(全候補ではない): 補完 ID一致 ${ss.supplement.idMatch ?? ss.supplement.clicked}/${ss.supplement.sampled}標本(pick ${ss.supplement.pickedAsSupplement ?? '?'}・パネル${ss.supplement.panelLabelOk}・overlay ${ss.overlay.buildings}棟) / 既存 ${ss.existing.panelMatch}/${ss.existing.tried}` + (ss.toggle ? (ss.toggle.pickOn === true && ss.toggle.pickOff === false && ss.toggle.pickRe === true ? ' / ON-OFF pick切替OK(prim数一致=' + ((ss.toggle.reEqualsOn ?? ss.toggle.restored) ? '一致' : '不一致:遅延読込で変動') + ')' : (ss.toggle.restored ? ' / ON-OFF復元OK' : ' / ON-OFF復元NG')) : ' / ON-OFF未測定') + (ss.ok === false ? ' / ハーネスNG(不一致あり)' : '') + (mo != null && ss.overlay.buildings !== mo ? ` / 【旧版証跡】測定時overlay ${ss.overlay.buildings}棟≠現行${mo}棟。現行候補のクリック合格には使えない` : '') : '未測定';
    const cr = (chunkRecheckByCode || {})[w.code];
    const chunkRecheck = cr && cr.length ? cr.map((c) => c.label ? `${c.label}: 補完 ID一致 ${c.idMatch}/${c.sampled}(pick ${c.picked}; 未検査${c.untested}棟)` : `chunk ${c.chunkId}: 補完 ID一致 ${c.idMatch}/${c.sampled}(pick ${c.picked}・全候補=標本)` + (c.ok === false ? ' ハーネスNG' : '')).join('; ') + ' [単一チャンク・ゲート外・全区合格に使わない]' : '未実施';
    return { code: w.code, name: w.name, sameScene, chunkRecheck, repoTileBuildings: w.repoTiles && w.repoTiles.present ? w.repoTiles.buildings : '未確認', regen2025: regen, roadLayer: roadText((roadsByCode || {})[w.code]), lockCoverage: lockCov,
      supplementChunks: supp, uniqueInWard: u ? u.unique : '未測定', matched: u ? u.matched : '未測定', hold: u ? u.hold : '未測定', provisionalNew: u ? u.new : '未測定',
      mergedOverlay: num(mo) ? mo : '未測定', overlayIntegrity: overlayIntegrity(a).text, browser: b && b.attempted > 0 ? `${b.picked}/${b.attempted}(チャンク${b.chunksOk}/${b.chunksVerified}検査, 全${a ? a.chunksTotal : '?'})` : '未検証',
      gates, complete: GATES.every((k) => gates[k] === 'pass') };
  });
}
/** 道路層(公式tran GML由来)と河川の状態。道路面が本体で描画され建物重心が道路面に入る率を出す。河川ソースが無い/未測定なら roadsRivers ゲートは pass にしない。 */
export function roadText(r) {
  if (!r || !r.roads) return '未生成(河川も未測定)';
  const ok = r.roads.status === 'ok', drawn = r.mainE2E && r.mainE2E.wardVec && r.mainE2E.wardVec.layers && r.mainE2E.wardVec.layers.roads;
  const riv = r.waterways && r.waterways.status === 'ok' ? '河川あり' : '河川=ソース無/未測定';
  const ws = r.waterScene ? `/水面(GSI WA)同一シーン標本: 本体描画${r.waterScene.drawnInMain}面・真上pick ${r.waterScene.nadirPick}/${r.waterScene.sampled}・ID一致${r.waterScene.nadirIdMatch}(ゲート外。河川整合は未測定維持)` : '';
  const wc = r.waitCompare ? `/西系 初回pick待機比較(標本のみ・ゲート外): ${Object.entries(r.waitCompare).map(([k, v]) => `${k} ${v.self}/${v.tried}(${v.runs}回)`).join('、')}・全域の合格ではない` : '';
  const wm = r.waitModes ? `/西系 初回pick待機5条件(標本10・各3回・真上・ゲート外): ${Object.entries(r.waitModes).map(([k, v]) => `${k} ${v.self}/${v.tried}(${v.runs}回)`).join('、')}・全域の合格ではない` : '';
  const ri = r.roadIdmatch ? `/道路 画面空間idmatch(ゲート外): 標本${r.roadIdmatch.n}×3視点=${r.roadIdmatch.views}視点 aligned ${r.roadIdmatch.aligned}・遮蔽あり${r.roadIdmatch.occludedViews}視点(計${r.roadIdmatch.occludedPx}画素)・欠測${r.roadIdmatch.absentPx}画素・最大シフト${r.roadIdmatch.maxShiftM}m(標本のみ。全道路・河川は未測定)${r.roadIdmatch.fewMatched ? `・few-matched ${r.roadIdmatch.fewMatched}視点` : ''}${r.roadRecheck ? `/再測定(別ファイル${r.roadRecheck.files}件): aligned ${r.roadRecheck.aligned}・few-matched ${r.roadRecheck.fewMatched}・error ${r.roadRecheck.errors}(error視点は合格に数えない。3視点aligned=全域の証明ではない)` : ''}` : '';
  const sw = r.switchEvidence ? (() => { const e = r.switchEvidence; const fm = (o) => Object.entries(o).map(([k, v]) => `${k} ${v}`).join('/'); return `/区切替前後(標本のみ・ゲート外・全域合格ではない): ` + [e.road ? `道路 前[${fm(e.road.before)}]後[${fm(e.road.after)}]解除中状態${e.road.cleared}` : '', e.water ? `水面 前[${fm(e.water.before)}]後[${fm(e.water.after)}]` : '', e.supplement ? `補完クリック(標本${e.supplement.n}のみ・無効化された旧実測は除外) ID一致 前${e.supplement.before}→後${e.supplement.after}(パネル${e.supplement.panelAfter}・既存誤発火${e.supplement.realMisfireAfter})` : '', e.compare ? `既存初回pick ${Object.entries(e.compare).map(([w, v]) => `${w} 前${v.before}→後${v.after}(${v.runs}回)`).join('、')}` : ''].filter(Boolean).join('、'); })() : '';
  const ts = r.topmostSettle ? `/水面近傍settle待機(標本のみ・ゲート外): pick ${r.topmostSettle.picked}/${r.topmostSettle.tried}・ID一致${r.topmostSettle.idMatch}・最前面が水面層の標本${r.topmostSettle.waterTopmost ?? '未集計'}(河川中心線は未測定)` : '';
  const cc = r.crosscheck ? `/補完 canonicalId・高さ突合(標本のみ・ゲート外・部分overlay${r.crosscheck.overlayBuildings}棟・同一上流[独立高さ未取得]): 標本${r.crosscheck.n}・ID一致${r.crosscheck.idMatch}・高さ[${Object.entries(r.crosscheck.heightClass || {}).map(([k, v]) => k + ' ' + v).join('/')}](unknown一致は高さ検証に数えない)・不一致${r.crosscheck.mismatches}` : '';
  return `道路${ok ? r.roads.features + '面' : '未生成'}${drawn ? '(本体描画' + drawn + ')' : ''}/重心in道路${r.alignment && r.alignment.insideRoadPct}%/${riv}${ws}${wc}${wm}${sw}${ri}${ts}${cc}`;
}
const sym = { pass: 'OK', fail: 'NG', unmeasured: '未測定' };
export function toMarkdown(rows) {
  const h = '| 区コード | 区 | 旧repo内3D棟数(部分tileset) | 2025再生成棟数 | lock被覆 | 道路層/河川 | 補完チャンク | 区内一意(チャンク横断) | 既存一致 | 保留 | 暫定新規 | 統合overlay棟 | overlay重複/区外 | 本体Chromeクリック | 同一シーン標本(ゲート外) | 単一チャンク限定再検査(ゲート外) | ' + GATES.join(' | ') + ' | 完了 |\n|' + '---|'.repeat(17 + GATES.length) + '\n';
  return h + rows.map((r) => `| ${r.code} | ${r.name} | ${r.repoTileBuildings} | ${r.regen2025} | ${r.lockCoverage} | ${r.roadLayer} | ${r.supplementChunks} | ${r.uniqueInWard} | ${r.matched} | ${r.hold} | ${r.provisionalNew} | ${r.mergedOverlay} | ${r.overlayIntegrity} | ${r.browser} | ${r.sameScene} | ${r.chunkRecheck} | ${GATES.map((k) => sym[r.gates[k]]).join(' | ')} | ${r.complete ? '**完了**' : '未達'} |`).join('\n') + '\n';
}
export function loadAll(root = '.') {
  const roads = {}, rd0 = `${root}/docs/supplement/roads`;
  if (fs.existsSync(rd0)) for (const f of fs.readdirSync(rd0)) if (f.endsWith('.json')) roads[f.slice(0, -5)] = rd(`${rd0}/${f}`);
  const wardAggs = {}, browser = {}, dir = `${root}/docs/supplement/wards`;
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) wardAggs[f.slice(0, -5)] = rd(`${dir}/${f}`);
  for (const f of fs.readdirSync(`${root}/docs/supplement`)) {
    let m = f.match(/^ward-(\d{5})-aggregate\.json$/); if (m && !wardAggs[m[1]]) wardAggs[m[1]] = rd(`${root}/docs/supplement/${f}`);
    m = f.match(/^ward-(\d{5})-browser-aggregate\.json$/); if (m) browser[m[1]] = rd(`${root}/docs/supplement/${f}`);
  }
  const e2e = {}, p = `${root}/docs/supplement/ward5-main-e2e-aggregate.json`;
  if (fs.existsSync(p)) for (const w of rd(p).wards || []) e2e[w.code] = w;
  const ex = {}, exd = `${root}/docs/supplement/existing3d`;
  if (fs.existsSync(exd)) for (const f of fs.readdirSync(exd)) if (f.endsWith('.json')) ex[f.slice(0, -5)] = rd(`${exd}/${f}`);
  const cov = {}, cp = `${root}/docs/supplement/ward-lock-coverage.json`;
  if (fs.existsSync(cp)) for (const w of rd(cp).wards || []) cov[w.wardCode] = w;
  const sameScene = {};
  for (const f of fs.readdirSync(`${root}/docs/supplement`)) { const m = f.match(/^ward-(\d{5})-same-scene\.json$/); if (m) sameScene[m[1]] = rd(`${root}/docs/supplement/${f}`); }
  const chunkRecheck = {};
  const bdir = `${root}/docs/supplement/browser`;
  if (fs.existsSync(bdir)) for (const f of fs.readdirSync(bdir).sort()) { const m = f.match(/^(\d{5})-chunk(\d+(?:-\d+)*)-chunkid-recheck\.json$/); if (!m) continue; const j = rd(`${bdir}/${f}`); const sp = j.supplement || {}; (chunkRecheck[m[1]] = chunkRecheck[m[1]] || []).push({ chunkId: m[2], sampled: sp.sampled, idMatch: sp.idMatch, picked: sp.pickedAsSupplement, ok: j.ok }); }
  const cumFiles = fs.existsSync(bdir) ? fs.readdirSync(bdir).sort().filter((f) => /^\d{5}-allcandidates-cumulative.*\.json$/.test(f)) : [];
  const latestCum = {}; for (const f of cumFiles) latestCum[f.slice(0, 5)] = f; // 区ごとに最後(辞書順最新)だけを現行値とし、古い累計は置換済み参考として明示
  if (fs.existsSync(bdir)) for (const f of cumFiles) { const m = f.match(/^(\d{5})-allcandidates-cumulative.*\.json$/); if (!m) continue; const j = rd(`${bdir}/${f}`); (chunkRecheck[m[1]] = chunkRecheck[m[1]] || []).push({ label: `${latestCum[m[1]] === f ? '' : '【置換済・参考値、現行は最新累計】'}累計(${f.replace(/^\d{5}-allcandidates-cumulative-?/, '').replace(/\.json$/, '') || 'base'}・チャンク互いに素)失敗 pickMiss${j.failed.pickMiss}+idMismatch${j.failed.idMismatch}(pickMissとidMismatchは別事象で候補が重複しうる。件数を足して失敗候補数とはしない)保持・${j.firstVsSettled ? fvsText(j.firstVsSettled) : '初回/安定後未取得'}`, sampled: j.sampled, idMatch: j.idMatch, picked: j.pickedAsSupplement, untested: j.untestedCandidates, ok: false }); }
  if (fs.existsSync(bdir)) for (const f of fs.readdirSync(bdir).sort()) { const m = f.match(/^(\d{5})-allcandidates-resume.*\.json$/); if (!m) continue; const j = rd(`${bdir}/${f}`); (chunkRecheck[m[1]] = chunkRecheck[m[1]] || []).push({ label: `全候補検査済み${j.chunksFullyChecked}/${j.chunksTotal}チャンク(重複計上なし)`, sampled: j.sampled, idMatch: j.idMatch, picked: j.pickedAsSupplement, untested: j.untestedCandidates, ok: false }); }
  // 現行overlay(再生成後)の本体Chrome slice バッチ集計(`<区コード>-<MMDD><a-z>.json`, population/perChunk/untestedCandidates 付き)。
  // 区ごとに辞書順で最新の1件だけを採用(同一 batch-dir 再開の累計であり、足し合わせると重複計上になるため)。旧版証跡(測定時overlay≠現行)とは別ラベル。
  const curBatches = {}; if (fs.existsSync(bdir)) for (const f of fs.readdirSync(bdir).sort()) { const m = f.match(/^(\d{5})-\d{4}[a-z]?\.json$/); if (!m) continue; const j = rd(`${bdir}/${f}`); if (j && j.population != null && Array.isArray(j.perChunk) && j.untestedCandidates != null) curBatches[m[1]] = { f, j }; }
  for (const [code, { j }] of Object.entries(curBatches)) { const fl = j.failed || {}; (chunkRecheck[code] = chunkRecheck[code] || []).push({ label: `【現行overlay ${j.population}棟・標本のみ】全チャンク検査済み${j.chunksFullyChecked}/${j.chunksTotal}(重複計上なし)・未検査${j.untestedCandidates}棟・クリック${j.clicked}/ID一致${j.idMatch}/パネル${j.panelLabelOk}・pickMiss${fl.pickMiss ?? 0}/idMismatch${fl.idMismatch ?? 0}/notClicked${fl.notClicked ?? 0}(pickMiss=scene.pickで補完を取れなかったがクリック自体は成功。分類未実施)`, sampled: j.sampled, idMatch: j.idMatch, picked: j.pickedAsSupplement, untested: j.untestedCandidates, ok: false }); }
  const ridir = `${root}/docs/supplement/road-idmatch`; const nameToCode = { fukushima: '27103', nishi: '27106' };
  if (fs.existsSync(ridir)) { const agg = (j) => { const vs = j.rows.filter((x) => x.kind === 'road').flatMap((x) => Object.values(x.views || {})); const ok = vs.filter((v) => v.verdict); return { n: j.rows.filter((x) => x.kind === 'road').length, views: vs.length, aligned: vs.filter((v) => v.verdict === 'aligned').length, fewMatched: vs.filter((v) => v.verdict === 'few-matched').length, errors: vs.filter((v) => v.verdict === 'error').length, occludedViews: vs.filter((v) => v.occludedBy > 0).length, occludedPx: vs.reduce((a, v) => a + (v.occludedBy || 0), 0), absentPx: vs.reduce((a, v) => a + (v.absent || 0), 0), maxShiftM: Math.max(0, ...ok.map((v) => v.shiftM || 0)) }; };
    const per = {}; for (const f of fs.readdirSync(ridir).sort()) { const j = rd(`${ridir}/${f}`); const code = j && nameToCode[j.ward]; if (!code || !j.rows) continue; (per[code] = per[code] || []).push({ f, a: agg(j) }); }
    // 主集計は視点数が最大の1ファイル(同数なら後のもの)。他ファイルは再測定として別記し、主集計を上書きしない(error視点は成功に数えない)。
    for (const [code, list] of Object.entries(per)) { const main = list.reduce((m, x) => (x.a.views >= m.a.views ? x : m)); roads[code] = roads[code] || {}; roads[code].roadIdmatch = main.a; const rest = list.filter((x) => x !== main); if (rest.length) roads[code].roadRecheck = { files: rest.length, aligned: rest.reduce((t, x) => t + x.a.aligned, 0), fewMatched: rest.reduce((t, x) => t + x.a.fewMatched, 0), errors: rest.reduce((t, x) => t + x.a.errors, 0) }; } }
    { const wd = `${root}/docs/supplement/water-scene`; if (fs.existsSync(wd)) {
      // wait-compare(none/settle)と wait-modes(none/frames/fixed/settle の5条件)は別ファイル群。混ぜて二重計上しないよう別キーで保持する。
      for (const [kind, key] of [['wait-compare', 'waitCompare'], ['wait-modes', 'waitModes']]) {
        const byCode = {}; const re = new RegExp(`^(\\d{5})-${kind}.*\\.json$`);
        for (const f of fs.readdirSync(wd).sort()) { const m = f.match(re); if (m) byCode[m[1]] = f; }
        for (const [code, f] of Object.entries(byCode)) { const j = rd(`${wd}/${f}`); if (!j || !Array.isArray(j.runs)) continue; const g = {}; for (const r of j.runs) { if (r.error) continue; const k = r.mode + (r.param ? `(${r.param})` : ''); g[k] = g[k] || { runs: 0, tried: 0, self: 0 }; g[k].runs++; g[k].tried += r.tried || 0; g[k].self += r.firstPickSelf || 0; } roads[code] = roads[code] || {}; roads[code][key] = g; } } } }
  // 区切替前後(--switch)の匿名証跡。最新(辞書順)の1ファイルだけを採用し、waitCompare/waitModes とは別キー(switchEvidence)で保持する。標本のみ・ゲート外。
  { const wd = `${root}/docs/supplement/water-scene`; if (fs.existsSync(wd)) {
    const latest = {}; for (const f of fs.readdirSync(wd).sort()) { const m = f.match(/^(\d{5})-switch-(compare|road|water)-.*\.json$/); if (m) latest[`${m[1]}:${m[2]}`] = f; }
    for (const [k, f] of Object.entries(latest)) { const [code, kind] = k.split(':'); const j = rd(`${wd}/${f}`); if (!j) continue; roads[code] = roads[code] || {}; const se = roads[code].switchEvidence = roads[code].switchEvidence || {};
      if (kind === 'compare' && j.byWait) { se.compare = Object.fromEntries(Object.entries(j.byWait).map(([w, v]) => [w, { runs: v.runs, before: `${v.before.firstSelf}/${v.before.tried}`, after: `${v.after.firstSelf}/${v.after.tried}` }])); }
      if (kind === 'road' && j.views && j.afterSwitch && j.afterSwitch.views) { const f2 = (v) => `${v.picked}/${v.tried}・ID${v.idMatch}`; se.road = { before: Object.fromEntries(Object.entries(j.views).map(([n, v]) => [n, f2(v)])), after: Object.fromEntries(Object.entries(j.afterSwitch.views).map(([n, v]) => [n, f2(v)])), cleared: j.stateWhileCleared }; }
      if (kind === 'water' && j.views && j.afterSwitch && j.afterSwitch.views) { const f2 = (v) => `${v.picked}/${v.tried}・ID${v.idMatch}`; se.water = { before: Object.fromEntries(Object.entries(j.views).map(([n, v]) => [n, f2(v)])), after: Object.fromEntries(Object.entries(j.afterSwitch.views).map(([n, v]) => [n, f2(v)])) }; }
    } } }
  { const sd = `${root}/docs/supplement/browser`; if (fs.existsSync(sd)) { const best = {};
    for (const f of fs.readdirSync(sd).sort()) { const m = f.match(/^(\d{5})-switch-supplement-.*\.json$/); if (!m) continue; const j = rd(`${sd}/${f}`); if (!j || j.invalidated || !j.switchSupplement) continue; best[m[1]] = j.switchSupplement; }
    for (const [code, sw] of Object.entries(best)) { roads[code] = roads[code] || {}; const se = roads[code].switchEvidence = roads[code].switchEvidence || {}; se.supplement = { n: sw.n, before: `${sw.before.idMatch}/${sw.before.tried}`, after: `${sw.after.idMatch}/${sw.after.tried}`, panelAfter: sw.after.panelLabelOk, realMisfireAfter: sw.after.realMisfire }; } } }
  { const wd = `${root}/docs/supplement/water-scene`; if (fs.existsSync(wd)) for (const f of fs.readdirSync(wd).sort()) { const m = f.match(/^(\d{5})-topmost-settle-.*\.json$/); if (!m) continue; const j = rd(`${wd}/${f}`); const v = j && j.views && j.views.nadir; if (!v) continue; const wt = (v.perSample || []).filter((x) => x.topmostKind === 'water' || x.frontKind === 'water').length; roads[m[1]] = roads[m[1]] || {}; roads[m[1]].topmostSettle = { tried: v.tried, picked: v.picked, idMatch: v.idMatch, waterTopmost: (v.perSample || []).some((x) => 'topmostKind' in x || 'frontKind' in x) ? wt : undefined }; } }
  { const cd = `${root}/docs/supplement/crosscheck`; if (fs.existsSync(cd)) { const best = {}; for (const f of fs.readdirSync(cd).sort()) { const m = f.match(/^(\d{5})-.*\.json$/); if (m) best[m[1]] = f; } for (const [code, f] of Object.entries(best)) { const j = rd(`${cd}/${f}`); if (!j || j.n == null) continue; roads[code] = roads[code] || {}; roads[code].crosscheck = { overlayBuildings: j.overlayBuildings, n: j.n, idMatch: j.idMatch, heightClass: j.heightClass, mismatches: j.mismatches }; } } }
  return { wardAggs, browser, e2e, ex, cov, roads, sameScene, chunkRecheck };
}
if (isMainModule(import.meta.url)) {
  const a = process.argv.slice(2), out = a.includes('--out') ? a[a.indexOf('--out') + 1] : null;
  const { wardAggs, browser, e2e, ex, cov, roads, sameScene, chunkRecheck } = loadAll();
  const rows = buildRows(rd('docs/supplement/ward24-manifest.json'), wardAggs, browser, e2e, ex, cov, roads, sameScene, chunkRecheck);
  const md = toMarkdown(rows) + `\n完了 ${rows.filter((r) => r.complete).length}/24。\n`;
  if (out) fs.writeFileSync(out, '# 24区検収表(匿名・集計のみ。CI headless SwiftShader＝実GPUではない)\n\nゲートは独立: OK=合格 / NG=不合格 / 未測定(0扱いしない)。補完チャンクは判定不能・converter-skip・失敗・予算skipが1つでもあれば不合格。「区内一意」はチャンク横断で一意化した値(inWardTotals はチャンク重複を含むため別物)。住吉(27120)は400m回帰bbox外の値で、数値は過去報告(reported)であり今回再測定していない。\n\n' + md); else console.log(md);
}
