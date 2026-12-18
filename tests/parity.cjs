// Run with "node --test web/tests/parity.cjs". Set B30X_DIR to also test the original four IES files.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/version24.js');
require('../src/engine/version27.js');
require('../src/project.js');

const {CNCAP2024: old, CNCAP2027: current, CNCAPProject: project, CNCAPOptics: optics} = globalThis;
const row = (report, id) => {
  const match = report.items.find(r => r.id === id);
  assert.ok(match, 'missing report item ' + id);
  return match;
};

// Reference values from the repaired desktop program with left/right X = -/+0.625 m, Z = 0.928 m.
const b30x = {
  low_beam: {straight: 115.06666666666658, curve: 117.22222222222214, pedestrian: 66.88888888888886,
    intersection_width: 19.74999999999999, curve_width: 34.96666666666668},
  high_beam: {point1: 240.16118471643435, point2: 73.4796781846523, point3: 53.90742353719123,
    point4: 79.5163018238512, point5: 168.91181551448156}
};
const opticalScores = [1.5, 0.918, 1.5, 1.357, 1.2, 1, 0.393, 0.176, 0.4, 0.226];
test('two distinct JSON lamp paths cannot silently resolve to the sole matching basename', () => {
  const refs = ['left/lamp.ies', 'right/lamp.ies'];
  const files = new Map([['vehicle/left/lamp.ies', {}]]);
  assert.equal(project.resolve(files, refs[0], refs), 'vehicle/left/lamp.ies');
  assert.throws(() => project.resolve(files, refs[1], refs), /同名/);
  assert.equal(project.resolve(files, 'lamp.ies', ['lamp.ies', 'lamp.ies']), 'vehicle/left/lamp.ies');
});
const regulationScores = [1.5, 0.92, 1.5, 1.36, 1.2, 1, 0.39, 0.18, 0.4, 0.23];
function assertB30X(report, adjustment = 0) {
  const optical = report.items.filter(r => ['low_beam', 'high_beam'].includes(r.group));
  for (const r of optical) {
    const [group, metric] = r.id.split('.');
    assert.ok(Math.abs(r.value_m - b30x[group][metric]) < 1e-7, r.id + ' = ' + r.value_m);
  }
  assert.deepEqual(optical.map(r => r.score), opticalScores);
  assert.deepEqual(optical.map(r => r.regulation_score), regulationScores);
  assert.equal(report.known_subtotal, 8.670 + adjustment);
  assert.equal(report.regulation_known_subtotal, 8.68 + adjustment);
}

test('edition switch preserves B30X measurements and keeps each set of adjustments separate', () => {
  const s = project.fresh();
  Object.assign(s.measurements, b30x);
  const run = year => {
    s.year = year;
    return project.engine(year).calculate(project.config(s));
  };
  const reference = run('2024');
  assertB30X(reference);
  assert.equal(reference.total, 8.670);
  assert.equal(row(reference, 'adjustments.cutoff_initial').value_source, 'default');
  assert.equal(row(reference, 'adjustments.cutoff_initial').score, 0);
  const report = run('2027');
  assertB30X(report);
  assert.equal(report.total, null);
  assert.equal(report.missing.length, 14);
  assert.equal(row(report, 'cutoff_initial_left').score, null);
  s.evidence['2024'].cutoff_initial = -0.5;
  assert.equal(run('2024').total, 8.170);
  assert.equal(run('2027').known_subtotal, 8.670);
});

test('2027 Appendix S 100 m, independent rounding, and missing optical data', () => {
  const calculate = has_adb => current.calculate({has_adb, measurements: {low_beam: {straight: 100}}});
  const basic = row(calculate(false), 'low_beam.straight');
  assert.equal(basic.score, 0.837);
  assert.equal(basic.regulation_score, 0.84);
  assert.equal(calculate(false).regulation_total, null);
  const adb = row(calculate(true), 'low_beam.straight');
  assert.equal(adb.score, 0.335);
  assert.equal(adb.regulation_score, 0.33);
  for (const engine of [old, current]) {
    const empty = engine.calculate({has_adb: false});
    assert.equal(row(empty, 'low_beam.straight').value_m, null);
    assert.equal(empty.total, null);
    assert.equal(empty.known_subtotal, 0);
  }
});

test('ADB scenario coverage and edition-specific metrics', () => {
  const s = project.fresh();
  s.hasAdb = true;
  for (const [i, scene] of project.scenes.entries()) {
    s.measurements[scene] = {straight: i === 5 ? 350 : 50, straight_1_5m: 100, intersection_width: 20};
  }
  for (const year of ['2024', '2027']) {
    s.year = year;
    const engine = project.engine(year);
    const config = project.config(s);
    const report = engine.calculate(config);
    assert.equal(report.items.filter(r => r.group === 'adb').length, year === '2024' ? 5 : 6);
    assert.equal(row(report, 'adb.straight').value_m, 100);
    assert.equal(row(report, 'adb.straight').score, 0.502);
    const otherMetric = year === '2024' ? 'adb.intersection_width' : 'adb.straight_1_5m';
    assert.equal(row(report, otherMetric).value_m, year === '2024' ? 20 : 100);
    delete config.measurements.adb_scenarios.following_200;
    const incomplete = row(engine.calculate(config), 'adb.straight');
    assert.equal(incomplete.score, null);
    assert.deepEqual(incomplete.missing_scenarios, ['following_200']);
  }
});

test('2027 adjustment boundaries and ADB road-test prerequisites', () => {
  const cfg = {has_adb: true, evidence: {basic_glare_lm: 0.26, position_lamp_area_cm2: 60,
    activation_following_m: 100, single_mask_lanes: 1, reflector_masked: false}};
  const result = current.calculate(cfg);
  assert.equal(row(result, 'basic_glare').score, -0.6);
  assert.equal(row(result, 'single_mask').regulation_score, 0.125);
  assert.equal(row(result, 'reflector').score, 0.2);
  cfg.evidence.activation_following_m = 'no_activation';
  assert.equal(row(current.calculate(cfg), 'single_mask').score, null);
});

function pair(beam) {
  return Object.fromEntries([['left', 'L', -0.625], ['right', 'R', 0.625]].map(([side, suffix, x]) =>
    [side, {ies: 'B30X ' + beam + '-' + suffix + '.ies', x_m: x, y_m: 0, z_m: 0.928}]));
}

test('IES parsing through both calculate() entry points, symmetric constant 15,000 cd beams', () => {
  const text = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'), 'utf8');
  const grid = optics.parseIES(text, 'flat.ies');
  for (const engine of [old, current]) {
    const symmetric = pair('HB');
    const asymmetric = {...symmetric, right: {...symmetric.right, y_m: -2, z_m: 1.05}};
    for (const high_beam of [symmetric, asymmetric]) {
      const result = engine.calculate({has_adb: false, photometry: {high_beam}}, () => grid);
      for (let point = 1; point <= 5; point++) {
        const metric = row(result, 'high_beam.point' + point);
        assert.ok(Math.abs(metric.value_m - 100) < 1e-9, `point ${point}: ${metric.value_m}`);
        assert.equal(metric.value_source, 'ies');
      }
    }
  }
});

test('high-beam intensity is independent of lamp order and keeps out-of-grid zero handling', () => {
  const left = {...pair('HB').left, grid: {candela: () => 10000}};
  const right = {...pair('HB').right, y_m: -2, grid: {candela: () => 20000}};
  const target = [20, 100, 0.75];
  assert.equal(optics.makePair(left, right).highBeamIntensity(...target), 30000);
  assert.equal(optics.makePair(right, left).highBeamIntensity(...target), 30000);
  const missing = {...left, grid: {candela: () => null}};
  assert.equal(optics.makePair(missing, right).highBeamIntensity(...target), 20000);
});

test('B30X raw IES: legacy low-beam parity and per-lamp high-beam intensity', {skip: !process.env.B30X_DIR}, () => {
  const grids = new Map();
  function loadGrid(name) {
    if (!grids.has(name)) {
      const file = path.join(process.env.B30X_DIR, name);
      grids.set(name, optics.parseIES(fs.readFileSync(file, 'latin1'), name));
    }
    return grids.get(name);
  }
  const cfg = {has_adb: false, photometry: {projection: 'radial', low_beam: pair('LB'), high_beam: pair('HB')}};
  // The 260114 high-beam distances include the old common-distance conversion.
  // Recompute those five expectations independently from the raw IES directions.
  const screen = [[0, 100, .75], [-20, 100, .75], [0, 100, 9.75], [20, 100, .75], [0, 100, -1.25]];
  const lamps = Object.values(cfg.photometry.high_beam);
  const deg = 180 / Math.PI;
  const high_beam = Object.fromEntries(screen.map(([x, y, z], i) => {
    const intensity = lamps.reduce((sum, lamp) => {
      const dx = x - lamp.x_m, dy = y - lamp.y_m, dz = z - lamp.z_m;
      return sum + (loadGrid(lamp.ies).candela(Math.atan2(dx, dy) * deg,
        Math.atan2(dz, Math.hypot(dx, dy)) * deg) ?? 0);
    }, 0);
    return ['point' + (i + 1), Math.sqrt(intensity / 3)];
  }));
  function assertRawOptics(engine, report) {
    const measurements = {low_beam: b30x.low_beam, high_beam};
    const measured = engine.calculate({has_adb: false, measurements});
    for (const group of ['low_beam', 'high_beam']) {
      for (const [key, expected] of Object.entries(measurements[group])) {
        const id = group + '.' + key;
        const metric = row(report, id), reference = row(measured, id);
        assert.ok(Math.abs(metric.value_m - expected) < 1e-7, id + ' = ' + metric.value_m);
        assert.equal(metric.score, reference.score);
        assert.equal(metric.regulation_score, reference.regulation_score);
      }
    }
  }
  const result24 = old.calculate(cfg, loadGrid);
  assertRawOptics(old, result24);
  assert.equal(row(result24, 'adjustments.basic_glare').score, -1);
  assert.equal(row(result24, 'adjustments.basic_glare').value_source, 'ies');
  assert.ok(Math.abs(result24.measurement_details.basic_glare.flux_lm - 0.0853753) < 1e-5);
  const result27 = current.calculate(cfg, loadGrid);
  assertRawOptics(current, result27);
  const glare = row(result27, 'basic_glare');
  assert.ok(Math.abs(glare.evidence.basic_glare_lm - 0.0853753) < 1e-5);
  assert.equal(glare.evidence.position_lamp_area_cm2, null);
  assert.equal(glare.value_source, 'ies');
  assert.equal(glare.score, -1);
  assert.equal(result27.missing.length, 13);
  assert.equal(result27.total, null);
});

test('2024 keeps basic versus ADB glare deductions across mode switches and project saves', async () => {
  let s = project.fresh();
  s.year = '2024';
  s.evidence['2024'].basic_glare = -0.5;
  const glare = () => row(old.calculate(project.config(s)), 'adjustments.basic_glare').score;
  project.setMode(s, true);
  assert.equal(glare(), 0);
  s.evidence['2024'].basic_glare = -0.3;
  project.setMode(s, false);
  assert.equal(glare(), -0.5);
  s = project.open(await project.portable(s), '2027', new Map());
  project.setMode(s, true);
  assert.equal(glare(), -0.3);
  s.evidence['2024'].basic_glare = null;
  project.setMode(s, false);
  assert.equal(glare(), -0.5);
  project.setMode(s, true);
  assert.equal(glare(), null);
});

test('desktop JSON edition inference preserves evidence, rejects mixed editions and unknown fields', () => {
  const evidence = {cutoff_vertical_left_pct: 0.5, cutoff_horizontal_left_pct: 0};
  const s = project.open({has_adb: false, evidence}, '2024', new Map());
  assert.equal(s.year, '2027');
  assert.equal(row(current.calculate(project.config(s)), 'cutoff_initial_left').score, -0.25);
  const scenes = {oncoming_50: {straight_1_5m: 100}};
  assert.equal(project.open({has_adb: true, measurements: {adb_scenarios: scenes}}, '2024').year, '2027');
  assert.equal(project.open({has_adb: false, adjustments: {basic_glare: -0.5}}, '2027').year, '2024');
  assert.throws(() => project.open({has_adb: false, adjustments: {}, evidence}, '2024'), /专属字段/);
  assert.throws(() => project.open({has_adb: false, measurements: {low_beam: {straigt: 1}}}, '2027'), /未知字段/);
  assert.throws(() => project.open({has_adb: false, evidence: {typo: true}}, '2024'), /未知字段/);
  assert.throws(() => project.open({has_adb: false, measurements: {adb_scenarios: scenes}}, '2027'), /未知字段/);
});

test('separate same-name files preserve both assignments and bytes on save and import', async () => {
  const {File} = require('node:buffer');
  const previous = globalThis.FileReader;
  // Node has Blob/File but no DOM FileReader. Exercise its data-URL interface with the real file bytes.
  globalThis.FileReader = class {
    async readAsDataURL(file) {
      const bytes = await file.arrayBuffer();
      this.result = 'data:application/octet-stream;base64,' + Buffer.from(bytes).toString('base64');
      this.onload();
    }
  };
  const originalFile = globalThis.File;
  globalThis.File = File;
  try {
    const s = project.fresh();
    const [leftPath] = project.addFiles(s, [new File(['left'], 'lamp.ies')], {beam: 'low_beam', side: 'left'});
    const [rightPath] = project.addFiles(s, [new File(['right'], 'lamp.ies')], {beam: 'low_beam', side: 'right'});
    assert.notEqual(leftPath, rightPath);
    assert.throws(() => project.resolve(s.assets, 'lamp.ies'), /多个文件/);
    const saving = project.portable(s);
    s.project = 'changed while reading files';
    const saved = await saving;
    const opened = project.open(saved, '2024', new Map());
    assert.equal(opened.project, '');
    for (const [side, ref] of [['left', leftPath], ['right', rightPath]]) {
      assert.equal(opened.lamps.low_beam[side].ies, ref);
      assert.equal(await opened.assets.get(project.resolve(opened.assets, ref)).text(), side);
    }
    const unknown = structuredClone(saved);
    unknown.settings.measurements.low_beam.typo = 10;
    assert.throws(() => project.open(unknown, '2024', new Map()), /未知字段/);
  } finally {
    globalThis.FileReader = previous;
    globalThis.File = originalFile;
  }
});
