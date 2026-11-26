'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/version24.js');
require('../src/engine/version27.js');
require('../src/engine/runtime.js');

test('both editions share one read of a common IES and preserve file provenance', async () => {
  const buffer = fs.readFileSync(path.join(__dirname, 'fixtures/flat-type-a.ies'));
  let reads = 0;
  const file = {async arrayBuffer() { reads++; return Uint8Array.from(buffer).buffer; }};
  const spec = {ies: 'beam', x_m: -.625, y_m: 0, z_m: .928};
  const config = {has_adb: false, photometry: {high_beam: {left: spec, right: {...spec, x_m: .625, ies: 'alias'}}}};
  const jobs = ['2024', '2027'].map(year => ({year, config}));
  const sources = ['beam', 'alias'].map(reference => ({reference, path: 'fixture.ies', file}));
  const outcomes = await runCNCAPBatch(jobs, sources);
  assert.equal(reads, 1);
  for (const {year} of jobs) {
    const {report} = outcomes[year];
    assert.equal(report.edition, year);
    assert.equal(report.inputs.high_beam.right.file.path, 'fixture.ies');
    assert.ok(report.items.find(item => item.id === 'high_beam.point1').value_m > 0);
  }
});

test('an invalid input for one edition retains the other edition’s assessment', async () => {
  const jobs = [
    {year: '2024', config: {has_adb: false, evidence: {basic_glare: 25}}},
    {year: '2027', config: {has_adb: false, measurements: {low_beam: {straight: 100}}}}
  ];
  const results = await runCNCAPBatch(jobs, []);
  assert.ok(results['2024'].error);
  assert.equal(results['2027'].report.known_subtotal, .837);
  assert.equal(results['2027'].report.total, null);
});
