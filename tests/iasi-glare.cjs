'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {fromSamples} = require('../src/engine/iasi-glare.js');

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
