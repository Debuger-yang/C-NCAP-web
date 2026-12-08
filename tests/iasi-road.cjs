'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/optics.js');
require('../src/engine/iasi-road.js');
const {simulate} = CIASIRoad;
const ies = fs.readFileSync(path.join(__dirname, 'fixtures', 'flat-type-a.ies'), 'utf8');
const grid = CNCAPOptics.parseIES(ies, 'flat.ies');
const lamp = {ies: 'flat.ies', x_m: 0, y_m: 0, z_m: 0.25};
const pair = {left: lamp, right: lamp};
const stub = candela => ({candela, metadata: () => ({path: 'synthetic'})});

test('fixed P4 receives each lamp on its own ray on straight, right and left roads', () => {
  const lamps = {left: {...lamp, x_m: -0.7, y_m: -0.12}, right: {...lamp, x_m: 0.66, z_m: 0.83}};
  const result = simulate({low_beam: lamps}, () => grid);
  assert.equal(result.inputs.low_beam.right.file.path, 'flat.ies');
  assert.equal(Object.keys(result.low_beam).length, 6);
  assert.equal(Object.keys(result.glare).length, 5);
  assert.deepEqual(result.high_beam, {});
  for (const [key, radius] of [['straight', 0], ['left_250', -250], ['right_150', 150]]) {
    const {samples} = result.glare[key];
    assert.equal(samples[0][0], 5);
    assert.ok(samples.some(([d]) => d === 10));
    assert.equal(samples.at(-1)[0], radius ? 120 : 220);
    const [distance, lux] = samples.find(([d]) => d === 75);
    const angle = radius && distance / radius;
    const c = Math.cos(angle), s = Math.sin(angle);
    // Independent world frame: P4 is fixed at (-3.2, 0, 1.1). Translate and
    // rotate the individual lamps forward along the track to obtain incidence.
    const carX = radius * (1 - c), carY = radius ? -radius * s : -distance;
    const expected = Object.values(lamps).reduce((sum, spec) => {
      const dx = -3.2 - (carX + spec.x_m * c - spec.y_m * s);
      const dy = -(carY + spec.x_m * s + spec.y_m * c);
      const r = Math.hypot(dx, dy, 1.1 - spec.z_m);
      return sum + 15000 * dy / r ** 3;
    }, 0);
    assert.ok(Math.abs(lux - expected) < 1e-9, key);
  }
});

test('5 lx selects the first loss of continuity at 38.8 m even with a later island', () => {
  const offset = 1.825;
  const synthetic = stub(h => {
    if (h <= 0) return 0;
    const d = offset / Math.tan(h * Math.PI / 180);
    const lux = d >= 60 && d <= 70 ? 12 : Math.max(0, 5 + (38.8 - d) * 0.1);
    return lux * Math.hypot(d, offset) ** 3 / (2 * d);
  });
  const {low_beam} = simulate({low_beam: pair}, () => synthetic);
  assert.ok(Math.abs(low_beam.straight_right.value_m - 38.8) < 1e-7);
  assert.equal(low_beam.straight_left.value_m, 0);
  assert.equal(low_beam.straight_left.receivers[0].near_m, 15);
});

test('curve uses shorter receiver, preserves IES coverage gaps, and caps bright roads', () => {
  const output = simulate({low_beam: pair}, () => grid);
  const curve = output.low_beam.right_150;
  assert.equal(curve.value_m, Math.min(...curve.receivers.map(r => r.value_m)));
  assert.equal(curve.receivers[0].offset_right_m, 1.825);
  assert.equal(curve.receivers[1].offset_right_m, -1.825);
  assert.notEqual(curve.receivers[0].value_m, curve.receivers[1].value_m);
  const bounded = simulate({low_beam: pair}, () => stub(h => Math.abs(h) < 9 ? 1e8 : null));
  assert.equal(bounded.low_beam.straight_right.value_m, null);
  assert.equal(bounded.low_beam.straight_right.receivers[0].missing_at_m, 10);
  assert.equal(bounded.glare.straight.samples[0][1], null);
  const bright = simulate({high_beam: pair}, () => stub(() => 1e8));
  assert.equal(bright.high_beam.straight_right.value_m, 220);
  assert.equal(bright.high_beam.left_250.value_m, 120);
});

test('combined HB uses its file once; pure HB includes both LB lamps or stays pending', () => {
  const highLamp = {...lamp, ies: 'high.ies'};
  const high = {left: highLamp, right: highLamp};
  const config = {low_beam: pair, high_beam: high};
  const highGrid = stub(() => 5000);
  const getIES = name => name === highLamp.ies ? highGrid : grid;
  const combined = simulate(config, getIES);
  const pure = simulate(config, getIES, {high_beam_composition: 'high_only'});
  // 15,000 cd LB + 5,000 cd HB on each side versus 5,000 cd only.
  const expectedPure = simulate({high_beam: high}, () => stub(() => 20000));
  assert.equal(pure.high_beam.left_150.value_m, expectedPure.high_beam.left_150.value_m);
  assert.ok(pure.high_beam.straight_right.value_m > combined.high_beam.straight_right.value_m * 1.9);
  assert.deepEqual(pure.low_beam, combined.low_beam);
  const missing = simulate({high_beam: pair}, () => grid, {high_beam_composition: 'high_only'});
  assert.equal(missing.high_beam.left_150.value_m, null);
  assert.match(missing.high_beam.left_150.reason, /近光/);
});
