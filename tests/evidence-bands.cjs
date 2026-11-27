'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine/evidence-bands.js');
const {forKey, classify} = globalThis.CNCAP2027EvidenceBands;

test('Appendix S cutoff intervals preserve signed readings and exact inclusive limits', () => {
  for (const side of ['left', 'right']) {
    for (const [axis, limit] of [['horizontal', 1], ['vertical', 0.4]]) {
      const key = 'cutoff_' + axis + '_' + side + '_pct';
      for (const sign of [-1, 1]) {
        assert.equal(classify(key, sign * limit), 'within_limit');
        assert.equal(classify(key, sign * (limit + 0.001)), 'over_limit');
      }
    }
    const drift = 'cutoff_drift_' + side + '_mrad';
    assert.deepEqual([-3.01, -3, 2, 2.01].map(n => classify(drift, n)),
      ['down_over', 'within_limit', 'within_limit', 'up_over']);
    assert.deepEqual([-1, 0.48, 0.481].map(n => classify('cutoff_sharpness_' + side, n)),
      [undefined, 'within_limit', 'over_limit']);
  }
});

test('ADB intervals preserve the special observations, typed options and one- and two-lane boundaries', () => {
  for (const [traffic, d] of [['oncoming', 400], ['following', 100]]) {
    const activation = 'activation_' + traffic + '_m', response = 'response_' + traffic + '_s';
    assert.deepEqual([d - 0.001, d, 'no_activation'].map(n => classify(activation, n)),
      ['below_distance', 'meets_distance', 'no_activation']);
    assert.deepEqual([1.499, 1.5, 'no_response'].map(n => classify(response, n)),
      ['under_1_5s', 'at_least_1_5s', 'no_response']);
    for (const key of [activation, response, 'single_mask_lanes']) {
      for (const choice of forKey(key)) {
        assert.equal(classify(key, choice.value), choice.value);
        assert.ok(choice.label);
      }
      for (const invalid of [-1, NaN, Infinity, null, false, 'invalid']) assert.equal(classify(key, invalid), undefined);
    }
  }
  assert.deepEqual([0, 0.999, 1, 1.999, 2, 'not_masked'].map(n => classify('single_mask_lanes', n)),
    [undefined, 'under_1_lane', 'from_1_to_under_2_lanes', 'from_1_to_under_2_lanes', 'at_least_2_lanes', 'not_masked']);
});
