/* C-IASI 2026 headlamp introduction, 8 April 2026, printed slides 26–33. */
globalThis.CIASI2026 = (() => {
  'use strict';

  const scenes = {
    straight_right: '直道右侧', straight_left: '直道左侧', straight: '直道',
    left_250: 'R250 m 左弯道', right_250: 'R250 m 右弯道',
    left_150: 'R150 m 左弯道', right_150: 'R150 m 右弯道'
  };
  const basis = 'C-IASI 2026 整车前照灯 · 2026-04-08 初审会介绍材料';
  const source = '【20260408水印版】中国保险汽车安全指数（C-IASI）2026版测评规程介绍-车辆辅助安全指数-灯光部分.pdf';
  const sourceHash = '11470d60b7b2ed86f539d96ebf4b6f86118a8c4ee8fddefae9b4e1c4723780b3';
  const visibilityHint = '录入试验室综合该场景有效测量后评定的能见度距离 d。';
  function visibility(group, key, lower, upper, maximum) {
    return {group, key, label: scenes[key], type: 'number', unit: 'm',
      min: 0, max: key.startsWith('straight') ? 220 : 120, lower, upper,
      min_score: 0, max_score: maximum, clause: group === 'low_beam' ? 'P29' : 'P31', hint: visibilityHint};
  }
  function glare(key, penalty) {
    return {group: 'glare', key, label: scenes[key], type: 'glare', unit: '%', min: 0,
      min_score: -penalty, max_score: 0, clause: 'P30', hint: '最大眩光超限百分比 ρmax，无超限填 0。'};
  }
  function feature(key, label, maximum) {
    return {group: 'advanced', key, label, type: 'boolean', unit: '', min_score: 0,
      max_score: maximum, clause: 'P32', hint: '根据车辆功能验证结果选择。'};
  }
  function adb(key, label, distance, maximum) {
    const meter = key.endsWith('following') ? '后视镜照度计' : '驾驶员人眼照度计';
    return {group: 'advanced', key, label, type: 'adb', unit: 's', distance_m: distance,
      min_score: 0, max_score: maximum, clause: 'P32',
      hint: '直道 45 km/h，评价距离 ≥ ' + distance + ' m，' + meter + '，激发时间按 ≤ 1.5 s 判定。'};
  }
  const fields = [
    visibility('low_beam', 'straight_right', 50, 70, 3),
    visibility('low_beam', 'straight_left', 20, 40, 3),
    visibility('low_beam', 'left_250', 30, 40, 1),
    visibility('low_beam', 'right_250', 40, 50, 1),
    visibility('low_beam', 'left_150', 30, 40, 1),
    visibility('low_beam', 'right_150', 35, 45, 1),
    visibility('high_beam', 'straight_right', 120, 150, 1.5),
    visibility('high_beam', 'straight_left', 110, 140, 1.5),
    visibility('high_beam', 'left_250', 50, 70, 0.5),
    visibility('high_beam', 'right_250', 50, 70, 0.5),
    visibility('high_beam', 'left_150', 40, 60, 0.5),
    visibility('high_beam', 'right_150', 40, 60, 0.5),
    glare('straight', 3.6), glare('left_250', 0.6), glare('right_250', 0.6),
    glare('left_150', 0.6), glare('right_150', 0.6),
    feature('leveling', '自动前照灯调平系统', 0.2),
    feature('auto_beam', '远近光自动切换', 0.3),
    adb('four_following', '四轮车同向 · ADB 激发', 100, 0.5),
    adb('four_oncoming', '四轮车对向 · ADB 激发', 400, 0.5),
    adb('two_following', '两轮车同向 · ADB 激发', 100, 0.3),
    adb('two_oncoming', '两轮车对向 · ADB 激发', 400, 0.2)
  ];

  function record(value, label, keys) {
    if (value === undefined) return {};
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(label + '需要对象');
    for (const key of Object.keys(value)) {
      if (!keys.includes(key)) throw new Error(label + '包含未知字段 ' + key);
    }
    return value;
  }
  function nonnegative(value, label) {
    if (!Number.isFinite(value) || value < 0) throw new Error(label + '需要非负有限数值');
    return value;
  }
  function checked(value, label) {
    if (typeof value !== 'boolean') throw new Error(label + '需要是或否');
    return value;
  }
  function assess(field, entry, hasAdb) {
    const {type, label, max_score: maximum} = field;
    if (type === 'adb' && hasAdb === false) {
      if (entry != null && entry !== false) throw new Error('无 ADB 声明与' + label + '输入冲突');
      return {value: '未配备', unit: '', score: 0, value_source: 'evidence'};
    }
    if (entry == null) return {score: null, value: null, reason: field.hint};
    if (type === 'number') {
      const d = nonnegative(entry, label);
      if (d > field.max) throw new Error(label + '距离超过 P28 试验车道长度 ' + field.max + ' m');
      const fraction = Math.max(0, Math.min(1, (d - field.lower) / (field.upper - field.lower)));
      return {value: d, value_m: d, score: maximum * fraction, value_source: 'measured'};
    }
    if (type === 'glare') {
      let rho;
      let source;
      if (typeof entry === 'number') {
        rho = nonnegative(entry, label);
        source = 'measured';
      } else {
        const curve = record(entry, label, ['actual_limit_lx', 'complete_curve']);
        const complete = curve.complete_curve == null ? false : checked(curve.complete_curve, label);
        rho = globalThis.CIASIGlare.fromSamples(curve.actual_limit_lx ?? [], complete);
        source = 'samples';
      }
      if (rho == null) return {score: null, value: null, reason: '需要该工况完整的实测和限值照度记录'};
      return {value: rho, score: rho === 0 ? 0 : field.min_score * (Math.min(rho, 100) / 100), value_source: source};
    }
    if (type === 'boolean' || typeof entry === 'boolean') {
      checked(entry, label);
      return {value: entry ? '是' : '否', unit: '', score: entry ? maximum : 0, value_source: 'evidence'};
    }
    const trial = record(entry, label, ['evaluation_distance_m', 'response_s']);
    const distance = trial.evaluation_distance_m;
    const response = trial.response_s;
    if (distance != null) nonnegative(distance, label + '评价距离');
    if (response != null && response !== 'no_response') nonnegative(response, label + '激发时间');
    if (distance == null || response == null || distance < field.distance_m) {
      return {value: response ?? null, score: null, reason: '需提供评价距离 ≥ ' + field.distance_m + ' m 的有效试验和响应记录'};
    }
    return {value: response === 'no_response' ? '未响应' : response,
      unit: response === 'no_response' ? '' : 's',
      score: response !== 'no_response' && response <= 1.5 ? maximum : 0, value_source: 'measured'};
  }

  function calculate(config = {}, getIES) {
    record(config, 'C-IASI 2026 项目', ['edition', 'project', 'measurements', 'evidence', 'photometry']);
    if (config.edition !== undefined && config.edition !== 'iasi2026') throw new Error('需要 C-IASI 2026 项目');
    const groups = ['low_beam', 'high_beam', 'glare', 'advanced'];
    const measurements = record(config.measurements, 'C-IASI 测量值', groups.slice(0, 3));
    const evidence = record(config.evidence, 'C-IASI 试验及功能', ['has_adb', ...fields.filter(f => f.group === 'advanced').map(f => f.key)]);
    if (evidence.has_adb != null) checked(evidence.has_adb, '是否配备 ADB');
    const inputsByGroup = {advanced: evidence};
    for (const group of groups.slice(0, 3)) {
      inputsByGroup[group] = record(measurements[group], group, fields.filter(f => f.group === group).map(f => f.key));
    }
    const photometry = record(config.photometry, 'C-IASI 配光', ['low_beam', 'high_beam', 'high_beam_composition']);
    const composition = photometry.high_beam_composition ?? 'combined';
    if (!['combined', 'high_only'].includes(composition)) throw new Error('无法识别远光点亮组合');
    const simulation = photometry.low_beam || photometry.high_beam
      ? globalThis.CIASIRoad.simulate(photometry, getIES, {high_beam_composition: composition})
      : null;
    const details = {};
    const items = fields.map(field => {
      const {key, group, unit, label, min_score, max_score, clause} = field;
      const id = group + '.' + key;
      const input = inputsByGroup[group][key];
      let result = assess(field, input, evidence.has_adb);
      const scene = simulation?.[group]?.[key];
      if (scene && result.score == null) {
        const estimate = group === 'glare' && scene.samples
          ? globalThis.CIASIGlare.fromRoadTrace(key, scene.samples)
          : scene;
        details[id] = estimate;
        const value = group === 'glare' ? estimate.rho_percent : estimate.value_m;
        if (value == null) {
          result.reason = estimate.reason || '轨迹缺少有效照度，无法估算';
        } else {
          result = assess(field, value, evidence.has_adb);
          if (input != null) result.reason = '手工记录尚未完整，本项采用 IES 仿真。';
        }
        result.value_source = 'ies_estimate';
      }
      return {id, key, group, label, unit, clause, min_score, max_score,
        value_m: null, value_source: null, reason: '', ...result, status: result.score == null ? 'not_evaluated' : 'scored'};
    });
    // Normalize only floating-point summation noise. The slides do not prescribe item rounding.
    const sum = rows => Number(rows.reduce((total, r) => total + (r.score ?? 0), 0).toFixed(12));
    const subtotals = {};
    for (const group of groups) {
      const rows = items.filter(r => r.group === group);
      subtotals[group] = rows.some(r => r.score == null) ? null : sum(rows);
    }
    const missing = items.filter(r => r.score == null).map(r => r.id);
    let aggregationIssue = null;
    if (sum(items.filter(r => r.group === 'glare')) < -3.6) {
      aggregationIssue = 'P30 逐场景扣分合计超过 3.6 分，P33 总表列示最高扣 3.6 分。材料未明确汇总方式，总分待确认。';
      missing.push('glare_aggregation_policy');
    }
    const subtotal = sum(items);
    const includesEstimates = items.some(item => item.value_source === 'ies_estimate' && item.score != null);
    return {basis, source, source_pdf_sha256: sourceHash, edition: 'iasi2026',
      project: config.project ?? '', includes_estimates: includesEstimates, assessment: simulation
        ? 'IES 单次名义道路仿真，固定瞄准、无车身侧倾，已录入的有效道路实测优先'
        : '按道路试验数据计分',
      ...(simulation && {simulation_basis: '道路几何及连续 5 lx 取值参照 C-IASI 2023 HLT-C0 图 2、HLR-C0 §3.2。P4 按累计暴露距离与 2026 年 4 月材料第 30 页照度限值比较。'}),
      input_config: config, inputs: simulation?.inputs ?? {}, measurement_details: details, items, max_score: 17,
      known_subtotal: subtotal, base_subtotals: subtotals, total: missing.length ? null : subtotal,
      missing, complete: !missing.length, aggregation_issue: aggregationIssue};
  }
  return {basis, fields, calculate};
})();
