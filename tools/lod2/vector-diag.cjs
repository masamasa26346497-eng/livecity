'use strict';
// Mission 237A: 道路/河川の「配信状態」を診断用に判定する純関数(サーバ側 diag.json 用)。
// 重要: layers.off=true は「ローカル MapLayers 自動検出の停止(--no-auto-layers)」であり、
//   クラウド成果物の ext-3dtiles/index.json の layersWards(配信実体)とは独立。
function vectorDataStatus({ lay, indexLayersWards, hasRoadSample, hasRiverSample }) {
  const lw = Array.isArray(indexLayersWards) ? indexLayersWards.filter((x) => x && x.ward) : [];
  const withLayer = (n) => lw.filter((x) => Array.isArray(x.layers) && x.layers.includes(n)).length;
  const e = (ok, msg) => ({ ok: !!ok, msg });
  let roads, rivers;
  if (lay) {
    roads = e(true, '道路・河川・公園: ' + lay.wards.length + ' 区のレイヤーを接続(45I MapLayers・ローカル検出)');
  } else if (lw.length) {
    roads = e(withLayer('roads') > 0, 'index.json の layersWards に ' + lw.length + ' 区(道路 ' + withLayer('roads') + ' 区)が登録済み。配信の実体(layers/*.json が 200 か)はブラウザの stats.vec45i で確認(静的診断では未検証)');
  } else if (hasRoadSample) {
    roads = e(true, '内蔵サンプルの道路データあり。index.json の layersWards は空(24区レイヤーは登録なし)');
  } else roads = e(false, '道路データなし');
  if (lay) rivers = e(true, '河川: 45I MapLayers 接続(ローカル検出)');
  else if (lw.length) rivers = e(withLayer('waterways') > 0, 'index.json の layersWards に河川(waterways) ' + withLayer('waterways') + ' 区が登録済み(配信の実体はブラウザの stats.vec45i で確認)');
  else if (hasRiverSample) rivers = e(true, '内蔵サンプルの河川データあり(大川/中之島のみ)。layersWards に河川登録なし');
  else rivers = e(false, '河川データなし');
  return { roads, rivers };
}
function layersScope(layersOff, indexLayersWardsCount) {
  return { scope: 'local-maplayers-autodetect', note: 'off=true は --no-auto-layers(クラウド静的 diag 生成時に指定)でローカル MapLayers 自動検出を止めた意味。ext-3dtiles/index.json の layersWards 配信状態とは独立', off: !!layersOff, indexLayersWards: indexLayersWardsCount };
}
module.exports = { vectorDataStatus, layersScope };
