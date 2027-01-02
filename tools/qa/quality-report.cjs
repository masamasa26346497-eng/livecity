#!/usr/bin/env node
'use strict';
// Mission 255: 検収レポート(livecity.quality.report/1)の整合検査 CLI。
//   node tools/qa/quality-report.cjs <report.json>   ... 整合検査。終了コード 0=overall pass かつ整合 / 1=fail・不整合 / 2=incomplete・blocked(未達)
// 検収URL(?qa=1)の画面から「JSONダウンロード」したファイルを渡す。通信なし。
const fs = require('fs');
function verify(r) {
  const p = [];
  if (!r || r.schema !== 'livecity.quality.report/1') p.push('schema 不一致');
  if (!Array.isArray(r && r.gates) || !r.gates.length) p.push('gates なし');
  else {
    const req = r.gates.filter((g) => g.required);
    const exp = req.some((g) => g.status === 'fail') ? 'fail' : (req.every((g) => g.status === 'pass') && r.dataClass === 'real-delivered' && r.environmentClass === 'gpu-webgl2' ? 'pass' : (req.some((g) => g.status === 'blocked') ? 'blocked' : 'incomplete'));
    if (exp !== r.overall) p.push(`overall 不整合: 期待 ${exp} / 実際 ${r.overall}`);
    if (r.overall === 'pass' && r.dataClass !== 'real-delivered') p.push('pass なのに実データ指紋が未確認');
  }
  return p;
}
module.exports = { verify };
if (require.main === module) {
  const f = process.argv[2]; if (!f) { console.error('usage: quality-report.cjs <report.json>'); process.exit(1); }
  const r = JSON.parse(fs.readFileSync(f, 'utf8')), p = verify(r);
  console.log(JSON.stringify({ problems: p, overall: r.overall, dataClass: r.dataClass, environmentClass: r.environmentClass, summary: r.summary }, null, 1));
  process.exit(p.length || r.overall === 'fail' ? 1 : (r.overall === 'pass' ? 0 : 2));
}
