/* Compare two independently calculated C-NCAP reports. */
globalThis.CNCAPComparison = (() => {
  'use strict';
  const editions = ['2024', '2027'];
  const columns = [...editions, 'delta'];
  const metrics = [
    ['value_m', '测试值 (m)'],
    ['score', 'PPT 得分'],
    ['regulation_score', '规程得分']
  ];
  const groupNames = {
    summary: '整车汇总', low_beam: '基础近光', high_beam: '远光',
    adb: '自适应远光', bonus: '加分项', penalty: '扣分项'
  };
  const comparable = new Set([
    'low_beam.straight', 'low_beam.curve', 'low_beam.pedestrian',
    'low_beam.intersection_width', 'low_beam.curve_width',
    ...[1, 2, 3, 4, 5].map(i => 'high_beam.point' + i)
  ]);
  const sourceNames = {measured: '实测', ies: 'IES 工程估算', ies_estimate: '仅工程估算，规程待补实测', mixed: 'IES 与实测', default: '模板默认 0 分', evidence: '审核录入', band: '规程档位'};
  const itemSource = item => item.value_source === 'evidence' && item.score == null ? '人工待评' : sourceNames[item.value_source];
  const projections = {radial: '径向', vertical: '垂直', horizontal: '水平'};
  const dash = '—';

  function summary(report, field) {
    if (!report) return null;
    return {score: report[field], regulation_score: report['regulation_' + field]};
  }

  function joinedRows(outcomes) {
    const r24 = outcomes['2024']?.report;
    const r27 = outcomes['2027']?.report;
    const rows = [];
    const sameMode = r24 && r27 && r24.has_adb === r27.has_adb;
    for (const [id, label] of [['total', '整车总分'], ['known_subtotal', '已评项小计']]) {
      const isTotal = id === 'total';
      rows.push({
        id, label, group: 'summary', '2024': summary(r24, id), '2027': summary(r27, id),
        delta: isTotal && sameMode && r24.complete && r27.complete,
        note: isTotal ? (r24 && r27 && !sameMode ? '两版车型模式不同' : '两版评定完整时可对照总分')
          : '各版按自身已评项目汇总'
      });
    }

    for (const group of Object.keys(groupNames).filter(g => g !== 'summary')) {
      const byId = new Map();
      const individual = [];
      for (const year of editions) {
        for (const item of outcomes[year]?.report?.items ?? []) {
          if (item.group !== group) continue;
          if (comparable.has(item.id)) {
            let row = byId.get(item.id);
            if (!row) {
              row = {id: item.id, label: item.label, group, delta: true};
              byId.set(item.id, row);
            }
            row[year] = item;
          } else {
            // An ADB key such as "adb.straight" occurs in both editions but
            // the measurement procedure differs. Labels alone cannot establish equivalence.
            individual.push({id: item.id, label: item.label, group, edition: year, [year]: item});
          }
        }
      }
      rows.push(...byId.values(), ...individual);
    }
    return rows;
  }

  function sourceNote(row, outcomes) {
    if (row.note) return row.note;
    if (row.edition) {
      const item = row[row.edition];
      const source = itemSource(item);
      return [row.edition + ' 版单列', source, item.score == null ? '未评定' : null].filter(Boolean).join(' · ');
    }
    const left = row['2024']?.value_source;
    const right = row['2027']?.value_source;
    const model = outcomes['2027']?.report?.projection;
    const withProjection = row.group === 'low_beam' && right === 'ies' && model && model !== 'radial';
    if (left === right && !withProjection) return sourceNames[left] || '';
    const sources = [];
    if (sourceNames[left]) sources.push('2024 ' + sourceNames[left] + (withProjection && left === 'ies' ? '（径向）' : ''));
    if (sourceNames[right]) sources.push('2027 ' + sourceNames[right] + (withProjection ? '（' + (projections[model] || model) + '）' : ''));
    return sources.join(' · ');
  }

  function cellValue(row, year, metric, outcomes) {
    if (year === 'delta') {
      if (!row.delta) return dash;
      const a = row['2024']?.[metric], b = row['2027']?.[metric];
      if (!Number.isFinite(a) || !Number.isFinite(b)) return dash;
      // Score fields are already decimal-quantized by their respective engines.
      return metric === 'value_m' ? b - a : (Math.round(b * 1000) - Math.round(a * 1000)) / 1000;
    }
    if (row.edition && row.edition !== year) return '不适用';
    const outcome = outcomes[year];
    if (!outcome?.report) return outcome?.error ? '计算失败' : '待计算';
    const item = row[year];
    if (!item) return '不适用';
    if (Number.isFinite(item[metric])) return item[metric];
    if (metric === 'value_m' && ['summary', 'bonus', 'penalty'].includes(row.group)) return dash;
    return row.id === 'total' ? '待补数据' : '未评定';
  }

  function cellText(value, metric, difference) {
    if (!Number.isFinite(value)) return value;
    const text = metric === 'regulation_score' ? value.toFixed(3).replace(/0$/, '') : value.toFixed(3);
    if (Number(text) === 0) return text.replace(/^-/, '');
    return difference && value > 0 ? '+' + text : text;
  }

  function errorMessage(outcome) {
    return outcome?.error?.message ?? String(outcome?.error ?? '');
  }

  function sheetRows(outcomes) {
    const headers = ['评价项目', '2024 测试值 (m)', '2027 测试值 (m)', '测试值差 (m)',
      '2024 PPT 得分', '2027 PPT 得分', 'PPT 得分差',
      '2024 规程得分', '2027 规程得分', '规程得分差', '说明'];
    const rows = [headers];
    for (const year of editions) {
      if (outcomes[year]?.error) rows.push([year + ' 计算失败', ...Array(9).fill(null), errorMessage(outcomes[year])]);
    }
    for (const row of joinedRows(outcomes)) {
      const values = [];
      for (const [metric] of metrics) {
        for (const column of columns) values.push(cellValue(row, column, metric, outcomes));
      }
      const label = row.group === 'summary' ? row.label : groupNames[row.group] + ' · ' + row.label;
      rows.push([label, ...values, sourceNote(row, outcomes)]);
    }
    return rows;
  }

  function viewSections(outcomes, filter = 'all') {
    const sections = new Map();
    for (const row of joinedRows(outcomes)) {
      const pending = editions.some(year => row[year] && (row[year].score == null || row[year].status === 'estimated'));
      const matches = filter === 'all' || filter === row.group || (filter === 'pending' && pending && row.group !== 'summary');
      if (!matches) continue;
      const name = groupNames[row.group] + (row.edition ? ' · ' + row.edition : '');
      const note = row.edition ? itemSource(row[row.edition]) : sourceNote(row, outcomes);
      const cells = [];
      for (const column of columns) {
        for (const [metric] of metrics) {
          const value = cellValue(row, column, metric, outcomes);
          cells.push({column, metric, text: cellText(value, metric, column === 'delta'), unavailable: !Number.isFinite(value)});
        }
      }
      if (!sections.has(name)) sections.set(name, []);
      sections.get(name).push({id: row.id, group: row.group, edition: row.edition, label: row.label, note, cells});
    }
    return sections;
  }

  return {viewSections, metrics, columns, errorMessage, sheetRows};
})();
