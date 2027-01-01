#!/usr/bin/env node
// 隔離コンテナ内(秘密なし・--network none)で実行: R2保存済みアーカイブ(読取専用)→厳格検証→原子的有効化→本体で既存+補完を読込・実クリック。
// 出力は匿名集計(数値・真偽・固定コードのみ)を /out の単一JSONへ。座標・ID・形状・画像・生ログは出さない。
//   node tools/shared-city/fukushima-view-ci.mjs <archive> <active-root(新規)> <agg-out.json>
import fs from 'node:fs'; import path from 'node:path'; import cp from 'node:child_process';
import { activate, startView } from './fukushima-view.mjs'; import { sha256 } from './fukushima-pilot.mjs';
const [arch, root, out] = process.argv.slice(2); if (!arch || !root || !out || fs.existsSync(root) || fs.existsSync(out)) { console.error('usage'); process.exit(2); }
const A = { schema: 'livecity-fukushima-view-ci/1', stage: 'start', ok: false, realR2Contacted: false, secretsInContainer: false };
const n = (v) => (Number.isFinite(v) ? v : null), b = (v) => v === true;
try {
  const buf = fs.readFileSync(arch); const act = activate(buf, path.resolve(root), { expectSha256: sha256(buf) }); A.stage = 'activated';
  A.activate = { files: act.files, hashOk: act.hashOk, existingBuildings: act.existingBuildings, glb: act.glb, tilesetRefs: act.tilesetRefs, overlayBuildings: act.overlayBuildings, overlayTiles: act.overlayTiles, publishable: act.publishable, archiveBytes: act.archiveBytes };
  const v = await startView(path.resolve(root), { port: 0, cesiumDir: process.env.LC_CESIUM_DIR || null }); A.view = { loopbackOnly: v.srv.address().address === '127.0.0.1', adopted: v.active.discovery.adopted, rejected: v.active.discovery.rejected }; v.srv.close(); A.stage = 'view-ok';
  const lr = path.join(path.resolve(root), JSON.parse(fs.readFileSync(path.join(root, 'ACTIVE.json'), 'utf8')).dir), bo = path.join(path.dirname(path.resolve(out)), 'browser-raw.json');
  const r = cp.spawnSync('node', ['tools/supplement/verify-ward-same-scene.mjs', '--ward', 'fukushima', '--local-root', path.join(lr, 'localroot'), '--overlay-dir', path.join(lr, 'overlay'), '--samples', '18', '--existing-clicks', '5', '--out', bo], { stdio: 'ignore', timeout: 1200000 });
  A.browserExit = r.status; const B = JSON.parse(fs.readFileSync(bo, 'utf8')); fs.rmSync(bo);
  A.browser = { jsErrors: n(B.jsErrors), localWardsAdopted: n(B.localWards?.adopted), existing: { tried: n(B.existing?.tried), selectedId: n(B.existing?.selectedId), panelMatch: n(B.existing?.panelMatch) },
    supplement: { sampled: n(B.supplement?.sampled), projected: n(B.supplement?.projected), pickedAsSupplement: n(B.supplement?.pickedAsSupplement), clicked: n(B.supplement?.clicked), idMatch: n(B.supplement?.idMatch), panelLabelOk: n(B.supplement?.panelLabelOk) },
    toggle: { pickOn: b(B.toggle?.pickOn), pickOff: b(B.toggle?.pickOff), restored: b(B.toggle?.restored) } };
  const S = A.browser.supplement, E = A.browser.existing; A.ok = A.browserExit === 0 && A.browser.jsErrors === 0 && A.browser.localWardsAdopted === 1 && E.tried > 0 && E.panelMatch === E.tried && S.sampled > 0 && S.idMatch === S.sampled; A.stage = 'done';
} catch (e) { A.error = { code: String(e.code || 'ERR').slice(0, 40) }; }
fs.writeFileSync(out, JSON.stringify(A, null, 1) + '\n', { flag: 'wx' }); process.exit(A.ok ? 0 : 1);
