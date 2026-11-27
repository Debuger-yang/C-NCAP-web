'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/evidence-bands.js');
require('../src/engine/version24.js');
require('../src/engine/version27.js');
require('../src/project.js');

const {CNCAP2027: engine, CNCAPProject: project} = globalThis;
const report = (evidence, has_adb = true) => engine.calculate({has_adb, evidence});
const item = (r, id) => {
  const found = r.items.find(row => row.id === id);
  assert.ok(found, id);
  return found;
};
const bands = key => {
  const choices = engine.fields.find(f => f.key === key)?.bands;
  assert.ok(Array.isArray(choices), key + ' needs interval choices');
  return choices.map(choice => choice.value);
};

test('tables 4 and 5 give the same score for selected intervals and measured values on their boundaries', () => {
  const area = 'position_lamp_area_cm2';
  assert.deepEqual(bands(area), ['area_le_60', 'area_gt_60']);
  for (const [key, id, cases] of [
    ['basic_glare_lm', 'basic_glare', [[0, 0.26], [0.260001, 0.63], [0.630001, 0.72],
      [0.720001, 0.77], [0.770001, 0.83], [0.830001, 2]]],
    ['adb_glare_lm', 'adb_glare', [[0, 0.30], [0.300001, 0.36], [0.360001, 2]]]
  ]) {
    const tokens = bands(key);
    assert.equal(tokens.length, cases.length);
    for (const hasAdb of (id === 'basic_glare' ? [false, true] : [true])) {
      for (const [i, token] of tokens.entries()) {
        for (const [numericArea, chosenArea] of [[60, 'area_le_60'], [60.001, 'area_gt_60'], [null, null]]) {
          const selected = report({[key]: token, [area]: chosenArea}, hasAdb);
          const row = item(selected, id);
          const detail = selected.measurement_details[id === 'basic_glare' ? id : 'adb_glare_50m'];
          assert.notEqual(row.value_source, 'measured');
          assert.equal(Number.isFinite(detail?.flux_lm), false);
          assert.equal(selected.input_config.evidence[key], token);
          for (const flux of cases[i]) {
            const expected = item(report({[key]: flux, [area]: numericArea}, hasAdb), id);
            assert.equal(row.score, expected.score, [id, hasAdb, token, chosenArea, flux].join(' '));
            assert.equal(row.regulation_score, expected.regulation_score);
          }
        }
      }
    }
  }
});

test('cutoff and ADB road-test choices score like their readings, while retaining the observed categories', () => {
  function check(key, id, cases, setup = {}) {
    assert.deepEqual(new Set(bands(key)), new Set(cases.map(([token]) => token)), key);
    for (const [token, reading, expected] of cases) {
      for (const value of [token, reading]) {
        const r = report({...setup, [key]: value});
        assert.equal(item(r, id).score, expected, key + ' ' + value);
        assert.equal(r.input_config.evidence[key], value);
      }
    }
  }
  for (const side of ['left', 'right']) {
    const vertical = 'cutoff_vertical_' + side + '_pct', horizontal = 'cutoff_horizontal_' + side + '_pct';
    const id = 'cutoff_initial_' + side;
    check(vertical, id, [['within_limit', -0.4, 0], ['over_limit', 0.400001, -0.25]], {[horizontal]: 'within_limit'});
    check(horizontal, id, [['within_limit', 1, 0], ['over_limit', -1.000001, -0.25]], {[vertical]: 'within_limit'});
    for (const key of [vertical, horizontal]) {
      assert.equal(item(report({[key]: 'over_limit'}), id).score, -0.25);
      assert.equal(item(report({[key]: 'within_limit'}), id).score, null);
    }
    check('cutoff_drift_' + side + '_mrad', 'cutoff_drift_' + side, [
      ['down_over', -3.000001, -0.1], ['within_limit', -3, 0], ['up_over', 2.000001, -0.1]
    ]);
    check('cutoff_sharpness_' + side, 'cutoff_sharpness_' + side, [
      ['within_limit', 0.48, 0], ['over_limit', 0.480001, -0.25]
    ]);
  }
  for (const [traffic, threshold] of [['following', 100], ['oncoming', 400]]) {
    const activation = 'activation_' + traffic + '_m', response = 'response_' + traffic + '_s';
    check(activation, 'activation_' + traffic, [
      ['meets_distance', threshold, 0.25], ['below_distance', threshold - 0.001, 0], ['no_activation', 'no_activation', 0]
    ]);
    check(response, 'response_' + traffic, [
      ['under_1_5s', 1.499999, 0], ['at_least_1_5s', 1.5, -0.1], ['no_response', 'no_response', -0.1]
    ], {[activation]: 'meets_distance'});
    const incomplete = report({[activation]: 'below_distance', [response]: 'no_response',
      single_mask_lanes: 'under_1_lane', multi_mask_passed: true, reflector_masked: false});
    assert.equal(item(incomplete, 'response_' + traffic).score, null);
    if (traffic === 'following') {
      for (const name of ['single_mask', 'multi_mask', 'reflector']) assert.equal(item(incomplete, name).score, null);
    }
  }
  check('single_mask_lanes', 'single_mask', [
    ['under_1_lane', 0.999999, 0.25], ['from_1_to_under_2_lanes', 1, 0.125],
    ['at_least_2_lanes', 2, 0], ['not_masked', 'not_masked', 0]
  ], {activation_following_m: 'meets_distance'});
});

test('saved web projects retain interval choices, precise historical readings and explicit no-response states', async () => {
  const evidence = {basic_glare_lm: bands('basic_glare_lm')[2], position_lamp_area_cm2: 'area_le_60',
    cutoff_vertical_left_pct: -0.4103, activation_oncoming_m: 'no_activation',
    activation_following_m: 'meets_distance', response_following_s: 'no_response', single_mask_lanes: 'not_masked'};
  const s = project.open({edition: '2027', has_adb: true, evidence}, '2024', new Map());
  assert.deepEqual(project.config(s).evidence, evidence);
  s.year = '2024';
  assert.deepEqual(project.config(s).evidence, {});
  const opened = project.open(JSON.parse(JSON.stringify(await project.portable(s))), '2024', new Map());
  opened.year = '2027';
  assert.deepEqual(project.config(opened).evidence, evidence);
  const r = engine.calculate(project.config(opened));
  assert.equal(item(r, 'basic_glare').score, -0.3);
  assert.equal(item(r, 'response_following').score, -0.1);
  assert.equal(item(r, 'single_mask').score, 0);
});

test('clearing an area can leave glare pending, and clearing an explicit flux restores the IES calculation', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'), 'utf8');
  const grid = CNCAPOptics.parseIES(text);
  const s = project.fresh();
  const evidence = s.evidence['2027'];
  for (const side of ['left', 'right']) s.lamps.low_beam[side].ies = 'flat.ies';
  const basic = () => item(engine.calculate(project.config(s), () => grid), 'basic_glare');
  evidence.position_lamp_area_cm2 = 'area_le_60';
  evidence.basic_glare_lm = bands('basic_glare_lm')[2];
  assert.equal(basic().score, -0.5);
  delete evidence.position_lamp_area_cm2;
  assert.equal(basic().score, null);
  delete evidence.basic_glare_lm;
  const automatic = basic();
  assert.equal(automatic.score, -1);
  assert.equal(automatic.value_source, 'ies');
  assert.ok(automatic.evidence.basic_glare_lm > 0.83);
});
