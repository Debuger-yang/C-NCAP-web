'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/version27.js');
require('../src/project.js');

const {CNCAPOptics: optics, CNCAPProject: project, CNCAP2027: engine} = globalThis;
const options = {step_m: 0.5, max_distance_m: 20};

test('only below-threshold samples contribute a zero-distance engineering estimate', () => {
  const field = {lux: (x, y) => x === 0 ? 0.5 : Math.max(0, 10 - y)};
  const {straight, straight_1_5m} = optics.adbScene(field, options);
  // The two bright lines cross at 9, 7 and 5 m. All three centreline thresholds are missed.
  assert.equal(straight.value_m, null);
  assert.equal(straight.estimated_value_m, (9 + 7 + 5) * 2 / 9);
  assert.equal(straight.zero_filled_samples, 3);
  const centre = straight.samples.filter(sample => sample.line_offset_m === 0);
  for (const sample of centre) {
    assert.equal(sample.estimated_value_m, 0);
    assert.equal(sample.value_m, null);
    assert.equal(sample.peak_lx, 0.5);
  }
  assert.equal(straight_1_5m.value_m, null);
  assert.equal(straight_1_5m.estimated_value_m ?? null, null);
});

test('missing coverage, an unbounded bright region and disagreement between scans stay unevaluated', () => {
  const cases = {
    noReadings: () => null,
    interiorGap: (_x, y) => y > 5 && y < 10 ? null : 0.5,
    missingFarEnd: (_x, y) => y > 15 ? null : 0.5,
    brightFarEnd: () => 8,
    fineOnlyPeak: (_x, y) => y === 5.25 ? 8 : 0.5
  };
  for (const [name, lux] of Object.entries(cases)) {
    const {straight} = optics.adbScene({lux}, options);
    assert.equal(straight.value_m, null, name);
    assert.equal(straight.estimated_value_m ?? null, null, name);
  }
});

test('an ADB field measurement replaces one IES metric and preserves other estimates and glare', () => {
  const s = project.fresh();
  s.year = '2027';
  project.setMode(s, true);
  const flat = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'), 'utf8');
  const grids = {
    'lit.ies': optics.parseIES(flat),
    'dark.ies': optics.parseIES(flat.replace('15000 15000 15000 15000', '0 0 0 0'))
  };
  for (const scene of project.scenes) {
    for (const side of project.sides) {
      s.lamps[scene][side].ies = scene === 'oncoming_50' ? 'dark.ies' : 'lit.ies';
    }
  }
  const run = () => engine.calculate(project.config(s), name => grids[name]);
  const item = (report, id) => report.items.find(row => row.id === id);
  const estimate = run();
  const straight = item(estimate, 'adb.straight');
  assert.equal(straight.value_source, 'ies_estimate');
  assert.ok(straight.score > 0);
  assert.equal(straight.regulation_score, null);
  assert.equal(straight.scenario_values_m.oncoming_50, null);
  assert.equal(straight.scenario_estimates_m.oncoming_50, 0);
  assert.deepEqual(straight.missing_scenarios, ['oncoming_50']);
  assert.ok(estimate.regulation_missing.includes('adb.straight'));
  assert.ok(!estimate.missing.includes('adb.straight'));
  assert.equal(estimate.regulation_unassessed_count, estimate.unassessed_count + 3);
  assert.equal(estimate.regulation_known_subtotal, 0);
  assert.equal(item(estimate, 'adb_glare').score, 0);

  s.measurements.oncoming_50.straight = 100;
  const measured = run();
  const updated = item(measured, 'adb.straight');
  assert.equal(updated.value_source, 'mixed');
  assert.deepEqual(updated.missing_scenarios, []);
  assert.equal(updated.scenario_values_m.oncoming_50, 100);
  assert.ok(Math.abs(updated.value_m - straight.value_m - 100 / 6) < 1e-8);
  assert.ok(updated.regulation_score > 0);
  assert.equal(measured.regulation_known_subtotal, updated.regulation_score);
  assert.equal(measured.regulation_unassessed_count, estimate.regulation_unassessed_count - 1);
  assert.equal(measured.measurement_details.oncoming_50.straight.ies_estimate.estimated_value_m, 0);
  assert.deepEqual(item(measured, 'adb.curve'), item(estimate, 'adb.curve'));
  assert.deepEqual(item(measured, 'adb_glare'), item(estimate, 'adb_glare'));

  for (const side of project.sides) s.lamps.following_200[side].ies = '';
  const incomplete = item(run(), 'adb.straight');
  assert.equal(incomplete.score, null);
  assert.equal(incomplete.regulation_score, null);
  assert.ok(incomplete.missing_scenarios.includes('following_200'));
});
