'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/version24.js');
require('../src/engine/version27.js');

const optics = globalThis.CNCAPOptics;
const ies = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'), 'utf8');
const grid = optics.parseIES(ies);
const pair = {
  left: {ies: 'left', x_m: -0.625, y_m: 0, z_m: 0.928},
  right: {ies: 'right', x_m: 0.625, y_m: 0, z_m: 0.928}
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

test('2027 measured low-beam glare uses both area bands, including their exact upper bounds', () => {
  // Columns after flux are the no-ADB scores for area <= 60 and area > 60 cm².
  const cases = [
    [0, -1, -1], [0.26, -1, -1], [0.260001, 0, 0],
    [0.63, 0, 0], [0.630001, -0.5, 0], [0.72, -0.5, 0],
    [0.720001, -0.5, -0.5], [0.77, -0.5, -0.5], [0.770001, -1, -0.5],
    [0.83, -1, -0.5], [0.830001, -1, -1]
  ];
  for (const [flux, smaller, larger] of cases) {
    for (const [area, expected] of [[null, smaller === larger ? smaller : null], [60, smaller], [60.000001, larger]]) {
      for (const adb of [false, true]) {
        const evidence = {basic_glare_lm: flux};
        if (area !== null) evidence.position_lamp_area_cm2 = area;
        const report = CNCAP2027.calculate({has_adb: adb, evidence});
        const glare = report.items.find(i => i.id === 'basic_glare');
        const score = expected === null ? null : expected * (adb ? 0.6 : 1);
        assert.equal(glare.score, score, JSON.stringify({flux, area, adb}));
        assert.equal(glare.regulation_score, score);
        assert.equal(glare.evidence.position_lamp_area_cm2, area);
        assert.equal(report.missing.includes('basic_glare'), score === null);
        if (score === null) assert.match(glare.reason, /面积/);
      }
    }
  }
});

test('2027 ADB oncoming 50 m glare asks for area only in (0.30, 0.36] lm', () => {
  for (const [flux, smaller, larger] of [
    [0, 0, 0], [0.30, 0, 0], [0.300001, -0.4, 0], [0.36, -0.4, 0], [0.360001, -0.4, -0.4]
  ]) {
    for (const [area, score] of [[null, smaller === larger ? smaller : null], [60, smaller], [61, larger]]) {
      const report = CNCAP2027.calculate({has_adb: true, evidence: {adb_glare_lm: flux, position_lamp_area_cm2: area}});
      const glare = report.items.find(i => i.id === 'adb_glare');
      assert.equal(glare.score, score, JSON.stringify({flux, area}));
      assert.equal(glare.regulation_score, score);
      assert.equal(glare.evidence.position_lamp_area_cm2, area);
    }
  }
});

test('2027 IES uncertainty can require area, an actual flux measurement, or neither', t => {
  let flux = 0.627, delta = 0.005;
  t.mock.method(optics, 'weightedFlux', () => ({flux_lm: flux, grid_delta_lm: delta}));
  const run = (evidence = {}) => CNCAP2027.calculate({
    has_adb: false, photometry: {low_beam: pair, projection: 'radial'}, evidence
  }, () => grid).items.find(i => i.id === 'basic_glare');

  // Only the smaller-area band's limit of 0.63 is crossed.
  const pending = run();
  assert.equal(pending.score, null);
  assert.match(pending.reason, /面积/);
  assert.equal(pending.evidence.basic_glare_lm, flux);
  assert.match(run({position_lamp_area_cm2: 60}).reason, /实测/);
  assert.equal(run({position_lamp_area_cm2: 61}).score, 0);
  assert.equal(run({basic_glare_lm: 0.63}).score, 0);

  // Both endpoints carry a full deduction but the interior spans other scores.
  flux = 0.55; delta = 0.35;
  assert.equal(run().score, null);
  assert.match(run().reason, /实测/);

  // At exactly 0.63 lm with no estimated error both area bands score zero.
  flux = 0.63; delta = 0;
  assert.equal(run().score, 0);

  // Oncoming ADB and basic low beam use independent glare flux measurements.
  const photometry = {projection: 'radial', adb_scenarios: {oncoming_50: pair}};
  const oncoming = area => CNCAP2027.calculate({has_adb: true, photometry,
    evidence: {position_lamp_area_cm2: area, basic_glare_lm: 0.1}}, () => grid);
  flux = 0.30; delta = 0.001;
  const scene = oncoming(null);
  assert.equal(scene.items.find(i => i.id === 'basic_glare').score, -0.6);
  assert.equal(scene.items.find(i => i.id === 'adb_glare').score, null);
  assert.equal(scene.measurement_details.adb_glare_50m.flux_lm, flux);
  assert.equal(oncoming(61).items.find(i => i.id === 'adb_glare').score, 0);
  flux = 0.40;
  assert.equal(oncoming(null).items.find(i => i.id === 'adb_glare').score, -0.4);
});

test('2027 missing flux and IES without glare coverage do not acquire a deduction', () => {
  const incomplete = CNCAP2027.calculate({has_adb: true});
  for (const key of ['basic_glare', 'adb_glare']) {
    const glare = incomplete.items.find(i => i.id === key);
    assert.equal(glare.score, null);
    assert.match(glare.reason, /通量/);
    assert.doesNotMatch(glare.reason, /面积/);
  }
  const partial = optics.parseIES(ies.replace(/-90 90\r?\n-90 90/, '-5 5\n-1 1'));
  const report = CNCAP2027.calculate({has_adb: false, photometry: {projection: 'radial', low_beam: pair}}, () => partial);
  const glare = report.items.find(i => i.id === 'basic_glare');
  assert.equal(glare.score, null);
  assert.equal(glare.evidence.basic_glare_lm, null);
  assert.match(glare.reason, /配光范围/);
});
