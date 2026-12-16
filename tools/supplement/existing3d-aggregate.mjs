#!/usr/bin/env node
// Issue #77: mission79-run.mjs が作った区別3D Tiles(temp/mission79/<ward>-2025)と、ward5-main-e2e の結果から、匿名集計だけを書く。
//   node tools/supplement/existing3d-aggregate.mjs --ward joto --build temp/mission79/joto-2025 --e2e temp/x.json --out docs/supplement/existing3d/27118.json
// ID・座標・形状・パスは出さない。2024 manifest との差は「補完候補ではない」と明記する。
import fs from 'node:fs'; import path from 'node:path';
const J = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
export function aggregate({ ward, build, e2e, manifest }) {
  const s = J(path.join(build, 'source.json')), b = J(path.join(build, 'build-report.json')); let a = null; try { a = J(path.join(build, 'alignment.json')); } catch { /* tran無し */ }
  const m = manifest.datasets.find((d) => d.wardId === ward);
  const o = e2e && e2e.wards.find((x) => x.ward === ward);
  return { schema: 'livecity.existing3d-ward/1', ward, wardCode: s.wardCode, provenance: 'measured-in-ci',
    input: { source: 'PLATEAU 大阪市 2025 CityGML v5 (公式 source-lock)', meshesWithBuildings: s.sourceMeshes.length },
    conversion: { read: s.counts.read, inWardN03: s.counts.inWard, outsideWard: s.counts.outsideWard, duplicate: s.counts.duplicate, buildingsBuilt: b.totals.buildings, skipped: b.totals.skipped, fallbacks: b.totals.fallbacks, uniqueCanonicalIds: b.totals.uniqueCanonicalIds, tiles500m: b.selectedTiles, glbBytes: b.totals.glbBytes, heightSources: s.heightSources },
    vs2024Manifest: m ? { buildings2024: m.buildings, delta: b.totals.buildings - m.buildings, note: '2024(旧root)と2025の差は補完候補ではない' } : null,
    roadAlignment: a ? { roadPolygons: a.roadPolygons, buildingPoints: a.buildingPoints, bestTransform: a.bestTransform, orientationOk: a.orientationOk, identityHitRatePct: a.candidates.identity.hitRatePct, note: '建物重心が道路ポリゴン内に入る率(低いほど整合)。河川は未計測' } : 'not-measured',
    mainE2E: o ? { env: 'headless Chromium+SwiftShader(実GPUではない)/loopback/?ext45=1/local-wards検証経由', buildingState: o.buildingState, visibleBuildings: o.visibleBuildings, positionGate: { leaves: o.positionGate.leaves, bboxIntersect: o.positionGate.bboxIntersect, pass: o.positionGate.pass }, pickCandidates: o.pickCandidates, clicks: o.clicks, ok: o.ok, jsErrors: e2e.jsErrors, badRequests: e2e.badRequests } : 'not-measured',
    unmeasured: ['実GPU/FPS', '河川整合', '補完overlayとの同一シーン重なり', 'wardgroups併用'] };
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) {
  const a = process.argv.slice(2), opt = (k) => { const i = a.indexOf('--' + k); return i >= 0 ? a[i + 1] : null; };
  const r = aggregate({ ward: opt('ward'), build: opt('build'), e2e: opt('e2e') ? J(opt('e2e')) : null, manifest: J('public/map-data/osaka-city/buildings/manifest.json') });
  fs.mkdirSync(path.dirname(opt('out')), { recursive: true }); fs.writeFileSync(opt('out'), JSON.stringify(r, null, 1)); console.log(JSON.stringify(r.conversion));
}
