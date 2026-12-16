// HTTP 4xx/5xx の URL を「パス種別」に分類する(個別ID・座標・ward固有の数字は出さない)。Issue #77: 404 の URL別内訳。
export function classifyRequestUrl(urlStr) {
  let u; try { u = new URL(urlStr); } catch { return { host: 'invalid', kind: 'invalid' }; }
  const p = u.pathname, host = u.hostname === '127.0.0.1' || u.hostname === 'localhost' ? 'loopback' : u.hostname;
  let kind = 'other';
  if (host !== 'loopback') kind = /\/xyz\/|\/std\/|\/blank\//.test(p) ? 'external-map-tile' : 'external-other';
  else if (/\/layers-report\.json$/.test(p)) kind = 'ward-layers-report';
  else if (/\/(roads|waterways|parks|railways)\.json$/.test(p)) kind = 'ward-vector-layer:' + p.match(/\/(roads|waterways|parks|railways)\.json$/)[1];
  else if (/ext-3dtiles\/index\.json$/.test(p)) kind = 'ext3dtiles-shared-index';
  else if (/\/ext-3dtiles\//.test(p)) kind = /tileset\.json$/.test(p) ? 'ext3dtiles-tileset' : /\.glb$/.test(p) ? 'ext3dtiles-glb' : 'ext3dtiles-sidecar(attrs/ids/lod)';
  else if (/towns-24(\.local)?\.json$/.test(p)) kind = 'towns-data';
  else if (/stations-24(\.local)?\.json$/.test(p)) kind = 'stations-data';
  else if (/favicon\.ico$/.test(p)) kind = 'favicon';
  else if (/__lc_data\//.test(p)) kind = 'supplement-overlay';
  else if (/supplement/.test(p)) kind = 'supplement-other';
  return { host, kind };
}
export function tallyBad(tally, status, urlStr) { const c = classifyRequestUrl(urlStr), k = `${status} ${c.host === 'loopback' ? '' : c.host + ' '}${c.kind}`.replace(/\s+/g, ' '); tally[k] = (tally[k] || 0) + 1; return k; }
