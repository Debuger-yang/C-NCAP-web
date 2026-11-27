'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/version24.js');

const optics = globalThis.CNCAPOptics;
const ies = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'), 'utf8');
const grid = optics.parseIES(ies);
const pair = {
  left: {ies: 'left', x_m: -0.625, z_m: 0.928},
  right: {ies: 'right', x_m: 0.625, z_m: 0.928}
};
const calculate = (photometry, has_adb = false, evidence = {}, load = () => grid) =>
  CNCAP2024.calculate({has_adb, photometry, evidence}, load);
const item = (report, key = 'basic_glare') => report.items.find(i => i.id === 'adjustments.' + key);

test('2024 propagates measured glare limits without rounding or borrowing 2027 rules', t => {
  const metric = {flux_lm: 0.3, grid_delta_lm: 0, weight1_total_lm: 0.12, weight1_total_delta_lm: 0,
    weight1_cells: Array.from({length: 6}, () => ({flux_lm: 0.02, grid_delta_lm: 0}))};
  t.mock.method(optics, 'weightedFlux2024', () => metric);
  for (const [lm, basic, adb] of [
    [0.259999, -1, -0.6], [0.26, null, null], [0.260001, 0, 0],
    [0.63, 0, 0], [0.630001, -0.5, -0.3], [0.77, -0.5, -0.3], [0.770001, -1, -0.6]
  ]) {
    metric.flux_lm = lm;
    assert.equal(item(calculate({low_beam: pair})).score, basic, 'basic ' + lm);
    assert.equal(item(calculate({low_beam: pair}, true)).score, adb, 'ADB basic ' + lm);
  }
  metric.flux_lm = 0.55;
  metric.weight1_total_lm = 0.38;
  metric.weight1_cells.forEach(cell => { cell.flux_lm = 0.38 / 6; });
  assert.equal(item(calculate({low_beam: pair})).score, 0);
  metric.weight1_total_delta_lm = 0.001;
  assert.match(item(calculate({low_beam: pair})).reason, /0.38/);
  metric.weight1_total_delta_lm = 0;
  metric.weight1_total_lm = 0.42;
  metric.weight1_cells.forEach(cell => { cell.flux_lm = 0.07; });
  const disputed = item(calculate({low_beam: pair}));
  assert.equal(disputed.score, null);
  assert.match(disputed.reason, /单格与合计/);
  metric.flux_lm = 0.80;
  assert.equal(item(calculate({low_beam: pair})).score, -1);
  metric.flux_lm = 0.625;
  metric.grid_delta_lm = 0.01;
  metric.weight1_total_lm = 0.12;
  metric.weight1_cells.forEach(cell => { cell.flux_lm = 0.02; });
  assert.equal(item(calculate({low_beam: pair})).score, null);
});

test('2024 uses only the ADB oncoming 50 m scene for ADB glare and only the basic pair for basic glare', t => {
  let flux = 0.30;
  let delta = 0;
  const integral = t.mock.method(optics, 'weightedFlux2024', (_pair, oncoming) => {
    assert.equal(oncoming, true);
    return {flux_lm: flux, grid_delta_lm: delta};
  });
  const other = calculate({adb_scenarios: {following_50: pair, oncoming_100: pair}}, true);
  assert.equal(integral.mock.callCount(), 0);
  assert.equal(item(other, 'adb_glare').value_source, 'default');
  const run = () => calculate({adb_scenarios: {oncoming_50: pair}}, true);
  const onLimit = run();
  assert.equal(item(onLimit).value_source, 'default');
  assert.equal(item(onLimit, 'adb_glare').score, 0);
  assert.equal(item(onLimit, 'adb_glare').value_source, 'ies');
  assert.equal(onLimit.measurement_details.adb_glare_50m.flux_lm, 0.30);
  flux = 0.300001;
  assert.equal(item(run(), 'adb_glare').score, -0.4);
  delta = 0.001;
  assert.equal(item(run(), 'adb_glare').score, null);
});

test('manual decisions including zero and pending survive IES import; incomplete angular coverage stays pending', () => {
  const basic = {low_beam: pair};
  for (const value of [0, -0.5, -1, null]) {
    const report = calculate(basic, false, {basic_glare: value});
    assert.equal(item(report).score, value);
    assert.equal(item(report).value_source, 'evidence');
  }
  const partial = optics.parseIES(ies.replace(/-90 90\r?\n-90 90/, '-5 5\n-1 1'));
  const report = calculate(basic, false, {}, () => partial);
  assert.equal(item(report).score, null);
  assert.equal(item(report).value_source, 'ies');
  assert.ok(report.missing.includes('adjustments.basic_glare'));
  assert.match(item(report).reason, /配光范围/);
  assert.equal(item(calculate({})).value_source, 'default');
});
