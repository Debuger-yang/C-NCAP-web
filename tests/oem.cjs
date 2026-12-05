'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {readFileSync} = require('node:fs');
const {runInThisContext} = require('node:vm');
const {buildSync} = require('esbuild');

// Exercise the same rule files and dependency loading as the browser/worker.
const bundle = buildSync({
  entryPoints: [resolve(__dirname, '../src/entry-engines.js')],
  bundle: true, write: false, format: 'iife', target: 'es2022'
});
runInThisContext(bundle.outputFiles[0].text);
require('../src/project.js');
require('../src/calculation-session.js');

function report(brand, values = {}, options = {}) {
  return OEMLighting.calculate({brand, values, ...options});
}
function item(report, id) {
  const result = report.items.find(row => row.id === id);
  assert.ok(result, 'Missing metric ' + id);
  return result;
}

test('all twelve source worksheets are accessible and a new project has no observations', () => {
  const names = ['changan', 'baic', 'foton', 'geely', 'dongfeng_sanli', 'nissan', 'chery',
    'chery_passenger', 'jac', 'chery_vave', 'dongfeng_road', 'liuqi'];
  assert.deepEqual(Object.keys(OEMLighting.brands).sort(), names.sort());
  for (const name of names) {
    const result = report(name);
    assert.ok(result.items.length > 0, name);
    assert.ok(result.items.every(row => row.value == null), name + ' imported a sample as a measurement');
    assert.equal(result.total, null, name);
  }
});

test('source thresholds and directions of grades survive import for the original manufacturers', () => {
  const baic = val => item(report('baic', {lb_r04: val}), 'lb_r04');
  assert.deepEqual([120, 160, 220].map(val => baic(val).grade), [1, 2, 3]);
  assert.equal(baic(119.99).status, 'fail');
  assert.equal(item(report('foton', {lb_r10: 35}), 'lb_r10').status, 'pass');
  assert.equal(item(report('foton', {lb_r10: 35.01}), 'lb_r10').status, 'fail');
  assert.equal(item(report('geely', {lb_e3: 12}), 'lb_e3').status, 'pass');
  assert.equal(item(report('geely', {hb_e8: 2.99}), 'hb_e8').status, 'fail');
  assert.equal(item(report('dongfeng_sanli', {lb_wmax: 22}), 'lb_wmax').grade, 2);
  assert.equal(item(report('nissan', {lb_r11: 85}), 'lb_r11').status, 'must_only');
  assert.equal(item(report('chery', {lb_r06: 1000}), 'lb_r06').status, 'pass');
  assert.equal(item(report('changan', {lb_r34: 11}), 'lb_r34').status, 'pass');
  assert.equal(item(report('changan', {lb_r34: 10.99}), 'lb_r34').status, 'fail');
});

test('Chery lamp class and auxiliary setting choose the matching target cell', () => {
  const result = (variant, key, value) => item(report('chery_passenger', {[key]: value}, {variant}), key);
  assert.equal(result('led_a_base', 'lb_r02', 115).status, 'fail');
  assert.equal(result('led_b_base', 'lb_r02', 115).status, 'pass');
  assert.equal(result('led_c_aux', 'lb_r06', 18).status, 'pass');
  assert.equal(result('led_c_aux', 'lb_r06', 17.99).status, 'fail');
  assert.equal(result('led_c_base', 'lb_r06', 8).status, 'pass');
  assert.equal(result('halogen_base', 'lb_r06', 12).status, 'pass');
  const missing = result('halogen_aux', 'lb_r06', 50);
  assert.equal(missing.value, 50);
  assert.equal(missing.status, 'needs_condition');
  assert.match(missing.reason, /C6/);
  assert.equal(result(undefined, 'lb_r02', 120).status, 'needs_condition');
});

test('the new VAVE, JAC, Dongfeng and Liuqi targets use independent worksheet values', () => {
  assert.equal(item(report('chery_vave', {lb_r02: 94}), 'lb_r02').status, 'pass');
  assert.equal(item(report('chery_vave', {hb_r10: 165.99}), 'hb_r10').status, 'fail');
  assert.equal(item(report('jac', {lb_r12: 34}), 'lb_r12').status, 'pass');
  assert.equal(item(report('jac', {hb_r110: 8.49}), 'hb_r110').status, 'fail');
  assert.equal(item(report('dongfeng_road', {lb_wmax: 24}), 'lb_wmax').grade, 1);
  assert.equal(item(report('liuqi', {lb_w5: 14}), 'lb_w5').grade, 6);
  assert.equal(item(report('liuqi', {lb_w5: 4}), 'lb_w5').grade, 1);
});

test('a specified width band finds its interior maximum, preserving road axes and missing IES samples', t => {
  let field;
  t.mock.method(CNCAPOptics, 'makePair', () => ({lux: (x,y,z) => field(x,y,z)}));
  const positions = {left: {ies: 'left.ies'}, right: {ies: 'right.ies'}};
  function width(lux, axis, halfWidth = 20) {
    field = lux;
    const report = OEMLighting.calculate({
      brand: 'chery_vave',
      geometry: {chery_width_axis: axis, plane_z_m: 0},
      photometry: {low_beam: positions, half_width_m: halfWidth, max_distance_m: 100}
    }, () => ({metadata: () => ({})}));
    return item(report, 'lb_r07'); // 5 lx, 15–24 m
  }
  const triangle = (x, y) => Math.max(0, 15 - Math.abs(x) - Math.abs(y - 19));
  assert.equal(width(triangle, 'forward').value, 20);
  assert.match(width(triangle, undefined).reason, /坐标方向/);
  assert.match(width((x,y) => x === 0 ? null : triangle(x,y), 'forward').reason, /缺口/);
  assert.match(width(triangle, 'forward', 2).reason, /边界/);
  const rotated = (x, y) => Math.max(0, 15 - Math.abs(y - 50) - Math.abs(x + 19));
  assert.equal(width(rotated, 'left').value, 20);
  assert.match(width(rotated, 'right').reason, /未测得/);
});

test('saving, reopening and switching OEM profiles keeps measurements and class together', async () => {
  const original = CNCAPProject.fresh();
  original.year = 'oem';
  original.oem = {brand: 'chery_passenger', profiles: {
    chery_passenger: {variant: 'led_b_aux', geometry: {chery_width_axis: 'forward'}, values: {lb_r06: 20}},
    chery_vave: {geometry: {}, values: {lb_r06: 6}}
  }};
  const restored = CNCAPProject.open(await CNCAPProject.portable(original));
  assert.equal(restored.year, 'oem');
  assert.equal(restored.oem.brand, 'chery_passenger');
  const session = createCNCAPCalculationSession({workerSource: null});
  const first = (await session.run(restored)).oem;
  assert.ifError(first.error);
  assert.equal(item(first.report, 'lb_r06').status, 'pass');
  restored.oem.brand = 'chery_vave';
  assert.equal(item((await session.run(restored)).oem.report, 'lb_r06').status, 'fail');
  restored.oem.brand = 'chery_passenger';
  assert.equal(CNCAPProject.config(restored).variant, 'led_b_aux');
  assert.equal(CNCAPProject.config(restored).geometry.chery_width_axis, 'forward');
});

test('the browser batch calculates a BAIC point from both IES files in their installed positions', async () => {
  const project = CNCAPProject.fresh();
  project.year = 'oem';
  project.oem = {brand: 'baic', profiles: {}};
  project.options.projection = 'radial';
  const data = readFileSync(resolve(__dirname, 'fixtures/flat-type-a.ies'));
  for (const side of ['left', 'right']) {
    const path = side + '.ies';
    project.lamps.low_beam[side].ies = path;
    project.assets.set(path, new Blob([data]));
  }
  const session = createCNCAPCalculationSession({workerSource: null});
  const outcome = (await session.run(project)).oem;
  assert.ifError(outcome.error);
  const r = item(outcome.report, 'lb_r04');
  const expected = 30000 / (10 ** 2 + 0.75 ** 2 + (0.75 - 0.20) ** 2);
  assert.ok(Math.abs(r.value - expected) < 1e-8);
  assert.equal(r.value_source, 'IES 工程估算');
  assert.equal(r.grade, 3);
  assert.equal(item(outcome.report, 'hb_r11').value, null);
});
