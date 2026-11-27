'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine/optics.js');
const {weightedFlux, weightedFlux2024} = globalThis.CNCAPOptics;

function near(actual, expected) {
  assert.ok(Math.abs(actual - expected) < 1e-11, `${actual} versus ${expected}`);
}

test('2024 low beam records the six weight-one cells in figure order', () => {
  const field = {lux(x, y, z, projection) {
    assert.equal(y, 50);
    assert.equal(projection, 'vertical');
    return 1;
  }};
  const cellArea = 1.15 * 0.138;
  const report = weightedFlux2024(field);
  near(report.flux_lm, 17 * cellArea);
  near(report.grid_delta_lm, 0);
  near(report.weight1_total_lm, 6 * cellArea);
  near(report.weight1_total_delta_lm, 0);
  assert.deepEqual(report.weight1_cells.map(c => [c.row, c.column]), [[3,4],[3,5],[3,6],[4,4],[4,5],[4,6]]);
  for (const cell of report.weight1_cells) {
    near(cell.flux_lm, cellArea);
    near(cell.grid_delta_lm, 0);
  }
  // Only row 4, column 5 receives illumination (2 lx).
  const spot = weightedFlux2024({lux(x, y, z) {
    return x > -3.3 && x < -2.15 && z > 1.068 && z < 1.206 ? 2 : 0;
  }});
  near(spot.flux_lm, 2 * cellArea);
  near(spot.weight1_total_lm, spot.flux_lm);
  for (const cell of spot.weight1_cells)
    near(cell.flux_lm, cell.row === 4 && cell.column === 5 ? 2 * cellArea : 0);
});

test('ADB uses its narrower 50 m screen and reports both weight-one cells', () => {
  const field = {lux: () => 1};
  const cellArea = 2.45 * 0.138;
  const report = weightedFlux2024(field, true);
  near(report.flux_lm, 3.2 * cellArea);
  near(report.weight1_total_lm, 2 * cellArea);
  assert.deepEqual(report.weight1_cells.map(c => [c.row, c.column]), [[3,1],[4,1]]);
  const old = weightedFlux(field, true);
  assert.equal(old.flux_lm, report.flux_lm);
  assert.equal(old.grid_delta_lm, report.grid_delta_lm);
  assert.deepEqual(Object.keys(old), ['flux_lm', 'grid_delta_lm', 'grid', 'source']);
});

test('a clipped edge or an invalid interior reading cannot yield a 2024 glare flux', () => {
  assert.throws(() => weightedFlux2024({lux: x => x < -7.89 ? null : 0}), RangeError);
  assert.throws(() => weightedFlux2024({lux: (x, y, z) => x > -4 && x < -3.5 && z > 1.2 && z < 1.3 ? NaN : 0}), RangeError);
});
