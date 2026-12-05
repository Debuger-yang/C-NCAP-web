/* C-NCAP 2027 附录 S. Distances are in metres, percentages in percentage points. */
(() => {
  'use strict';
  const rule = (label, mean, sd, upper, weight, adbWeight, clause) =>
    ({label, mean, sd, upper, weight, adbWeight, clause});
  const lowRules = {
    straight: rule('直道引导距离', 99.94, 11.43, 114.59, 1.5, 0.6, 'S.5.2.1.1'),
    curve: rule('弯道引导距离', 106.40, 22.01, 134.61, 1.2, 0.48, 'S.5.2.1.2'),
    pedestrian: rule('左侧行人可见度', 50.13, 10.23, 63.24, 1.5, 0.6, 'S.5.2.1.3'),
    intersection_width: rule('路口行人探测宽度', 17.74, 2.25, 20.62, 1.5, 0.6, 'S.5.2.1.4'),
    curve_width: rule('弯道照明宽度', 25.03, 4.65, 30.99, 1.2, 0.48, 'S.5.2.1.5')
  };
  const highRules = Object.fromEntries([
    [192.87, 24.22, 223.91, 1.0], [51.05, 18.76, 75.09, 0.4],
    [38.13, 19.54, 63.17, 0.2], [51.05, 18.76, 75.09, 0.4],
    [176.68, 32.91, 218.86, 0.5]
  ].map(([mean, sd, upper, weight], i) => [
    'point' + (i + 1), rule('照明范围点' + (i + 1), mean, sd, upper, weight, weight, 'S.5.2.2.1')
  ]));
  const adbRule = (label, mean, sd, upper, weight) =>
    rule(label, mean, sd, upper, weight, weight, 'S.5.2.3.1');
  const adbRules = {
    straight: adbRule('直道引导距离（路面）', 99.94, 11.43, 114.59, 0.9),
    curve: adbRule('弯道引导距离（路面）', 106.40, 22.01, 134.61, 0.72),
    pedestrian: adbRule('左侧行人可见度（0.25 m）', 50.13, 10.23, 63.24, 0.9),
    straight_1_5m: adbRule('直道引导距离（1.5 m）', 86.02, 16.78, 107.52, 0.9),
    curve_1_5m: adbRule('弯道引导距离（1.5 m）', 149.47, 22.31, 178.06, 0.72),
    pedestrian_1_5m: adbRule('左侧行人可见度（1.5 m）', 87.81, 15.19, 107.28, 0.9)
  };
  const scenarios = ['oncoming', 'following'].flatMap(traffic =>
    [50, 100, 200].map(distance => traffic + '_' + distance));
  const features = [
    ['highway_mode_approved', '高速自适应近光审核', 0.1, 'S.5.2.4.1'],
    ['cornering_mode_approved', '弯道照明审核', 0.1, 'S.5.2.4.1'],
    ['auto_beam_approved', '远近光自动切换审核', 0.2, 'S.5.2.4.2'],
    ['leveling_approved', '自动前照灯调平审核', 0.1, 'S.5.2.4.3'],
    ['reverse_projection_approved', '倒车投影审核', 0.1, 'S.5.2.4.12'],
    ['turn_projection_approved', '转向投影审核', 0.1, 'S.5.2.4.12'],
    ['trajectory_test_passed', '驾驶轨迹预测道路验证', 0.2, 'S.5.2.4.12']
  ];
  const evidenceBands = globalThis.CNCAP2027EvidenceBands ?? require('./evidence-bands.js');
  // Table 4/5 flux boundaries include the upper endpoint. The selectable intervals use
  // the union of both area columns so the same evidence remains valid after an area change.
  const basicGlareLimits = [[0.26, 0.63, 0.77], [0.26, 0.72, 0.83]];
  const oncomingGlareLimits = [[0.30], [0.36]];
  function fluxBands(columns) {
    const boundaries = [...new Set(columns.flat())].sort((a, b) => a - b);
    return [...boundaries, Infinity].map((upper, i) => {
      const lower = boundaries[i - 1];
      const bounds = [lower, upper].filter(Number.isFinite).map(n => n.toFixed(2).replace('.', '_'));
      const label = i === 0 ? '≤' + upper.toFixed(2) : upper === Infinity ? '>' + lower.toFixed(2)
        : '>' + lower.toFixed(2) + ' 且 ≤' + upper.toFixed(2);
      const prefix = i === 0 ? 'le_' : 'gt_';
      return {value: prefix + bounds.join('_le_'), label: label + ' lm', upper};
    });
  }
  const glareBands = {
    basic_glare_lm: fluxBands(basicGlareLimits),
    adb_glare_lm: fluxBands(oncomingGlareLimits),
    position_lamp_area_cm2: [{value: 'area_le_60', label: '≤60 cm²'}, {value: 'area_gt_60', label: '>60 cm²'}]
  };
  const numeric = (key, label, unit, extra = {}) => ({
    key, label, unit, type: 'number', bands: glareBands[key] ?? evidenceBands.forKey(key), ...extra
  });
  const sides = [['left', '左'], ['right', '右']];
  const trafficTypes = [['oncoming', '对向', 400], ['following', '跟车', 100]];
  const fields = [
    ...features.map(([key, label]) => ({key, label, type: 'boolean'})),
    numeric('basic_glare_lm', '基础近光眩光区域加权光通量', 'lm'),
    numeric('position_lamp_area_cm2', '前位置灯透光面面积', 'cm²', {positive: true}),
    ...sides.flatMap(([side, label]) => [
      numeric('cutoff_vertical_' + side + '_pct', label + '灯初始截止线垂直偏差', '%', {signed: true}),
      numeric('cutoff_horizontal_' + side + '_pct', label + '灯初始截止线水平偏差', '%', {signed: true}),
      numeric('cutoff_drift_' + side + '_mrad', label + '灯截止线垂直位置变化（上移为正）', 'mrad', {signed: true}),
      numeric('cutoff_sharpness_' + side, label + '灯最大锐度因子 G', '')
    ]),
    numeric('adb_glare_lm', 'ADB 50 m 对向眩光区域加权光通量', 'lm', {adbOnly: true}),
    ...trafficTypes.flatMap(([traffic, label, distance]) => [
      numeric('activation_' + traffic + '_m', label + '道路验证有效激发距离', 'm',
        {adbOnly: true, special: 'no_activation'}),
      numeric('response_' + traffic + '_s', label + ' ' + distance + ' m 响应试验时间', 's',
        {adbOnly: true, special: 'no_response'})
    ]),
    numeric('single_mask_lanes', '跟车单目标有效遮蔽宽度', '车道',
      {adbOnly: true, positive: true, special: 'not_masked'}),
    {key: 'multi_mask_passed', label: '跟车多目标有效遮蔽', type: 'boolean', adbOnly: true},
    {key: 'reflector_masked', label: '断电静止车辆反射器试验检测到遮蔽', type: 'boolean', adbOnly: true}
  ];

  function mapping(data, label, allowed) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(label + ' 必须是 JSON 对象');
    }
    const unknown = Object.keys(data).filter(key => !allowed.includes(key));
    if (unknown.length) throw new Error(label + ' 含未知字段 ' + unknown.join('、'));
    return data;
  }
  function finite(value, key, signed = false) {
    if (!Number.isFinite(value) || (!signed && value < 0)) {
      throw new Error(key + ' 需要' + (signed ? '' : '非负') + '有限数值');
    }
    return value;
  }
  function measurements(data = {}, rules, label) {
    mapping(data, label, Object.keys(rules));
    const values = {};
    for (const [key, value] of Object.entries(data)) {
      if (value != null) values[key] = finite(value, label + '.' + key);
    }
    return values;
  }
  function readEvidence(data, hasAdb) {
    const applicable = fields.filter(f => hasAdb || !f.adbOnly);
    mapping(data, 'evidence', applicable.map(f => f.key));
    const checked = {};
    for (const f of applicable) {
      const value = data[f.key];
      if (value == null) continue;
      if (f.type === 'boolean') {
        if (typeof value !== 'boolean') throw new Error(f.label + ' 需要 true 或 false');
      } else if (typeof value === 'string') {
        if (!f.bands?.some(band => band.value === value) && value !== f.special)
          throw new Error(f.label + ' 含未知档位，请选择该项目的规程档位或输入实测值');
      } else {
        finite(value, f.label, f.signed);
        if (f.positive && value === 0) throw new Error(f.label + ' 必须大于零');
      }
      checked[f.key] = value;
    }
    return checked;
  }

  const {normalCDF, roundHalfUp} = globalThis.CNCAPScoring;
  function opticalRow(group, key, rule, value, hasAdb) {
    const weight = hasAdb ? rule.adbWeight : rule.weight;
    const row = {id: group + '.' + key, group, label: rule.label, value_m: value ?? null,
      mean_m: rule.mean, sd_m: rule.sd, upper_m: rule.upper, score: null, regulation_score: null,
      max_score: weight, clause: rule.clause, status: 'not_evaluated'};
    if (value != null) {
      const raw = value >= rule.upper ? weight : Math.min(weight,
        weight * normalCDF((value - rule.mean) / rule.sd) / 0.9);
      row.score = roundHalfUp(raw, 3);
      row.regulation_score = roundHalfUp(raw, 2);
      row.status = 'scored';
    }
    return row;
  }

  function glareAdjustment(evidence, details, adb, oncoming = false) {
    const id = oncoming ? 'adb_glare' : 'basic_glare';
    const key = oncoming ? 'adb_glare_50m' : 'basic_glare';
    const field = id + '_lm';
    const flux = evidence[field] ?? null;
    const area = evidence.position_lamp_area_cm2 ?? null;
    const selectedFlux = glareBands[field].find(b => b.value === flux);
    if (selectedFlux) details[key] = {source: '手选规程档位', flux_band: selectedFlux.label};
    else if (!details[key] && flux !== null) details[key] = {source: '输入的眩光测量值', flux_lm: flux};
    const detail = details[key];
    const full = oncoming ? -0.4 : adb ? -0.6 : -1;
    const row = {id, group: 'penalty', label: oncoming ? 'ADB 50 m 对向眩光' : '基础近光对向眩光',
      min_score: full, max_score: 0, clause: 'S.5.2.4.4 表' + (adb ? '5' : '4'),
      score: null, regulation_score: null, status: 'not_evaluated',
      evidence: {[field]: flux, position_lamp_area_cm2: area}};
    if (flux === null) {
      row.reason = detail?.reason || '请导入对应工况的左右灯 IES，选择加权光通量档位或填写实测通量（lm）';
      return row;
    }

    const limits = oncoming ? oncomingGlareLimits : basicGlareLimits;
    const scores = oncoming ? [0, full] : [full, 0, full / 2, full];
    const delta = detail.grid_delta_lm ?? 0;
    row.value_source = selectedFlux ? 'band' : detail.grid_delta_lm == null ? 'measured' : 'ies';
    function scoreForBand(bounds) {
      if (!selectedFlux && bounds.some(limit => flux - delta <= limit && flux + delta > limit)) return null;
      // No table boundary lies inside a selectable interval.
      const index = bounds.findIndex(limit => (selectedFlux?.upper ?? flux) <= limit);
      return scores[index < 0 ? bounds.length : index];
    }
    const smallArea = typeof area === 'number' ? area <= 60 : area === 'area_le_60';
    const applicable = area === null ? limits : [limits[smallArea ? 0 : 1]];
    const candidates = applicable.map(scoreForBand);
    const score = candidates[0];
    const describe = value => value === null ? '需实测通量复核' : value === 0 ? '不扣分' : '扣 ' + (-value).toFixed(3) + ' 分';
    if (score !== null && candidates.every(value => value === score)) {
      row.score = row.regulation_score = score;
      row.status = 'scored';
      row.reason = null;
      if (area === null) {
        const lowLimit = basicGlareLimits[0][0];
        const upperFlux = selectedFlux ? selectedFlux.upper : flux + delta;
        const belowLimit = !oncoming && upperFlux <= lowLimit ? '加权光通量 ≤' + lowLimit + ' lm，' : '';
        row.reason = belowLimit + '前位置灯透光面面积 ≤60 cm² 和 >60 cm² 两档均' + describe(score) + '，无需填写面积。';
      }
      return row;
    }
    if (candidates.every(value => value === null)) {
      row.reason = 'IES 粗细积分差值跨越眩光扣分界限，请填写实测加权光通量（lm）。';
    } else {
      row.reason = '前位置灯透光面面积 ≤60 cm² 时' + describe(candidates[0]) + '，>60 cm² 时' +
        describe(candidates[1]) + '。请选择面积档位或填写实际面积（cm²）。';
    }
    Object.assign(detail, {status: 'not_evaluated', reason: row.reason});
    return row;
  }

  function adjustments(evidence, adb, details) {
    const items = [];
    function add(id, label, min, max, clause, keys, scoreFn, prerequisite = '', allowPartial = false) {
      const missing = keys.filter(key => evidence[key] == null);
      const score = prerequisite || (missing.length && !allowPartial) ? null : scoreFn(...keys.map(key => evidence[key]));
      const reason = prerequisite || (score === null ? '缺少 ' + missing.join(', ') : null);
      items.push({id, group: max > 0 ? 'bonus' : 'penalty', label, min_score: min, max_score: max,
        score, regulation_score: score, clause, status: score === null ? 'not_evaluated' : 'scored', reason,
        evidence: Object.fromEntries(keys.map(key => [key, evidence[key] ?? null]))});
    }
    for (const [key, label, weight, clause] of features) {
      add(key, label, 0, weight, clause, [key], approved => approved ? weight : 0);
    }
    items.push(glareAdjustment(evidence, details, adb));
    for (const [side, label] of sides) {
      const vertical = 'cutoff_vertical_' + side + '_pct', horizontal = 'cutoff_horizontal_' + side + '_pct';
      const drift = 'cutoff_drift_' + side + '_mrad', sharpness = 'cutoff_sharpness_' + side;
      add('cutoff_initial_' + side, label + '灯初始截止线位置', -0.25, 0, 'S.5.2.4.5',
        [vertical, horizontal], (v, h) => {
          if (evidenceBands.classify(vertical, v) === 'over_limit' || evidenceBands.classify(horizontal, h) === 'over_limit') return -0.25;
          return v != null && h != null ? 0 : null;
        }, '', true);
      add('cutoff_drift_' + side, label + '灯截止线热漂移', -0.1, 0, 'S.5.2.4.6',
        [drift], d => evidenceBands.classify(drift, d) === 'within_limit' ? 0 : -0.1);
      add('cutoff_sharpness_' + side, label + '灯截止线锐度', -0.25, 0, 'S.5.2.4.7',
        [sharpness], s => evidenceBands.classify(sharpness, s) === 'over_limit' ? -0.25 : 0);
    }
    if (adb) {
      items.push(glareAdjustment(evidence, details, adb, true));
      const prerequisites = {};
      for (const [traffic, label, threshold] of trafficTypes) {
        const key = 'activation_' + traffic + '_m';
        const response = 'response_' + traffic + '_s';
        const passes = d => evidenceBands.classify(key, d) === 'meets_distance';
        prerequisites[traffic] = passes(evidence[key]) ? '' : '需先满足' + label + ' ' + threshold + ' m 功能激发试验（S.3.3）';
        add('activation_' + traffic, 'ADB ' + label + '激发', 0, 0.25, 'S.5.2.4.8 表6', [key], d => passes(d) ? 0.25 : 0);
        add('response_' + traffic, 'ADB ' + label + '响应时间', -0.1, 0, 'S.5.2.4.9 表7',
          [response], s => evidenceBands.classify(response, s) === 'under_1_5s' ? 0 : -0.1, prerequisites[traffic]);
      }
      add('single_mask', 'ADB 单目标遮蔽宽度', 0, 0.25, 'S.3.3.5.1.1；S.5.2.4.10 表8',
        ['single_mask_lanes'], width => {
          const band = evidenceBands.classify('single_mask_lanes', width);
          if (band === 'under_1_lane') return 0.25;
          return band === 'from_1_to_under_2_lanes' ? 0.125 : 0;
        }, prerequisites.following);
      add('multi_mask', 'ADB 多目标有效遮蔽', 0, 0.25, 'S.5.2.4.10 表8',
        ['multi_mask_passed'], passed => passed ? 0.25 : 0, prerequisites.following);
      add('reflector', 'ADB 静止车辆反射器试验', 0, 0.2, 'S.5.2.4.11',
        ['reflector_masked'], masked => masked ? 0 : 0.2, prerequisites.following);
    }
    for (const row of items) {
      for (const [key, value] of Object.entries(row.evidence)) {
        if (typeof value !== 'string') continue;
        const selected = fields.find(field => field.key === key)?.bands?.find(band => band.value === value);
        if (selected) (row.evidence_bands ??= {})[key] = selected.label;
      }
      if (row.evidence_bands && !row.value_source) row.value_source = 'band';
    }
    return items;
  }

  function evaluate(adb, low, high, scenes, evidence, details) {
    const groups = {};
    for (const [group, rules, data] of [['low_beam', lowRules, low], ['high_beam', highRules, high]]) {
      groups[group] = Object.entries(rules).map(([key, rule]) => opticalRow(group, key, rule, data[key], adb));
    }
    if (adb) {
      groups.adb = Object.entries(adbRules).map(([key, rule]) => {
        const values = Object.fromEntries(scenarios.map(name => [name, scenes[name]?.[key] ?? null]));
        const missing = scenarios.filter(name => values[name] == null);
        const estimates = Object.fromEntries(missing.filter(name => details[name]?.[key]?.estimated_value_m != null)
          .map(name => [name, details[name][key].estimated_value_m]));
        const resolved = scenarios.map(name => values[name] ?? estimates[name]);
        const available = resolved.every(value => value != null);
        // Sum the six scaled measurements with compensated summation before nonlinear scoring.
        let average = 0, error = 0;
        if (available) for (const val of resolved) {
          const corrected = val / scenarios.length - error;
          const next = average + corrected;
          error = (next - average) - corrected;
          average = next;
        }
        const row = opticalRow('adb', key, rule, available ? average : null, adb);
        if (missing.length && available) {
          row.status = 'estimated';
          row.value_source = 'ies_estimate';
          row.regulation_score = null;
          row.reason = '部分测线在有效扫描范围内未达到阈值，工程估算将这些距离按 0 m 计入平均。规程得分待补相应工况实测值。';
        } else if (available) {
          const measuredCount = scenarios.filter(name => !details[name]?.[key] || details[name][key].source === '录入实测值').length;
          row.value_source = measuredCount === 0 ? 'ies' : measuredCount === scenarios.length ? 'measured' : 'mixed';
        }
        return {...row, scenario_values_m: values, missing_scenarios: missing, scenario_estimates_m: estimates};
      });
    }
    const items = [...Object.values(groups).flat(), ...adjustments(evidence, adb, details)];
    const missing = items.filter(r => r.score == null).map(r => r.id);
    const report = {items, missing, unassessed_count: missing.length, complete: !missing.length,
      score_precision: {score: 'PPT：光学分项三位，再汇总', regulation_score: '附录 S：光学分项两位，固定加扣分按表值汇总'}};
    report.regulation_missing = items.filter(r => r.regulation_score == null).map(r => r.id);
    report.regulation_unassessed_count = report.regulation_missing.length;
    report.regulation_complete = !report.regulation_missing.length;
    for (const prefix of ['', 'regulation_']) {
      const field = prefix + 'score';
      const sum = rows => rows.reduce((n, r) => n + Math.round((r[field] ?? 0) * 1000), 0) / 1000;
      report[prefix + 'base_subtotals'] = Object.fromEntries(Object.entries(groups)
        .map(([group, rows]) => [group, rows.some(r => r[field] == null) ? null : sum(rows)]));
      report[prefix + 'known_subtotal'] = sum(items);
      report[prefix + 'total'] = report[prefix + 'complete'] ? Math.min(10, sum(items)) : null;
    }
    return report;
  }

  function loadPair(settings, name, loadGrid, optics) {
    mapping(settings, name, ['left', 'right']);
    const sources = {}, specs = [];
    for (const [side] of sides) {
      const spec = mapping(settings[side], name + '.' + side, ['ies', 'x_m', 'y_m', 'z_m', 'yaw_deg', 'pitch_deg']);
      if (typeof spec.ies !== 'string' || !spec.ies.trim()) throw new Error(name + '.' + side + ' 缺少 IES 文件');
      for (const axis of ['x_m', 'y_m', 'z_m']) finite(spec[axis], name + '.' + side + '.' + axis, true);
      for (const axis of ['yaw_deg', 'pitch_deg']) if (axis in spec) finite(spec[axis], axis, true);
      if (spec.z_m <= 0) throw new Error('灯具安装高度 z_m 必须大于 0');
      const grid = loadGrid(spec.ies);
      if (!grid) throw new Error('找不到已导入的 IES 文件 ' + spec.ies);
      specs.push({...spec, grid});
      sources[side] = {yaw_deg: 0, pitch_deg: 0, ...spec, file: grid.metadata()};
    }
    return {pair: optics.makePair(...specs), sources};
  }

  function applyGlare(pair, adb, evidence, details, optics) {
    const field = adb ? 'adb_glare_lm' : 'basic_glare_lm';
    const key = adb ? 'adb_glare_50m' : 'basic_glare';
    if (evidence[field] != null) return;
    try {
      details[key] = optics.weightedFlux(pair, adb);
      if (![details[key].flux_lm, details[key].grid_delta_lm].every(n => Number.isFinite(n) && n >= 0))
        throw new RangeError('IES 眩光积分未得到有效通量，请复核配光或填写实测通量');
    } catch (err) {
      if (!(err instanceof RangeError)) throw err;
      details[key] = {status: 'not_evaluated', reason: err.message};
      return;
    }
    evidence[field] = details[key].flux_lm;
  }

  function calculate(config, loadGrid) {
    mapping(config, '配置', ['project', 'has_adb', 'measurements', 'evidence', 'photometry']);
    const adb = config.has_adb;
    if (typeof adb !== 'boolean') throw new Error('请指定 has_adb 为 true 或 false');
    if ('project' in config && typeof config.project !== 'string') throw new Error('project 应填写项目名称');
    const measured = mapping(config.measurements === undefined ? {} : config.measurements, 'measurements',
      ['low_beam', 'high_beam', 'adb_scenarios']);
    const low = measurements(measured.low_beam, lowRules, 'low_beam');
    const high = measurements(measured.high_beam, highRules, 'high_beam');
    const measuredScenes = mapping(measured.adb_scenarios === undefined ? {} : measured.adb_scenarios, 'adb_scenarios', scenarios);
    const scenes = Object.fromEntries(Object.entries(measuredScenes).map(([key, data]) => [key, measurements(data, adbRules, key)]));
    const evidence = readEvidence(config.evidence === undefined ? {} : config.evidence, adb);
    const options = mapping(config.photometry === undefined ? {} : config.photometry, 'photometry',
      ['low_beam', 'high_beam', 'adb_scenarios', 'projection', 'projection_1_5m', 'step_m', 'max_distance_m', 'half_width_m']);
    const adbIES = mapping(options.adb_scenarios === undefined ? {} : options.adb_scenarios, 'photometry.adb_scenarios', scenarios);
    if (!adb && (Object.keys(measuredScenes).length || Object.keys(adbIES).length)) throw new Error('has_adb=false 与 ADB 工况输入冲突');
    const projection = options.projection;
    const upper = options.projection_1_5m === undefined ? projection : options.projection_1_5m;
    if (('low_beam' in options || Object.keys(adbIES).length) && !['radial','vertical','horizontal'].includes(projection)) {
      throw new Error('IES 路照计算需要指定 projection 为 radial、vertical 或 horizontal');
    }
    if (Object.keys(adbIES).length && !['radial','vertical'].includes(upper)) {
      throw new Error('请为 ADB 高层指定 projection_1_5m 为 radial 或 vertical');
    }
    for (const [key, min, max] of [['step_m', 0.01, 2], ['max_distance_m', 10, 2000], ['half_width_m', 2, 200]]) {
      if (key in options && (!Number.isFinite(options[key]) || options[key] < min || options[key] > max)) {
        throw new Error(key + ' 必须在 ' + min + ' 至 ' + max + ' m 范围内');
      }
    }
    const tasks = [];
    if ('low_beam' in options) tasks.push(['low_beam', options.low_beam, low]);
    if ('high_beam' in options) tasks.push(['high_beam', options.high_beam, high]);
    for (const name of scenarios) if (name in adbIES) tasks.push([name, adbIES[name], scenes[name] ??= {}]);
    const widths = ['intersection_width', 'curve_width'];
    for (const [name, , target] of tasks) {
      for (const key of Object.keys(target)) {
        if (!scenarios.includes(name) && (name !== 'low_beam' || !widths.includes(key))) {
          throw new Error(name + '.' + key + ' 同时提供了测量值和 IES，请选择数据来源');
        }
      }
    }
    const inputs = {}, details = {};
    const optics = globalThis.CNCAPOptics;
    for (const [name, settings, target] of tasks) {
      if (typeof loadGrid !== 'function') throw new Error('请先导入配光文件');
      const {pair, sources} = loadPair(settings, name, loadGrid, optics);
      inputs[name] = sources;
      let rows;
      if (name === 'low_beam') {
        rows = optics.lowBeam(pair, options);
        for (const key of widths) if (target[key] != null) {
          rows[key] = {status: 'ok', value_m: target[key], source: '录入实测值', ies_estimate: rows[key]};
        }
        applyGlare(pair, false, evidence, details, optics);
      } else if (name === 'high_beam') {
        rows = optics.highBeam(pair);
        for (const row of Object.values(rows)) row.method = '2024（260114）五点评价：逐灯径向照度之和按左灯距离平方换算为光强';
      } else {
        rows = optics.adbScene(pair, {...options, projection_1_5m: upper});
        for (const [key, value] of Object.entries(target)) {
          rows[key] = {status: 'ok', value_m: value, source: '录入实测值', ies_estimate: rows[key]};
        }
        if (name === 'oncoming_50') applyGlare(pair, true, evidence, details, optics);
      }
      details[name] = rows;
      for (const [key, row] of Object.entries(rows)) target[key] = row.value_m;
    }
    const report = evaluate(adb, low, high, scenes, evidence, details);
    let hasMeasured = Object.values(measuredScenes).some(data => Object.values(data).some(value => value != null));
    for (const item of report.items) {
      if (!['low_beam', 'high_beam'].includes(item.group) || item.value_m == null) continue;
      const key = item.id.split('.')[1];
      item.value_source = measured[item.group]?.[key] != null ? 'measured' : 'ies';
      if (item.value_source === 'measured') hasMeasured = true;
    }
    return {...report, project: config.project ?? '', basis: 'C-NCAP 2027 附录 S',
      source_pdf_sha256: '49d5a008991ec8241f8065bef7f4625a6391d9267410aa59b8518360ea8b16e2',
      has_adb: adb, projection: projection ?? null, projection_1_5m: Object.keys(adbIES).length ? upper : null,
      inputs, measurement_details: details, input_config: config,
      assessment: tasks.length ? (hasMeasured ? 'IES 工程估算与录入实测值' : 'IES 工程估算') : '按录入的测试数据评算'};
  }
  globalThis.CNCAP2027 = {calculate, fields};
})();
