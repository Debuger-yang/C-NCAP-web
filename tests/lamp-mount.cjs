'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine/scoring-common.js');
require('../src/engine/version24.js');
require('../src/engine/version27.js');
require('../src/project.js');

test('vehicle coordinates use X forward, Y left and Z up, including the centreline', () => {
  const {vehicleMount, roadMount} = CNCAPProject;
  const cases = [
    [{x_m: -0.68, y_m: -0.32, z_m: 0.87}, {front_m: -0.32, side_m: 0.68, height_m: 0.87}],
    [{x_m: 0.76, y_m: 0.15, z_m: 0.88}, {front_m: 0.15, side_m: -0.76, height_m: 0.88}],
    [{x_m: 0, y_m: 0, z_m: 0.71}, {front_m: 0, side_m: 0, height_m: 0.71}],
  ];
  for (const [road, vehicle] of cases) {
    assert.deepEqual(vehicleMount(road), vehicle);
    assert.deepEqual(roadMount(vehicle), road);
  }
});

test('editing a legacy ADB lamp in vehicle coordinates preserves side, IES and aim on save', async () => {
  const left = {ies: 'adb/L.ies', x_m: -0.7, y_m: -0.2, z_m: 0.8, yaw_deg: 3.5, pitch_deg: -1};
  const right = {ies: 'adb/R.ies', x_m: 0.8, y_m: 0.1, z_m: 0.81, yaw_deg: -2, pitch_deg: 0.5};
  const legacy = {
    format: 'cncap-web-project', schema: 1, files: [],
    settings: {year: '2027', project: 'ADB', hasAdb: true, lamps: {oncoming_50: {left, right}}},
  };
  const project = CNCAPProject.open(legacy);
  const lamp = project.lamps.oncoming_50.left;
  const mount = CNCAPProject.vehicleMount(lamp);
  assert.deepEqual(mount, {front_m: -0.2, side_m: 0.7, height_m: 0.8});
  Object.assign(lamp, CNCAPProject.roadMount({...mount, side_m: 0.64, front_m: -0.12}));
  const expected = {left: {...left, x_m: -0.64, y_m: -0.12}, right};
  const saved = await CNCAPProject.portable(project);
  assert.deepEqual(saved.settings.lamps.oncoming_50, expected);
  const reopened = CNCAPProject.open(saved);
  assert.deepEqual(CNCAPProject.config(reopened).photometry.adb_scenarios.oncoming_50, expected);
});
