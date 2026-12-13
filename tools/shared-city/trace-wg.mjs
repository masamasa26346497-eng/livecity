import fs from 'node:fs';
import { createMainServer } from '/home/runner/work/livecity/livecity/tools/shared-city/serve-main.mjs';
import { launchBrowser } from '/home/runner/work/livecity/livecity/tools/lib/cdp-browser.js';
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
const log=[]; const {srv}=createMainServer({log,capture:true,deriveMeta:process.argv[4]==='derive'}); await new Promise(r=>srv.listen(0,'127.0.0.1',r)); const port=srv.address().port;
const qs=process.argv[2]||'?ext45=1&wardgroups=1'; const grp=process.argv[3]||'core';
const b=await launchBrowser({width:1280,height:800}); const page=b.page; const ev=(js)=>page.evaluate(js).catch(e=>({__err:String(e.message).slice(0,200)}));
const cons=[]; page.on('Runtime.consoleAPICalled',p=>{ if(cons.length<40) cons.push(p.type+': '+(p.args||[]).map(a=>a.value??a.description).join(' ').slice(0,200)); });
await page.send('Page.navigate',{url:`http://127.0.0.1:${port}/mission37g-osaka-24ward-mvp.html${qs}`});
for(let i=0;i<60;i++){ const r=await ev('!!document.querySelector("[data-group]")'); if(r===true)break; await sleep(1000);} 
console.log('groups', await ev('Array.from(document.querySelectorAll("[data-group]")).map(e=>e.dataset.group)'));
await ev(`document.querySelector('[data-group="${grp}"]')&&document.querySelector('[data-group="${grp}"]').click()`);
await sleep(15000);
console.log('zoom', JSON.stringify(await ev(`(()=>{const v=window.__lcViewer,C=Cesium,pr=v.scene.primitives;for(let i=0;i<pr.length;i++){const t=pr.get(i);if(t&&t.tilesLoaded!==undefined&&t.boundingSphere){v.camera.lookAtTransform(C.Matrix4.IDENTITY);v.camera.lookAt(t.boundingSphere.center,new C.HeadingPitchRange(0,C.Math.toRadians(-45),1500));v.scene.requestRender();return 'ok'}}return 'no tileset'})()`)));
for(let i=0;i<3;i++){ await sleep(10000); console.log(i*10+10,'s',JSON.stringify(await ev(`(()=>{const s=window.__mission37g,v=window.__lcViewer,C=Cesium;const cp=v.camera.positionCartographic;let ts=[];const pr=v.scene.primitives;for(let i=0;i<pr.length;i++){const t=pr.get(i);if(t&&t.tilesLoaded!==undefined)ts.push({ready:t.ready,loaded:t.tilesLoaded,sel:t._selectedTiles&&t._selectedTiles.length,n:t.statistics&&t.statistics.numberOfTilesTotal,show:t.show,b:t.boundingSphere&&Math.round(t.boundingSphere.radius)});}return {cam:[C.Math.toDegrees(cp.longitude).toFixed(4),C.Math.toDegrees(cp.latitude).toFixed(4),Math.round(cp.height)],vt:s.visibleTiles,ts, state:s.wg.state, err:s.errors}})()`)));}
console.log(JSON.stringify(await ev(`(()=>{const s=window.__mission37g;return {wg:s.wg,allMode:s.allMode,metaNet:s.metaNet,metaDiag:s.metaDiag,extraMeta:s.extraMeta,buildingState:s.buildingState,visibleTiles:s.visibleTiles,fails:s.fails||s.failures||null,keys:Object.keys(s)}})()`),null,1).slice(0,5000));
console.log(cons.join('\n'));
const bad={}; log.filter(e=>/404/.test(e.cls)).forEach(e=>bad[e.path]=(bad[e.path]||0)+1); console.log('404',JSON.stringify(bad).slice(0,800));
console.log('served', log.filter(e=>e.cls==='legacy'||e.cls==='shared').map(e=>e.path).slice(0,30));
await b.close(); srv.close();
