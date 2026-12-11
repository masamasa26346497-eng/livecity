// Issue #77: 本体HTMLの WebGL 初期化失敗フォールバックの配線を静的に保護する（実ブラウザ検証は tools/supplement/verify-webgl-fallback-browser.mjs）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const html = fs.readFileSync(new URL('../public/mission37g-osaka-24ward-mvp.html', import.meta.url), 'utf8');

test('Viewer 生成は try/catch + WebGL1 再試行 + 診断表示で包まれ、失敗時は IIFE を return で止める', () => {
  assert.match(html, /attempt\(false\)/);
  assert.match(html, /requestWebgl1: true/);
  assert.match(html, /showWebglFailure\(lastErr, webglProbe\(\), tried\); return;/);
  assert.match(html, /id = 'lc-webgl-fallback'/);
});
test('診断表示は textContent のみ（innerHTML 不使用）で、原因を断定しない', () => {
  const seg = html.slice(html.indexOf('const showWebglFailure'), html.indexOf('let viewer;'));
  assert.ok(seg.length > 200);
  assert.doesNotMatch(seg, /innerHTML/);
  assert.match(seg, /特定できません/);
});
test('Viewer の既存オプション（座標・requestRenderMode 等）は不変', () => {
  assert.match(html, /requestRenderMode: RR, maximumRenderTimeChange: Infinity,\s*scene3DOnly: true, shouldAnimate: false/);
  assert.match(html, /const PROJ = \{ clat: 34\.604208, clon: 135\.525020, mpd: 111320 \}/);
});
