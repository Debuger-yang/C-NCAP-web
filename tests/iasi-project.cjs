'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
for (const file of ['scoring-common', 'optics', 'version24', 'version27', 'iasi-glare', 'iasi26', 'runtime'])
  require('../src/engine/' + file + '.js');
require('../src/project.js');
require('../src/calculation-session.js');
require('../src/reports/export.js');

test('C-IASI retains its road measurements across editions and saved projects', async () => {
  const project = CNCAPProject.fresh();
  project.iasi.measurements.low_beam.straight_right = 60;
  project.measurements.low_beam.straight = 105;
  project.lamps.low_beam.left.ies = 'unrelated.ies';
  const saved = await CNCAPProject.portable(project);
  const restored = CNCAPProject.open(saved);
  restored.year = 'iasi2026';
  assert.deepEqual(CNCAPProject.lampReferences(restored), []);
  assert.equal(restored.measurements.low_beam.straight, 105);
  const config = CNCAPProject.config(restored);
  const reopened = CNCAPProject.open(config, '2027', new Map());
  assert.equal(reopened.year, 'iasi2026');
  assert.deepEqual(reopened.iasi, restored.iasi);
  const outcome = await createCNCAPCalculationSession().run(restored);
  const {report} = outcome.iasi2026;
  assert.equal(report.total, null);
  assert.equal(report.known_subtotal, 1.5);
  assert.equal(report.input_config.measurements.low_beam.straight_right, 60);
  const workbook = new TextDecoder().decode(CNCAPExport.xlsx(report));
  assert.match(workbook, /近光能见度/);
  assert.match(workbook, /整车前照灯总分/);
  assert.doesNotMatch(workbook, /PPT 三位得分/);
});

test('a legacy C-NCAP portable project opens with an empty C-IASI sheet', async () => {
  const portable = await CNCAPProject.portable(CNCAPProject.fresh());
  delete portable.settings.iasi;
  const restored = CNCAPProject.open(portable);
  assert.deepEqual(restored.iasi.measurements, {low_beam: {}, high_beam: {}, glare: {}});
});

test('C-IASI packs only complete beam pairs and restores geometry and composition', async () => {
  const s = CNCAPProject.fresh();
  s.year = 'iasi2026';
  s.hasAdb = true;
  s.iasi.high_beam_composition = 'high_only';
  s.iasi.measurements.low_beam.straight_left = 28;
  s.lamps.oncoming_50.left.ies = 'adb-left.ies';
  s.lamps.low_beam.left.ies = 'lb-left.ies';
  for (const side of CNCAPProject.sides) {
    Object.assign(s.lamps.high_beam[side], {ies: 'hb-' + side + '.ies', z_m: .928, y_m: -.12, pitch_deg: -.5});
  }
  const config = CNCAPProject.config(s);
  assert.deepEqual(CNCAPProject.lampReferences(s), ['hb-left.ies', 'hb-right.ies']);
  assert.equal(config.photometry.high_beam_composition, 'high_only');
  assert.equal(config.photometry.high_beam.left.y_m, -.12);
  assert.equal(config.photometry.low_beam, undefined);
  assert.equal(config.measurements.low_beam.straight_left, 28);
  const imported = CNCAPProject.open(config, '2024', new Map());
  assert.deepEqual(CNCAPProject.config(imported), config);
  assert.throws(() => CNCAPProject.open({...config, photometry: {high_beam_composition: 'invalid'}}), /组合/);
  const high = config.photometry.high_beam;
  assert.throws(() => CNCAPProject.open({...config, photometry: {high_beam: {left: high.left}}}), /right/);
  s.year = '2027';
  const restored = CNCAPProject.open(await CNCAPProject.portable(s));
  restored.year = 'iasi2026';
  assert.deepEqual(CNCAPProject.config(restored), config);
  assert.equal(restored.lamps.low_beam.left.ies, 'lb-left.ies');
});

test('turning off ADB omits inactive trials from scoring and preserves them in saved projects', async () => {
  const s = CNCAPProject.fresh();
  s.year = 'iasi2026';
  s.iasi.evidence = {has_adb: false, two_following: {evaluation_distance_m: 100, response_s: 1}};
  assert.equal(CNCAPProject.config(s).evidence.two_following, undefined);
  const reopened = CNCAPProject.open(await CNCAPProject.portable(s));
  reopened.iasi.evidence.has_adb = true;
  const report = CIASI2026.calculate(CNCAPProject.config(reopened));
  assert.equal(report.items.find(row => row.id === 'advanced.two_following').score, 0.3);
});
