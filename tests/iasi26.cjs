'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine/iasi-glare.js');
require('../src/engine/iasi26.js');
const {calculate} = globalThis.CIASI2026;
const row = (report, id) => report.items.find(item => item.id === id);
const scenes = ['straight_right', 'straight_left', 'left_250', 'right_250', 'left_150', 'right_150'];

test('a fixed vertical photometer on a curve uses each lamp incidence on its normal', () => {
  require('../src/engine/optics.js');
  const lamp = {grid: {candela: () => 1000}, x_m: 0, y_m: 0, z_m: 1};
  const pair = CNCAPOptics.makePair(lamp, lamp);
  const expected = 2 * 1000 / 100;
  assert.equal(pair.lux(0, 10, 1, 'radial'), expected);
  assert.equal(pair.lux(0, 10, 1, [0, 1, 0]), pair.lux(0, 10, 1, 'vertical'));
  assert.equal(pair.lux(0, 10, 1, [0.8, 0.6, 0]), 0.6 * expected);
  assert.equal(pair.lux(0, 10, 1, [0, -1, 0]), 0);
});

test('IES job scores optical fields, preserves manual overrides and exports their provenance', async () => {
  require('../src/engine/optics.js');
  require('../src/engine/iasi-road.js');
  require('../src/engine/runtime.js');
  require('../src/reports/export.js');
  const fs = require('node:fs');
  const path = require('node:path');
  const dark = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'), 'utf8')
    .replace('15000 15000 15000 15000', '0 0 0 0');
  const lamp = {ies: 'dark.ies', x_m: -0.625, y_m: 0, z_m: 0.928};
  const pair = {left: lamp, right: {...lamp, x_m: 0.625}};
  const config = {
    photometry: {low_beam: pair, high_beam: pair},
    measurements: {high_beam: {right_150: 57.5}, glare: {straight: 25}},
    evidence: {has_adb: false, leveling: false, auto_beam: false}
  };
  const sources = [{reference: lamp.ies, path: lamp.ies, file: new Blob([dark])}];
  const report = await runCNCAP('iasi2026', config, sources);
  assert.equal(report.complete, true);
  assert.equal(row(report, 'high_beam.right_150').score, 0.4375);
  assert.equal(row(report, 'high_beam.right_150').value_source, 'measured');
  assert.equal(row(report, 'glare.straight').score, -0.9);
  assert.equal(row(report, 'glare.left_150').value_source, 'ies_estimate');
  assert.equal(row(report, 'glare.left_150').value, 0);
  assert.equal(row(report, 'low_beam.straight_right').value_m, 0);
  assert.equal(report.inputs.low_beam.left.file.path, lamp.ies);
  assert.deepEqual(config.measurements.high_beam, {right_150: 57.5});
  const workbook = new TextDecoder().decode(CNCAPExport.xlsx(report));
  for (const label of ['道路仿真明细', 'IES 道路仿真', '录入实测值', 'dark.ies']) assert.ok(workbook.includes(label));
});
function example() {
  const byScene = readings => Object.fromEntries(scenes.map((key, i) => [key, readings[i]]));
  return {measurements: {
    low_beam: byScene([70, 40, 40, 50, 40, 45]),
    high_beam: byScene([150, 140, 70, 70, 60, 60]),
    glare: {straight: 0, left_250: 0, right_250: 0, left_150: 0, right_150: 0}
  }, evidence: {leveling: true, auto_beam: true, four_following: true, four_oncoming: true,
    two_following: true, two_oncoming: true}};
}
test('April slides 29–33 give 10 + 5 + 2 points and leave absent road data pending', () => {
  const report = calculate(example());
  assert.equal(report.total, 17);
  assert.deepEqual(report.base_subtotals, {low_beam: 10, high_beam: 5, glare: 0, advanced: 2});
  assert.equal(report.items.length, 23);
  assert.equal(calculate().missing.length, 23);
  const c = example();
  delete c.measurements.low_beam.straight_left;
  assert.equal(calculate(c).total, null);
  assert.equal(calculate(c).known_subtotal, 14);
  c.measurements.low_beam.straight_left = 0;
  assert.equal(calculate(c).total, 14);
});
test('all visibility segments clamp below, interpolate between and saturate at the published boundaries', () => {
  for (const [group, minimums, maximums, points] of [
    ['low_beam', [50, 20, 30, 40, 30, 35], [70, 40, 40, 50, 40, 45], [3, 3, 1, 1, 1, 1]],
    ['high_beam', [120, 110, 50, 50, 40, 40], [150, 140, 70, 70, 60, 60], [1.5, 1.5, .5, .5, .5, .5]]
  ]) {
    scenes.forEach((key, i) => {
      const a = minimums[i], b = maximums[i], max = points[i];
      for (const [d, expected] of [[0, 0], [a, 0], [(a + b) / 2, max / 2], [b, max], [b + 1, max]]) {
        const r = calculate({measurements: {[group]: {[key]: d}}});
        assert.equal(row(r, group + '.' + key).score, expected);
      }
    });
  }
});
test('glare retains uncapped raw percent; conflicting aggregate blocks the total without discarding item scores', () => {
  const c = example();
  c.measurements.glare.straight = {actual_limit_lx: [[3, 2], [6, 2]], complete_curve: false};
  assert.equal(calculate(c).total, null);
  c.measurements.glare.straight.complete_curve = true;
  assert.equal(calculate(c).total, 13.4);
  const glare = row(calculate(c), 'glare.straight');
  assert.equal(glare.value, 200);
  assert.equal(glare.score, -3.6);
  c.measurements.glare.right_150 = 20;
  const review = calculate(c);
  assert.equal(review.total, null);
  assert.equal(review.known_subtotal, 13.28);
  assert.equal(review.base_subtotals.glare, -3.72);
  assert.deepEqual(review.missing, ['glare_aggregation_policy']);
  assert.match(review.aggregation_issue, /P30.*P33/);
});
test('advanced headlamps honor April two-wheeler weights, effective distance and the 1.5 s criterion', () => {
  const c = example();
  c.evidence.two_following = {evaluation_distance_m: 100, response_s: 1.5};
  c.evidence.two_oncoming = {evaluation_distance_m: 399, response_s: 1.5};
  let r = calculate(c);
  assert.equal(row(r, 'advanced.two_following').score, .3);
  assert.equal(row(r, 'advanced.two_oncoming').score, null);
  c.evidence.two_oncoming.evaluation_distance_m = 400;
  assert.equal(row(calculate(c), 'advanced.two_oncoming').score, .2);
  c.evidence.two_oncoming.response_s = 1.5001;
  c.evidence.two_following.response_s = 'no_response';
  assert.equal(calculate(c).total, 16.5);
  c.evidence = {has_adb: false, leveling: false, auto_beam: false};
  r = calculate(c);
  assert.equal(r.total, 15);
  c.evidence.four_following = true;
  assert.throws(() => calculate(c), /冲突/);
});
test('invalid distances, lux, evidence types and foreign measurement keys do not silently score', () => {
  assert.throws(() => calculate({measurements: {low_beam: {straight_right: 221}}}), /220/);
  assert.throws(() => calculate({measurements: {high_beam: {right_150: 121}}}), /120/);
  assert.throws(() => calculate({measurements: {low_beam: {straight_right: -1}}}), /非负/);
  assert.throws(() => calculate({measurements: {low_beam: {straight: 100}}}), /未知/);
  assert.throws(() => calculate({measurements: {glare: {straight: -1}}}), /非负/);
  assert.throws(() => calculate({evidence: {leveling: 'false'}}), /是或否/);
});
