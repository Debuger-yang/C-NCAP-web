'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {resolve} = require('node:path');
const {runInThisContext} = require('node:vm');
const {buildSync} = require('esbuild');
const jac = require('../src/engine/oem-jac.json');
const bundle = buildSync({entryPoints: [resolve(__dirname, '../src/engine/oem-optics.js')],
  bundle: true, write: false, format: 'iife', globalName: 'oemOpticsTest'});
const {measureOem} = runInThisContext(bundle.outputFiles[0].text + '\noemOpticsTest');
const measure = (op, params, field, settings = {}) => measureOem(
  {operation: op, parameters: params}, {pair: {lux: field}, areaCache: new Map()}, settings);

test('JAC uses the five distinct reference lines and both height planes', () => {
  assert.equal(jac.items.length, 107);
  const fields = {outer_left_lane_line_x_m: -7, left_lane_line_x_m: -2, lane_center_x_m: 1,
    right_lane_line_x_m: 4, outer_right_lane_line_x_m: 9};
  const field = (x, y, z) => 20 + x + y + 10*z;
  const run = (id, geometry = fields) => measureOem(jac.items.find(r => r.id === id), {pair: {lux: field}}, geometry);
  assert.deepEqual([12, 13, 14, 15, 16].map(r => run('lb_r' + r)), [23,28,31,34,39]);
  assert.equal(run('lb_r08'), 43);
  assert.equal(run('hb_r110'), 129);
  assert.throws(() => run('lb_r15', {}), /right_lane_line_x_m/);
  assert.throws(() => run('lb_r07'), /权重/);
  assert.throws(() => run('hb_r60'), /8 lx/);
});

test('line peaks include the endpoints and remain pending for partial angular coverage', () => {
  const params = {x: 0, z: 0.3, y_min: 10, y_max: 20};
  assert.equal(measure('line_peak', params, (x,y) => 100 - Math.abs(y-15.125)), 100);
  assert.throws(() => measure('line_peak', params, (x,y) => y === 20 ? null : 10), /缺测/);
});

test('the farthest falling boundary and both sides of an asymmetric contour enter OEM dimensions', () => {
  const distance = {x: 0, z: 0, lux: 7};
  const field = (x,y) => Math.max(0, 10 - Math.min(Math.abs(y-10), Math.abs(y-20)));
  assert.ok(Math.abs(measure('distance', distance, field, {max_distance_m: 30}) - 23) < 1e-6);
  assert.throws(() => measure('distance', distance, () => null), /配光/);
  assert.throws(() => measure('distance', distance, () => 10), /远端/);
  const crossSection = (x,y) => Math.max(0, 8 + y/10 - Math.abs(x-1));
  const p = {z: 0, lux: 5, y: 10};
  assert.equal(measure('width', {...p, side: 'left'}, crossSection), 3);
  assert.equal(measure('width', {...p, side: 'right'}, crossSection), 5);
  assert.equal(measure('mean_width', {...p, side: 'total', ys:[10,20]}, crossSection), 9);
});

test('bounded two-dimensional extrema recover the width and depth of a known contour', () => {
  const field = (x,y) => Math.max(0, 6 - Math.abs(x) - Math.abs(y-10));
  const geometry = {roi_m: [-5,5,5,15]};
  assert.equal(measure('max_width', {z:0, lux:3}, field, geometry), 6);
  assert.equal(measure('max_distance', {z:0, lux:3}, field, geometry), 13);
  assert.throws(() => measure('max_distance', {z:0, lux:3}, field, {roi_m:[-1,1,5,15]}), /边界/);
});

test('single-lamp flux integrates a known candela distribution over solid angle', () => {
  const rule = {operation:'flux', parameters:{h:[-50,50],v:[-20,15]}};
  const iso = {horizontal: [-60,0,60], vertical: [-45,0,45], candela: () => 2000};
  const context = {grids:{left:iso}};
  const rad = Math.PI/180;
  const expected = 2000 * 100 * rad * (Math.sin(15 * rad) + Math.sin(20 * rad));
  assert.ok(Math.abs(measureOem(rule,context,{flux_lamp:'left'}) - expected) < 1e-9);
  assert.throws(() => measureOem(rule,context,{flux_lamp:'right'}), /所选侧/);
  assert.throws(() => measureOem(rule,{grids:{left:{...iso, horizontal:[-10,10]}}},{flux_lamp:'left'}), /覆盖/);
});
