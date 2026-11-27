const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/reports/compare.js');
const {sheetRows} = globalThis.CNCAPComparison;

function report(items, overrides = {}) {
  return {items, has_adb: true, complete: true, total: 8.502, regulation_total: 8.51,
    known_subtotal: 8.502, regulation_known_subtotal: 8.51, ...overrides};
}

test('stable LB IDs are joined with raw metre differences and independently rounded scores', () => {
  const lb = {id: 'low_beam.straight', label: '直道引导距离', group: 'low_beam',
    value_m: 100, score: 0.335, regulation_score: 0.33, value_source: 'ies'};
  const rows = sheetRows({'2024': {report: report([lb])}, '2027': {
    report: report([{...lb, label: '直道', value_m: 100.25, score: 0.345, regulation_score: 0.35}],
      {projection: 'vertical', complete: false, total: null, regulation_total: null})}});
  const item = rows.find(row => row[0].includes('直道'));
  assert.deepEqual(item.slice(1, 10), [100, 100.25, .25, .335, .345, .01, .33, .35, .02]);
  assert.match(item[10], /径向.*垂直/u);
  const total = rows.find(r => r[0] === '整车总分');
  const assessed = rows.find(r => r[0] === '已评项小计');
  assert.deepEqual(total.slice(4, 7), [8.502, '待补数据', '—']);
  assert.deepEqual(assessed.slice(4, 7), [8.502, 8.502, '—']);
});

test('ADB and adjustment keys retain distinct edition rows even when IDs and labels match', () => {
  const adb = {id: 'adb.straight', group: 'adb', label: 'ADB 直道', value_m: 90, score: .2, regulation_score: .2};
  const adj = {id: 'glare', group: 'penalty', label: '眩光', score: 0, regulation_score: 0, value_source: 'default'};
  const rows = sheetRows({'2024': {report: report([adb, adj])}, '2027': {
    report: report([{...adb, value_m: 88}, {...adj, value_source: null, score: null, regulation_score: null}])}});
  const scenes = rows.filter(r => r[0].includes('ADB 直道'));
  assert.deepEqual(scenes.map(r => r.slice(1, 4)), [[90, '不适用', '—'], ['不适用', 88, '—']]);
  const glare = rows.filter(r => r[0].includes('眩光'));
  assert.deepEqual(glare.map(r => r.slice(4, 7)), [[0, '不适用', '—'], ['不适用', '未评定', '—']]);
  assert.match(glare[0][10], /默认 0 分/u);
});

test('failed edition and incomplete editions are distinct and a complete valid side remains visible', () => {
  const r = report([{id: 'high_beam.point1', group: 'high_beam', label: '照明范围点1',
    value_m: 204.9, score: .767, regulation_score: .77}]);
  const rows = sheetRows({'2024': {report: r}, '2027': {error: Error('缺少右灯')}});
  assert.match(rows[1][10], /缺少右灯/u);
  const hb = rows.find(row => row[0].includes('点1'));
  assert.deepEqual(hb.slice(1, 4), [204.9, '计算失败', '—']);
  const both = sheetRows({'2024': {report: r}, '2027': {report: report([], {total: 8.32, regulation_total: 8.32})}});
  assert.deepEqual(both.find(row => row[0] === '整车总分').slice(4, 10), [8.502, 8.32, -.182, 8.51, 8.32, -.19]);
});

test('2024 glare comparison keeps sources and deductions separate from distances', () => {
  for (const [score, value_source, sourceLabel] of [
    [-.5, 'ies', 'IES 工程估算'], [0, 'evidence', '审核录入'],
    [null, 'evidence', '人工待评'], [0, 'default', '模板默认 0 分']
  ]) {
    const item = {id: 'adjustments.basic_glare', label: '基础近光对向眩光', group: 'penalty',
      value_m: null, score, regulation_score: score, value_source};
    const outcomes = {'2024': {report: report([item])}};
    const row = sheetRows(outcomes).find(r => r[0].includes(item.label));
    assert.equal(row[1], '—');
    assert.equal(row[4], score ?? '未评定');
    assert.ok(row[10].includes(sourceLabel));
    const [shown] = globalThis.CNCAPComparison.viewSections(outcomes, 'penalty').values().next().value;
    assert.equal(shown.note, sourceLabel);
  }
});
