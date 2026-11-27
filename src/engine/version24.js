/* C-NCAP 2024, corrected Qt 260114 / B30X PPT three-decimal edition. */
globalThis.CNCAP2024 = (() => {
  "use strict";

  // key, label, mean, standard deviation, full-score distance, and weights
  // for a basic vehicle, basic beams of an ADB vehicle, and ADB illumination.
  const low = [
    ["straight", "直道引导距离", 99.94, 11.43, 114.59, 1.5, .6, .9],
    ["curve", "弯道引导距离", 106.40, 22.01, 134.61, 1.2, .48, .72],
    ["pedestrian", "左侧行人可见度", 50.13, 10.23, 63.24, 1.5, .6, .9],
    ["intersection_width", "路口行人探测宽度", 17.74, 2.25, 20.62, 1.5, .6, .9],
    ["curve_width", "弯道照明宽度", 25.03, 4.65, 30.99, 1.2, .48, .72]
  ];
  const high = [
    ["point1", "照明范围点1", 192.87, 24.22, 223.91, 1, 1],
    ["point2", "照明范围点2", 51.05, 18.76, 75.09, .4, .4],
    ["point3", "照明范围点3", 38.13, 19.54, 63.17, .2, .2],
    ["point4", "照明范围点4", 51.05, 18.76, 75.09, .4, .4],
    ["point5", "照明范围点5", 176.68, 32.91, 218.86, .5, .5]
  ];
  const scenarios = ["oncoming_50", "oncoming_100", "oncoming_200",
    "following_50", "following_100", "following_200"];
  const glareDetails = {basic_glare: "basic_glare", adb_glare: "adb_glare_50m"};
  const field = (key, label, choices, mode = {}) => ({key, label, choices, type: "select", unit: "分", ...mode});
  const fields = [
    field("adaptive_low_beam", "自适应近光功能", [0, .1, .2, .3]),
    field("auto_beam", "远近光自动切换功能", [0, .2], {nonAdbOnly: true}),
    field("activation", "ADB 功能激发", [0, .25, .5], {adbOnly: true}),
    field("mask_width", "ADB 遮蔽宽度", [0, .1, .2], {adbOnly: true}),
    field("leveling", "自动前照灯调平系统", [0, .1]),
    field("basic_glare", "基础近光对向眩光", [0, -.5, -1]),
    field("adb_glare", "ADB 对向眩光", [0, -.4], {adbOnly: true}),
    field("cutoff_initial", "近光初始截止线位置", [0, -.25, -.5]),
    field("cutoff_sharpness", "近光明暗截止线锐度", [0, -.25, -.5]),
    field("response", "ADB 响应时间", [0, -.1, -.2], {adbOnly: true})
  ];

  function fieldsFor(adb) {
    return fields.filter(f => !(adb ? f.nonAdbOnly : f.adbOnly)).map(f =>
      adb && f.key === "basic_glare" ? {...f, choices: [0, -.3, -.6]} : f);
  }

  function mapping(value, name, allowed) {
    if (value === undefined) return {};
    if (!value || typeof value !== "object" || Array.isArray(value))
      throw new Error(name + " 需要 JSON 对象");
    const unknown = Object.keys(value).filter(k => !allowed.includes(k));
    if (unknown.length) throw new Error(name + " 含未知字段 " + unknown.join("、"));
    return value;
  }

  function glareDecision(metric, adb, oncoming) {
    const lower = metric.flux_lm - metric.grid_delta_lm;
    const upper = metric.flux_lm + metric.grid_delta_lm;
    const thresholdReview = "粗细积分结果的差值覆盖扣分界限，需复核实测通量";
    const scored = (score, reason) => ({status: "ok", score, reason});
    const pending = reason => ({status: "not_evaluated", score: null, reason});
    if (oncoming) {
      if (upper <= 0.30) return scored(0, "ADB 对向 50 m 加权通量不超过 0.30 lm");
      if (lower > 0.30) return scored(-0.4, "ADB 对向 50 m 加权通量超过 0.30 lm");
      return pending(thresholdReview);
    }
    const full = adb ? -0.6 : -1;
    if (upper < 0.26) return scored(full, "基础近光加权通量低于 0.26 lm");
    if (lower > 0.77) return scored(full, "基础近光加权通量超过 0.77 lm");

    // §3.2.2.2.4.4 says “所有测试区域光通量” without specifying a sum
    // or a per-cell rule. Only assign a score shared by these readings.
    if (metric.weight1_cells.every(cell => cell.flux_lm - cell.grid_delta_lm > 0.38))
      return scored(full, "权重为 1 的所有单格通量均超过 0.38 lm");
    if (lower === 0.26 && upper === 0.26)
      return pending("规程的免罚区间和重罚区间均未明确包含恰好 0.260 lm，需人工复核");
    if (lower <= 0.26 || upper > 0.77) return pending(thresholdReview);
    if (metric.weight1_total_lm + metric.weight1_total_delta_lm > 0.38) {
      return pending(metric.weight1_total_lm - metric.weight1_total_delta_lm <= 0.38
        ? "权重为 1 的区域合计通量接近 0.38 lm，需复核实测通量"
        : "权重为 1 的区域合计超过 0.38 lm，按单格与合计无法得到一致结论，需人工复核");
    }
    if (upper <= 0.63) return scored(0, "加权通量在 (0.26, 0.63] lm，权重为 1 的区域符合 0.38 lm 条件");
    if (lower > 0.63) return scored(adb ? -0.3 : -0.5,
      "加权通量在 (0.63, 0.77] lm，权重为 1 的区域符合 0.38 lm 条件");
    return pending(thresholdReview);
  }

  function estimateGlare(pair, adb, oncoming) {
    try {
      const metric = globalThis.CNCAPOptics.weightedFlux2024(pair, oncoming);
      return {...metric, ...glareDecision(metric, adb, oncoming)};
    } catch (error) {
      if (!(error instanceof RangeError)) throw error;
      return {source: "3.2.2.2.4.4 / 图 3-68", status: "not_evaluated", score: null, reason: error.message};
    }
  }

  function calculate(config, loadGrid) {
    mapping(config, "项目", ["project", "has_adb", "measurements", "photometry", "adjustments", "evidence"]);
    const adb = config.has_adb;
    if (typeof adb !== "boolean") throw new Error("has_adb 必须为 true 或 false");
    const groups = ["low_beam", "high_beam", "adb_scenarios"];
    const measurements = mapping(config.measurements, "测量值", groups);
    const photometry = mapping(config.photometry, "配光设置", [...groups, "projection"]);
    if (photometry.projection !== undefined && photometry.projection !== "radial")
      throw new Error("2024 版使用径向照度（radial）");
    const measuredScenes = mapping(measurements.adb_scenarios, "ADB 测量值", adb ? scenarios : []);
    const sceneLamps = mapping(photometry.adb_scenarios, "ADB 配光", adb ? scenarios : []);
    const options = fieldsFor(adb);
    const optionKeys = options.map(f => f.key);
    const adjustments = mapping(config.adjustments, "2024 加扣分", optionKeys);
    const evidence = mapping(config.evidence, "2024 审核输入", optionKeys);
    if (Object.keys(adjustments).some(k => Object.hasOwn(evidence, k)))
      throw new Error("同一加扣分项同时出现在 adjustments 与 evidence 中");
    const entries = {...adjustments, ...evidence};
    const inputs = {};
    const details = {};
    const items = [];
    const clause = adb ? "表 3-64" : "表 3-63";
    const {normalCDF, roundHalfUp} = globalThis.CNCAPScoring;

    function readGroup(name, rules, measured, specs) {
      const values = mapping(measured, name, rules.map(r => r[0]));
      const rows = {};
      if (specs !== undefined) {
        mapping(specs, name, ["left", "right"]);
        const lamps = ["left", "right"].map(side => {
          const spec = mapping(specs[side], name + "." + side,
            ["ies", "x_m", "y_m", "z_m", "yaw_deg", "pitch_deg"]);
          if (typeof spec.ies !== "string" || !spec.ies.trim())
            throw new Error(name + " 需要分别选择左灯与右灯 IES");
          const grid = loadGrid(spec.ies);
          if (!grid) throw new Error("未载入 IES 文件 " + spec.ies);
          (inputs[name] ??= {})[side] = {...spec, file: grid.metadata()};
          return {y_m: 0, ...spec, grid};
        });
        const pair = globalThis.CNCAPOptics.makePair(...lamps);
        const glareKey = name === "low_beam" ? "basic_glare" : name === "oncoming_50" ? "adb_glare" : null;
        if (glareKey && !Object.hasOwn(entries, glareKey)) {
          details[glareDetails[glareKey]] = estimateGlare(pair, adb, glareKey === "adb_glare");
        }
        const result = rules === high ? globalThis.CNCAPOptics.highBeam(pair)
          : globalThis.CNCAPOptics.lowBeam(pair, {legacyNegativeWidths: true});
        for (const [key, row] of Object.entries(result)) {
          rows[key] = {...row, value_source: "ies", source: "260114 IES 工程估算"};
          if (row.samples.some(s => s.raw_width_m < 0)) {
            rows[key].reason = "包含原 260114 扫描得到的负宽度，按该版本保留结果";
          }
        }
      }
      for (const [key, value] of Object.entries(values)) {
        if (value === null) continue;
        if (!Number.isFinite(value) || value < 0) throw new Error(name + "." + key + " 需要非负有限数值");
        if (rows[key] && !(name === "low_beam" && ["intersection_width", "curve_width"].includes(key)))
          throw new Error(name + "." + key + " 同时提供了测量值和 IES，请选择数据来源");
        rows[key] = {value_m: value, status: "ok", source: "录入实测值", value_source: "measured",
          ...(rows[key] ? {ies_estimate: rows[key]} : {})};
      }
      details[name] = rows;
      return rows;
    }

    function addOptical(group, rule, row, index) {
      const [key, label, mean, sd, upper] = rule;
      const weight = group === "adb" ? rule[7] : rule[adb ? 6 : 5];
      const value = row?.value_m ?? null;
      if (value !== null && !Number.isFinite(value)) throw new Error(label + " 计算超出数值范围");
      // The patched Qt routine branches on the printed upper bound, before rounding.
      const raw = value === null ? null : value >= upper ? weight : weight * normalCDF((value - mean) / sd) / .9;
      items.push({
        id: group + "." + key, group, label, value_m: value, value_source: row?.value_source ?? null,
        mean_m: mean, sd_m: sd, upper_m: upper, min_score: 0, max_score: weight,
        score: raw === null ? null : roundHalfUp(raw, 3),
        regulation_score: raw === null ? null : roundHalfUp(raw, 2),
        status: value === null ? "not_evaluated" : "scored",
        reason: row?.reason || (value === null ? "缺少测量值或左右灯 IES" : ""),
        clause: group === "low_beam" ? "3.2.2.2.1." + (index + 1) : group === "high_beam" ? "3.2.2.2.2.1" : clause,
        ...(row?.scenario_values_m ? {scenario_values_m: row.scenario_values_m, missing_scenarios: row.missing_scenarios} : {})
      });
    }

    for (const [group, rules] of [["low_beam", low], ["high_beam", high]]) {
      const rows = readGroup(group, rules, measurements[group], photometry[group]);
      rules.forEach((rule, i) => addOptical(group, rule, rows[rule[0]], i));
    }
    if (adb) {
      const rows = Object.fromEntries(scenarios.map(name => [name,
        readGroup(name, low, measuredScenes[name], sceneLamps[name])]));
      low.forEach((rule, i) => {
        const key = rule[0];
        const values = Object.fromEntries(scenarios.map(s => [s, rows[s][key]?.value_m ?? null]));
        const missing = scenarios.filter(name => values[name] === null);
        const sources = new Set(scenarios.map(s => rows[s][key]?.value_source));
        addOptical("adb", rule, {
          value_m: missing.length ? null : Object.values(values).reduce((sum, v) => sum + v / 6, 0),
          reason: missing.length ? "缺少工况 " + missing.join("、") : "",
          value_source: missing.length ? null : sources.size === 1 ? [...sources][0] : "mixed",
          scenario_values_m: values, missing_scenarios: missing
        }, i);
      });
    }
    for (const {key, label, choices} of options) {
      const entered = Object.hasOwn(entries, key);
      const estimate = details[glareDetails[key]];
      const value = entered ? entries[key] : estimate ? estimate.score : 0;
      if (value !== null && !choices.includes(value))
        throw new Error(label + " 得分应选择 " + choices.join("、"));
      const maximum = Math.max(...choices);
      items.push({id: "adjustments." + key, group: maximum > 0 ? "bonus" : "penalty",
        label, value_m: null, min_score: Math.min(...choices), max_score: maximum,
        clause: glareDetails[key] ? "3.2.2.2.4.4 / " + clause : clause,
        score: value, regulation_score: value, status: value === null ? "not_evaluated" : "scored",
        value_source: estimate ? "ies" : !entered ? "default" : value === null && !glareDetails[key] ? null : "evidence",
        evidence: estimate ? {} : {[key]: value},
        reason: estimate ? estimate.reason : !entered ? "沿用 2024 模板默认 0 分" : value === null ? "待审核" : ""});
    }
    const missing = items.filter(row => row.score === null).map(row => row.id);
    const usesIES = Object.keys(inputs).length > 0;
    const hasMeasured = items.some(row => ["measured", "mixed"].includes(row.value_source));
    const report = {items, missing, complete: !missing.length, has_adb: adb, project: config.project ?? "",
      basis: "C-NCAP 2024 / 260114 修复版", input_config: config, inputs, measurement_details: details,
      projection: usesIES ? "radial" : null, assessment: usesIES
        ? (hasMeasured ? "IES 工程估算与录入实测值" : "IES 工程估算") : "按录入的测试数据评算",
      score_precision: {score: "PPT：三位光学分项求和", regulation_score: "规程：两位光学分项汇总，总分上限 10 分"}};
    for (const prefix of ["", "regulation_"]) {
      const scoreField = prefix + "score";
      const sum = rows => rows.reduce((acc, r) => acc + Math.round((r[scoreField] ?? 0) * 1000), 0) / 1000;
      const subtotal = sum(items);
      report[prefix + "known_subtotal"] = subtotal;
      report[prefix + "total"] = missing.length ? null : prefix ? Math.min(10, subtotal) : subtotal;
      const subtotals = {};
      for (const group of (adb ? ["low_beam", "high_beam", "adb"] : ["low_beam", "high_beam"])) {
        const rows = items.filter(row => row.group === group);
        subtotals[group] = rows.every(row => row[scoreField] !== null) ? sum(rows) : null;
      }
      report[prefix + "base_subtotals"] = subtotals;
    }
    return report;
  }
  return {calculate, fields, fieldsFor, scenarios};
})();
