#!/usr/bin/env node
// public/osaka24-core.js を単独HTMLにインライン化して public/osaka24-official-preview.html を生成する（1ファイルで file:// でも開ける）。
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const CV = "1.108.0";   // file:// で直接開くため classic worker の最終系統(1.121 は module worker で file:// では Chrome が拒否)
const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../public');
const core = fs.readFileSync(path.join(pub, 'osaka24-core.js'), 'utf8').replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Live City 大阪市24区 全域プレビュー（PLATEAU 2025 公式配信・直接ストリーム）</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/cesium@${CV}/Build/Cesium/Widgets/widgets.css">
<script src="https://cdn.jsdelivr.net/npm/cesium@${CV}/Build/Cesium/Cesium.js"></script>
<style>html,body,#c{margin:0;height:100%;background:#0b1020;overflow:hidden}#nf{position:fixed;left:8px;top:8px;background:#050a18e6;color:#ffd580;padding:4px 8px;border-radius:6px;font:11px sans-serif;z-index:5;display:none}</style>
</head><body><div id="c"></div><div id="nf"></div>
<script>${core}</script>
<script>
(function(){
 if(typeof Cesium==='undefined'){var n=document.getElementById('nf');n.style.display='block';n.textContent='Cesium(CDN)を読み込めません。ネットワーク接続を確認してください。';return;}
 Cesium.Ion.defaultAccessToken='';
 const viewer=new Cesium.Viewer('c',{baseLayer:false,baseLayerPicker:false,geocoder:false,homeButton:false,sceneModePicker:false,navigationHelpButton:false,animation:false,timeline:false,fullscreenButton:false,infoBox:false,selectionIndicator:false,scene3DOnly:true,requestRenderMode:true,maximumRenderTimeChange:Infinity});
 viewer.creditDisplay.addStaticCredit(new Cesium.Credit('Project PLATEAU 大阪市 2025 建築物モデル(国土交通省)'));
 const scene=viewer.scene;scene.globe.baseColor=Cesium.Color.fromCssColorString('#13203a');scene.globe.enableLighting=false;
 scene.skyAtmosphere.show=false;scene.skyBox.show=false;scene.sun.show=false;scene.moon.show=false;scene.backgroundColor=Cesium.Color.fromCssColorString('#0b1020');scene.fog.enabled=false;
 scene.screenSpaceCameraController.minimumZoomDistance=30;
 const api=Osaka24.mount({Cesium,viewer,corner:'left:8px;top:8px'});
 api.homeOblique();
 document.getElementById('o24bar').click();   // 単独版は既定で開く（画面は覆わない幅）
})();
</script></body></html>
`;
fs.writeFileSync(path.join(pub, 'osaka24-official-preview.html'), html); console.log('written', html.length);
