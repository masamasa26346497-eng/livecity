// public/supplement-layer/preview-panel.js
// 隔離統合ページ用: (1) 合成建物の fetch スタブ (2) クリック→pick→describe→表示文言。DOM/Cesium 非依存でテスト可能。
// 合成データは架空（実在の建物ではない）。公開フラグは緩めない: 合成 manifest 側が publishable:true を名乗るだけで、
// アダプタの allowUnpublishable は固定 false のまま。実候補は一切含まない。
export const SYNTHETIC_MODES = ['both', 'unknown', 'known'];

const UNKNOWN_RING = [[[10, 10], [40, 10], [40, 40], [10, 40]], [[20, 20], [30, 20], [30, 30], [20, 30]]]; // 内周付き
const KNOWN_RING = [[[60, 10], [90, 10], [90, 40], [60, 40]]];

/** mode: both|unknown|known。manifest + tile_0_0.json を返す fetch 互換。他は 404。 */
export function makeSyntheticFetch(mode = 'both') {
  if (!SYNTHETIC_MODES.includes(mode)) throw new RangeError('mode');
  const buildings = [];
  if (mode !== 'known') buildings.push({ id: 'SYNTH-UNKNOWN-1', sourceId: 'synthetic', polys: [UNKNOWN_RING], h: null, sourceDataset: 'synthetic-fixture' });
  if (mode !== 'unknown') buildings.push({ id: 'SYNTH-KNOWN-1', sourceId: 'synthetic', polys: [KNOWN_RING], h: 12, heightEstimated: true, heightSource: 'synthetic-levels*3m', sourceDataset: 'synthetic-fixture' });
  const manifest = { schema: 'livecity-supplement-layer-v1', tileSize: 100, publishable: true, source: '合成データ（架空・実在建物ではない）', license: 'synthetic-test-only', attribution: null, tiles: [{ tx: 0, tz: 0, file: 'tile_0_0.json' }], counts: { buildings: buildings.length } };
  const tile = { layer: 'supplement', buildings };
  const res = (o, ok = true) => ({ ok, status: ok ? 200 : 404, json: async () => o });
  return async (url) => (String(url).endsWith('manifest.json') ? res(manifest) : String(url).endsWith('tile_0_0.json') ? res(tile) : res({}, false));
}

const v = (x) => (x === null || x === undefined || x === '' ? '未確認' : String(x));

/** describe() の結果 → 表示行（高さ・出典）。null は「未確認」と明示し、補わない。 */
export function formatDescription(d) {
  if (!d) return [];
  return [
    d.title,
    `ID: ${d.id}`,
    `高さ: ${d.heightLabel}${d.height == null ? '' : `（${d.height} m）`}`,
    `高さ根拠: ${v(d.heightSource)}`,
    `出典データセット: ${Array.isArray(d.sourceDatasets) && d.sourceDatasets.length ? d.sourceDatasets.join(' / ') : v(d.sourceDataset)}`,
    ...(Array.isArray(d.sourceRefs) ? d.sourceRefs.map((r) => `  - ${r.dataset}（record: ${v(r.recordId)}, 更新: ${v(r.updateTime)}）`) : []),
    `出典: ${v(d.source)}`,
    `ライセンス: ${v(d.license)}`,
    `帰属表記: ${v(d.attribution)}`,
    ...(d.matchedExistingIds && d.matchedExistingIds.length ? [`既存建物ID: ${d.matchedExistingIds.join(', ')}`] : []),
  ];
}

/** クリック結果（Cesium の scene.pick 戻り値）→ { handled, lines }。補完以外は handled:false（既存処理へ委ねる）。 */
export function handlePick(sup, picked) {
  const rec = sup.pickRecord(picked);
  if (!rec) return { handled: false, lines: [] };
  return { handled: true, lines: formatDescription(sup.describe(rec)) };
}
