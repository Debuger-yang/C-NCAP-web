'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {fromSamples, fromRoadTrace} = require('../src/engine/iasi-glare.js');

test('April C-IASI glare takes the largest positive percent excess in the complete table', () => {
  assert.equal(fromSamples([[0, 2], [6, 4], [3, 4]], true), 50);
  assert.equal(fromSamples([[0, 2], [2, 2]]), 0);
  assert.equal(fromSamples([[6, 2]]), 200);
});

test('an incomplete glare table stays pending even if the available row exceeds its limit', () => {
  assert.equal(fromSamples([], true), null);
  assert.equal(fromSamples([[15, 1]], false), null);
  assert.equal(fromSamples([[15, 1], [null, 4]]), null);
  assert.equal(fromSamples([[2, null]]), null);
});

test('invalid illuminance readings report the offending row', () => {
  for (const invalid of [[1, 0], [1, -1], [-1, 1], ['2', 1], [null, Infinity], [2], [2, 3, 4]]) {
    assert.throws(() => fromSamples([[0, 4], invalid]), /第 2 行/);
  }
  assert.throws(() => fromSamples([[Number.MAX_VALUE, Number.MIN_VALUE]]), /第 1 行/);
});

test('P4 exposure sums disconnected bright sections and interpolates both threshold crossings', () => {
  // Two synthetic trapezoids with the same 1/2 lx cumulative distances as the
  // 2023 Annex B straight-road example. Moving the gap must not change exposure.
  const trace = [[5, 0], [10, 0], [19, 3], [22, 3], [31, 0],
    [40, 0], [49, 3], [52, 3], [61, 0], [220, 0]];
  const result = fromRoadTrace('straight', trace);
  assert.equal(result.exposure_2_lx_m, 18);
  assert.equal(result.exposure_1_lx_m, 30);
  assert.equal(result.rho_percent, 0);
  const moved = trace.map(([d, e], i) => [i >= 5 && i <= 8 ? d + 20 : d, e]);
  assert.deepEqual(fromRoadTrace('straight', moved), result);
});

test('April cumulative glare considers a limit-curve breakpoint between measured lux vertices', () => {
  // Exposure is linear from 7 lx at zero metres to 0 at 100 m. Its worst ratio
  // occurs at the straight-road limit kink (45 m, 1 lx), not at a sample vertex.
  const result = fromRoadTrace('straight', [[5, 3], [10, 7], [110, 0], [220, 0]]);
  assert.equal(result.worst.exposure_m, 45);
  assert.ok(Math.abs(result.worst.actual_lx - 3.85) < 1e-12);
  assert.equal(result.worst.limit_lx, 1);
  assert.ok(Math.abs(result.rho_percent - 285) < 1e-10);
});

test('April uses separate right-turn limits and full constant-lux plateau lengths', () => {
  const constant = [[5, 10], [10, 0.75], [120, 0.75]];
  for (const scene of ['left_150', 'left_250']) assert.equal(fromRoadTrace(scene, constant).rho_percent, 50);
  for (const scene of ['right_150', 'right_250']) assert.equal(fromRoadTrace(scene, constant).rho_percent, 0);
  const straight = fromRoadTrace('straight', [[5, 0], [10, 1], [220, 1]]);
  assert.equal(straight.rho_percent, 100);
  assert.equal(straight.exposure_1_lx_m, 210);
});

test('near-field excess alone stays pending, a fully penalised far field decides the capped score', () => {
  const fail = fromRoadTrace('right_150', [[5, 0], [7.5, 11], [10, 0], [120, 0]]);
  assert.equal(fail.near_peak_lx, 11);
  assert.equal(fail.far_percent, 0);
  assert.equal(fail.rho_percent, null);
  const capped = fromRoadTrace('straight', [[5, 11], [10, 2], [220, 2]]);
  assert.equal(capped.capped_only, true);
  assert.equal(capped.rho_percent, 100);
  assert.equal(capped.far_percent, 300);
});

test('incomplete road traces and malformed inputs cannot silently score', () => {
  for (const trace of [[], [[6, 1], [10, 1], [220, 1]], [[5, 0], [11, 1], [220, 1]],
    [[5, 0], [10, 1], [119, 1]], [[5, 0], [10, 1], [10, 2], [220, 1]],
    [[5, 0], [10, 1], [100, null], [220, 1]], [[5, 0], [10, -1], [220, 1]]]) {
    const result = fromRoadTrace('straight', trace);
    assert.equal(result.rho_percent, null);
    assert.ok(result.reason);
  }
  assert.throws(() => fromRoadTrace('unknown', []), /未知/);
  assert.equal(fromRoadTrace('straight', [[5, 0], [10, 1], [220, Number.MAX_VALUE]]).rho_percent, null);
});
