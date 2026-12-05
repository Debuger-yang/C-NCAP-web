'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const esbuild = require('esbuild');

const bundle = esbuild.buildSync({entryPoints: [path.resolve(__dirname, '../src/engine/oem.js')],
  bundle: true, write: false, format: 'iife', target: 'es2022'});
vm.runInThisContext(bundle.outputFiles[0].text);

test('Dongfeng shared angle target and appendix-only dark zone do not produce a vehicle grade', () => {
  const result = OEMLighting.calculate({brand: 'dongfeng_road', values: {lb_alpha: 45, lb_dark_zone: 3.5}});
  const angle = result.items.find(row => row.id === 'lb_alpha');
  const zone = result.items.find(row => row.id === 'lb_dark_zone');
  assert.equal(angle.status, 'pass');
  assert.deepEqual(angle.assessments.map(a => a.cell), ['K4']);
  assert.equal(zone.value, 3.5);
  assert.equal(zone.status, 'measured_only');
  assert.match(zone.reason, /附录 A/);
  assert.equal(result.total, null);
});

test('Liuqi awards the highest attained level at the tighter high-beam width boundaries', () => {
  const inputs = [[3.99, null], [4, 1], [6, 2], [8, 3], [10, 4], [12, 5], [14, 6]];
  for (const [value, grade] of inputs) {
    const report = OEMLighting.calculate({brand: 'liuqi', values: {hb_w100: value}});
    const width = report.items.find(row => row.id === 'hb_w100');
    assert.equal(width.grade, grade);
    assert.equal(width.status, grade === null ? 'fail' : 'graded');
    assert.equal(width.assessments.at(-1).cell, 'E17');
  }
});

test('applying an OEM sample mounting changes only LB/HB horizontal offsets and heights', () => {
  const ui = esbuild.buildSync({entryPoints: [path.resolve(__dirname, '../src/ui/Oem.jsx')],
    bundle: true, write: false, format: 'iife', globalName: 'OemMountTest', target: 'es2022',
    define: {'process.env.NODE_ENV': '"production"'}});
  const {applyReferenceMount} = vm.runInThisContext(ui.outputFiles[0].text + '\nOemMountTest');
  const pair = beam => Object.fromEntries(['left','right'].map(side => [side,
    {x_m: 1.1, z_m: 1.2, y_m: 0.33, yaw_deg: 3, pitch_deg: -.2, ies: beam + '-' + side + '.ies'}]));
  const original = {low_beam: pair('LB'), high_beam: pair('HB'), oncoming_50: pair('ADB')};
  for (const [brand, index, lowHeight, lowHalf, highHeight, highHalf] of [
    ['changan', 0, .75, .75, .75, .75],
    ['changan', 1, .75, .785, .75, .785],
    ['nissan', 0, .78, .675, .78, .675],
    ['chery', 0, .703, .988, .788, .988],
    ['chery', 1, .677, .969, .874, .96]
  ]) {
    const lamps = structuredClone(original);
    applyReferenceMount(lamps, brand, index);
    assert.deepEqual(lamps.oncoming_50, original.oncoming_50);
    for (const [beam, height, half] of [['low_beam',lowHeight,lowHalf], ['high_beam',highHeight,highHalf]]) {
      for (const [side, sign] of [['left',-1],['right',1]]) {
        assert.deepEqual(lamps[beam][side], {...original[beam][side], x_m: sign * half, z_m: height});
      }
    }
  }
});

