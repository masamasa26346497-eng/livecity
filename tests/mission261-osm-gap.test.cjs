const test = require('node:test'); const assert = require('node:assert'); const fs = require('fs'); const os = require('os'); const path = require('path'); const { spawnSync } = require('child_process');
test('osm-gap-probe: 合成fixtureで covered / uncovered candidate / micro を分類(実データ検証ではない)', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'og-')); fs.mkdirSync(path.join(d, 'jl'));
  const LAT0 = 34.604208, LON0 = 135.52502, CL = Math.cos(LAT0 * Math.PI / 180);
  const sq = (lat, lon, m) => { const dl = m / 111320, dn = m / (111320 * CL); return [[lat, lon], [lat, lon + dn], [lat + dl, lon + dn], [lat + dl, lon], [lat, lon]]; };
  const xz = (g) => g.slice(0, 4).map(([la, lo]) => [(lo - LON0) * CL * 111320, -(la - LAT0) * 111320]);
  const A = sq(34.70, 135.50, 20), B = sq(34.701, 135.50, 20), C = sq(34.702, 135.50, 2);
  fs.writeFileSync(path.join(d, 'jl', 'm.jsonl'), JSON.stringify({ id: 'x', fp: xz(A) }) + '\n');
  fs.writeFileSync(path.join(d, 'osm.json'), JSON.stringify({ queries: 0, failedQueries: 0, ways: [{ id: 1, tags: { building: 'yes' }, g: A }, { id: 2, tags: { building: 'yes', height: '9' }, g: B }, { id: 3, tags: { building: 'yes' }, g: C }, { id: 4, tags: { building: 'shed' }, g: sq(34.703, 135.50, 20) }] }));
  const r = spawnSync('node', ['tools/shared-city/osm-gap-probe.mjs', '--jsonl-dir', path.join(d, 'jl'), '--bbox', '34.69,135.49,34.71,135.51', '--osm-json', path.join(d, 'osm.json'), '--out', path.join(d, 'r.json'), '--cand-out', path.join(d, 'c.jsonl')], { encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr); const rep = JSON.parse(fs.readFileSync(path.join(d, 'r.json'), 'utf8'));
  assert.strictEqual(rep.overlapVsPlateau2024.covered, 1); assert.strictEqual(rep.uncovered.candidate, 1); assert.strictEqual(rep.uncovered.micro, 1); assert.strictEqual(rep.uncovered.structure, 1); assert.strictEqual(rep.candidatesWithOsmHeightTag, 1);
  const c = JSON.parse(fs.readFileSync(path.join(d, 'c.jsonl'), 'utf8').trim()); assert.strictEqual(c.publishable, false); assert.strictEqual(c.adopted, false); assert.strictEqual(c.height, 9);
});
