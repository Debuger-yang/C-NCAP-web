/* Browser implementation of photometry.py, geometry.py and glare.py.
 * Vehicle coordinates in metres: +x right, +y forward, +z up.
 * A null reading indicates a direction outside the measured IES grid.
 */
globalThis.CNCAPOptics = (() => {
  "use strict";

  const rad = Math.PI / 180;
  const curveCos = Math.cos(5 * rad);
  const curveSlope = Math.tan(5 * rad);
  const levels = [1, 3, 5];
  const lines = [
    ["straight", [0, 1.75, 3.5], 0, false],
    ["curve", [0, 1.75, 3.5], 0, true],
    ["pedestrian", [-3.5, -5.25, -7], 0.25, false]
  ];
  const widths = [
    ["intersection_width", 0, [10, 20], 0.25],
    ["curve_width", 5, [30, 40, 50], 0]
  ];
  const average = values => values.reduce((sum, v) => sum + v, 0) / values.length;
  const maxSegments = 200000;
  const tolerance = 0.05;

  function bracket(axis, angle) {
    if (!Number.isFinite(angle)) throw new Error("采样角度必须是有限数值");
    if (angle < axis[0] - 1e-10 || angle > axis[axis.length - 1] + 1e-10) return null;
    angle = Math.max(axis[0], Math.min(axis[axis.length - 1], angle));
    let lo = 0;
    let hi = axis.length - 1;
    while (hi - lo > 1) {
      const mid = Math.floor((lo + hi) / 2);
      if (axis[mid] <= angle) lo = mid;
      else hi = mid;
    }
    return [lo, (angle - axis[lo]) / (axis[lo + 1] - axis[lo])];
  }

  function parseIES(text, filename = "IES") {
    const invalid = message => { throw new Error(filename + "：" + message); };
    const tilt = /^[^\S\r\n]*TILT[^\S\r\n]*=[^\S\r\n]*([^\r\n]*)/im.exec(text);
    if (!tilt) invalid("缺少 TILT 标头");
    if (tilt[1].trim().toUpperCase() !== "NONE") invalid("仅支持 TILT=NONE");
    // Token cursor avoids allocating one string per cell of a laboratory grid.
    const tokens = /[^,\s]+/g;
    tokens.lastIndex = tilt.index + tilt[0].length;
    const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
    function next() {
      const match = tokens.exec(text);
      if (!match) invalid("IES 数字数据不完整");
      const value = Number(match[0]);
      if (!Number.isFinite(value) || !decimal.test(match[0])) invalid("IES 数据包含无效数值");
      return value;
    }
    const hdr = Array.from({length: 13}, next);
    const [, , multiplier, nv, nh, type] = hdr;
    if (type !== 3) invalid("需要 Type A（3）配光");
    if (multiplier <= 0 || hdr[10] !== 1 || hdr[11] !== 1) invalid("不支持此光强倍率或镇流器系数");
    if (![nv, nh].every(n => Number.isSafeInteger(n) && n >= 2) || nv * nh > text.length - tokens.lastIndex)
      invalid("IES 角度数量或光强矩阵大小无效");
    let maxStep = 0;
    function axis(size, limit) {
      const values = new Float64Array(size);
      for (let i = 0; i < size; ++i) {
        const n = next();
        if (Math.abs(n) > limit || (i && n <= values[i - 1])) invalid("配光角度轴范围或顺序无效");
        if (i) maxStep = Math.max(maxStep, n - values[i - 1]);
        values[i] = n;
      }
      return values;
    }
    const vertical = axis(nv, 90);
    const horizontal = axis(nh, 180);
    const values = new Float64Array(nv * nh);
    for (let i = 0; i < values.length; ++i) {
      const cd = next() * multiplier;
      if (!Number.isFinite(cd) || cd < 0) invalid("光强必须为非负有限数");
      values[i] = cd;
    }
    if (tokens.exec(text)) invalid("光强矩阵后有额外数据");
    return {
      horizontal, vertical, multiplier,
      candela(h, v) {
        const hb = bracket(horizontal, h);
        const vb = bracket(vertical, v);
        if (!hb || !vb) return null;
        const [ih, th] = hb;
        const [iv, tv] = vb;
        const i = ih * nv + iv;
        const left = (1 - tv) * values[i] + tv * values[i + 1];
        const right = (1 - tv) * values[i + nv] + tv * values[i + nv + 1];
        return (1 - th) * left + th * right;
      },
      metadata() {
        return {path: filename, photometric_type: "A", candela_multiplier: multiplier,
          horizontal_deg: [horizontal[0], horizontal[nh - 1]], vertical_deg: [vertical[0], vertical[nv - 1]],
          horizontal_count: nh, vertical_count: nv, max_step_deg: maxStep,
          covers_s2_3_2_2_angles: horizontal[0] <= -60 && horizontal[nh - 1] >= 60 && vertical[0] <= -7 && vertical[nv - 1] >= 6,
          sampling_at_most_0_01_deg: maxStep <= 0.01 + 1e-10};
      }
    };
  }

  function makePair(left, right) {
    const lamps = [left, right].map(spec => {
      if (!spec?.grid || typeof spec.grid.candela !== "function") throw new Error("请分别提供左右灯配光");
      const {grid, x_m, y_m, z_m, yaw_deg = 0, pitch_deg = 0} = spec;
      if (![x_m, y_m, z_m, yaw_deg, pitch_deg].every(Number.isFinite) || z_m <= 0)
        throw new Error("灯位与瞄准角必须为有限数，安装高度必须大于零");
      return {grid, x_m, y_m, z_m, sy: Math.sin(yaw_deg * rad), cy: Math.cos(yaw_deg * rad),
        sp: Math.sin(pitch_deg * rad), cp: Math.cos(pitch_deg * rad)};
    });
    function lampRay(lamp, x, y, z) {
      const dx = x - lamp.x_m, dy = y - lamp.y_m, dz = z - lamp.z_m;
      const r2 = dx * dx + dy * dy + dz * dz;
      if (!Number.isFinite(r2) || r2 === 0) throw new Error("目标到灯具的距离无效");
      const side = lamp.cy * dx - lamp.sy * dy;
      const forwardH = lamp.sy * dx + lamp.cy * dy;
      const forward = lamp.cp * forwardH + lamp.sp * dz;
      const up = lamp.cp * dz - lamp.sp * forwardH;
      const cd = lamp.grid.candela(Math.atan2(side, forward) / rad, Math.atan2(up, Math.hypot(side, forward)) / rad);
      return {dx, dy, dz, r2, cd};
    }
    // 260114 treats an out-of-grid lamp as zero while bounded projections
    // require both lamp directions to be measured.
    function lux(x, y, z, projection = "radial", outsideZero = false) {
      let total = 0;
      for (const lamp of lamps) {
        const {dx, dy, dz, r2, cd} = lampRay(lamp, x, y, z);
        if (cd === null) {
          if (outsideZero) continue;
          return null;
        }
        let factor = 1;
        if (projection === "vertical") factor = Math.max(0, dy / Math.sqrt(r2));
        if (projection === "horizontal") factor = Math.max(0, -dz / Math.sqrt(r2));
        // Unit vector in vehicle coordinates, pointing into the fixed photometer plane.
        if (Array.isArray(projection)) {
          const [nx, ny, nz] = projection;
          factor = Math.max(0, (dx * nx + dy * ny + dz * nz) / Math.sqrt(r2));
        }
        total += cd / r2 * factor;
      }
      return total;
    }
    return {lux, highBeamIntensity(x, y, z) {
      // Evaluate each lamp in its own direction before adding candela.
      // Retain 260114's out-of-grid zero convention.
      return lamps.reduce((total, lamp) => total + (lampRay(lamp, x, y, z).cd ?? 0), 0);
    }};
  }

  function summarize(samples, source) {
    const valid = samples.every(s => s.value_m !== null);
    const result = {status: valid ? "ok" : "not_evaluated", value_m: valid ? average(samples.map(s => s.value_m)) : null,
      reason: valid ? "" : "部分必需测量无有效结果，见 samples", source, samples};
    if (samples[0].refinement) {
      const checks = samples.map(s => s.refinement);
      const mean = k => checks.every(c => c[k] != null) ? average(checks.map(c => c[k])) : null;
      const shared = k => checks.every(c => c[k] === checks[0][k]) ? checks[0][k] : null;
      const a = mean("coarse_value_m"), b = mean("fine_value_m");
      result.refinement = {coarse_step_m: shared("coarse_step_m"), fine_step_m: shared("fine_step_m"),
        coarse_candidate_m: a, fine_candidate_m: b, abs_delta_m: a === null || b === null ? null : Math.abs(a-b),
        verified_samples: samples.filter(s => s.value_m !== null).length, required_samples: samples.length,
        engineering_tolerance_m: tolerance};
    }
    return result;
  }

  function ray260114(measure, threshold, start, stop, coarseStep) {
    const passes = [];
    let edge;
    for (const step of [coarseStep, 1, 0.1]) {
      let cursor = start;
      edge = stop;
      for (; cursor < stop; cursor += step) {
        const lux = measure(cursor);
        if (lux === null) return {value_m: null, reason: "扫描点缺少照度读数", missing_at_m: cursor, passes};
        if (lux < threshold) {
          edge = cursor - step;
          break;
        }
      }
      passes.push({start_m: start, stop_m: stop, step_m: step, result_m: edge,
        first_sample_below_threshold: cursor === start && start < stop});
      start = edge - step;
    }
    return {value_m: edge, passes};
  }

  function lowBeam260114(field, {legacyNegativeWidths = false} = {}) {
    const rows = {};
    const stops = [233.30, 269.22, 126.48];
    lines.forEach(([key, offsets, z, curve], index) => {
      const samples = [];
      for (const offset of offsets) {
        const x0 = curve ? offset * curveCos : offset;
        for (const level of levels) {
          const ray = ray260114(y => field(x0 + (curve ? curveSlope * y : 0), y, z), level, 50, stops[index], 15);
          samples.push({line_offset_m: offset, x_at_y0_m: x0, angle_right_deg: curve ? 5 : 0,
            z_m: z, threshold_lx: level, ...ray});
        }
      }
      rows[key] = summarize(samples, "S.5.2.1." + (index + 1) + " / CNCAP 260114");
    });
    widths.forEach(([key, origin, distances, z], i) => {
      const samples = distances.map(y => {
        const left = ray260114(t => field(origin - t, y, z), 3, -5, 250, 5);
        const right = ray260114(t => field(origin + t, y, z), 3, -5, 250, 5);
        const sample = {x_origin_m: origin, y_m: y, z_m: z, threshold_lx: 3, left_ray: left, right_ray: right, value_m: null};
        if (left.value_m === null || right.value_m === null) sample.reason = "横向扫描点缺少照度读数";
        else {
          sample.edges_m = [origin - left.value_m, origin + right.value_m];
          sample.raw_width_m = left.value_m + right.value_m;
          if (sample.raw_width_m >= 0 || legacyNegativeWidths) sample.value_m = sample.raw_width_m;
          else sample.reason = "260114 扫描返回负宽度，两侧边界未构成有效亮区";
        }
        return sample;
      });
      rows[key] = summarize(samples, "S.5.2.1." + (i + 4) + " / CNCAP 260114");
    });
    return rows;
  }

  function highBeam(pair) {
    const rows = {};
    const points = [[0, 100, 0.75], [-20, 100, 0.75], [0, 100, 9.75], [20, 100, 0.75], [0, 100, -1.25]];
    points.forEach((point, i) => {
      const cd = pair.highBeamIntensity(...point);
      rows["point" + (i + 1)] = summarize([{position_m: point, intensity_cd: cd, threshold_lx: 3,
        value_m: Math.sqrt(cd / 3)}], "S.5.2.2.1 / 图 S.9 / 公式 6");
    });
    return rows;
  }

  function positions(stop, step) {
    if (!Number.isFinite(stop) || !Number.isFinite(step) || step <= 0 || stop <= 0)
      throw new Error("扫描距离与步长必须是正的有限数");
    const count = Math.ceil(stop / step);
    if (!Number.isFinite(count) || count <= 0 || count > maxSegments) throw new Error("扫描段数超出允许范围");
    return Array.from({length: count + 1}, (_, i) => stop * (i / count));
  }

  function observe(grid, values) {
    let a = 0, b = grid.length - 1;
    while (a <= b && values[a] === null) ++a;
    if (a > b) return {reason: "整条采样线缺少配光数据"};
    while (values[b] === null) --b;
    const meta = {coverage_m: [grid[a], grid[b]], missing_before: a > 0, missing_after: b < grid.length - 1};
    for (let i = a; i <= b; ++i) {
      if (values[i] === null) return {...meta, reason: "有效采样范围内存在配光数据缺口"};
    }
    return {...meta, grid, values, a, b};
  }

  function refine(grid, values, measure) {
    const fine = new Array(2 * grid.length - 1);
    const readings = new Array(fine.length);
    for (let i = 0; i < grid.length - 1; ++i) {
      const mid = (grid[i] + grid[i + 1]) / 2;
      fine[2 * i] = grid[i];
      readings[2 * i] = values[i];
      fine[2 * i + 1] = mid;
      readings[2 * i + 1] = measure(mid);
    }
    fine[fine.length - 1] = grid[grid.length - 1];
    readings[fine.length - 1] = values[values.length - 1];
    return [fine, readings];
  }

  function verify(coarse, fine, step, longitudinal = false) {
    const a = coarse.value_m, b = fine.value_m;
    const delta = a === null || b === null ? null : Math.abs(b - a);
    const edgeDelta = coarse.edges_m && fine.edges_m ?
      Math.max(...coarse.edges_m.map((x, i) => Math.abs(x - fine.edges_m[i]))) : null;
    const check = {coarse_step_m: step, fine_step_m: step / 2, coarse_value_m: a, fine_value_m: b,
      abs_delta_m: delta, coarse_crossings: coarse.crossings ?? null, fine_crossings: fine.crossings ?? null,
      max_edge_delta_m: edgeDelta, engineering_tolerance_m: tolerance};
    if (coarse.reason) check.coarse_reason = coarse.reason;
    if (fine.reason) check.fine_reason = fine.reason;
    const sample = {...fine, refinement: check};
    let reason;
    if ((a === null) !== (b === null)) reason = "半步长复核时交点可用性改变";
    else if (!longitudinal && coarse.selection !== fine.selection) reason = "加密前后选定亮区的依据发生改变";
    else if (Math.max(delta ?? 0, edgeDelta ?? 0) > tolerance + 1e-10) reason = "半步长复核差异超过工程容差 0.05 m";
    if (reason) return {...sample, value_m: null, reason};
    if (coarse.crossings !== fine.crossings && b !== null)
      check.note = longitudinal ? "沿线交点数改变，仅最远下降交点的位置通过半步长复核" : "横线交点数改变，选定亮区的两侧边界和宽度通过复核";
    return sample;
  }

  function edgePosition(grid, values, i, level) {
    return grid[i] + (grid[i + 1] - grid[i]) * (level - values[i]) / (values[i + 1] - values[i]);
  }

  function longitudinal(observed, level) {
    const {grid, values, a, b, ...meta} = observed;
    const sample = {...meta, threshold_lx: level, value_m: null};
    if (meta.reason) return sample;
    if (meta.missing_after || values[b] >= level)
      return {...sample, reason: "远端缺测或仍达到阈值，无法确定最远交点"};
    let exits = 0;
    sample.crossings = 0;
    for (let i = a; i < b; ++i) {
      if ((values[i] >= level) === (values[i + 1] >= level)) continue;
      ++sample.crossings;
      if (values[i] >= level) {
        ++exits;
        sample.value_m = edgePosition(grid, values, i, level);
      }
    }
    if (exits === 0) sample.reason = "扫描范围内未包围该等照度线交点";
    else sample.falling_crossings = exits;
    return sample;
  }

  function coveredPeak(observed) {
    if (observed.reason || observed.missing_after || observed.a >= observed.b) return null;
    let peak = 0;
    for (let i = observed.a; i <= observed.b; i++) peak = Math.max(peak, observed.values[i]);
    return peak;
  }

  function distanceRows(field, grid, offsets, height, curve, clause, estimateUnreached = false) {
    const samples = [];
    for (const offset of offsets) {
      const x0 = curve ? offset / curveCos : offset;
      const measure = y => field(x0 + (curve ? curveSlope * y : 0), y, height);
      const values = grid.map(measure);
      const coarse = observe(grid, values);
      const fine = observe(...refine(grid, values, measure));
      const coarsePeak = estimateUnreached ? coveredPeak(coarse) : null;
      const finePeak = estimateUnreached ? coveredPeak(fine) : null;
      for (const level of levels) {
        const sample = verify(longitudinal(coarse, level), longitudinal(fine, level), grid[1] - grid[0], true);
        if (coarsePeak !== null && finePeak !== null && coarsePeak < level && finePeak < level) {
          sample.estimated_value_m = 0;
          sample.peak_lx = Math.max(coarsePeak, finePeak);
          sample.estimate_reason = "粗、细两次扫描在连续有效配光范围内均未达到阈值，工程估算按 0 m 计入。";
        }
        samples.push({line_offset_m: offset, angle_right_deg: curve ? 5 : 0, z_m: height, ...sample});
      }
    }
    const row = summarize(samples, clause);
    if (estimateUnreached && row.value_m === null) {
      const distances = samples.map(s => s.value_m ?? s.estimated_value_m);
      row.estimated_value_m = distances.every(Number.isFinite) ? average(distances) : null;
      row.zero_filled_samples = samples.filter(s => s.estimated_value_m === 0).length;
    }
    return row;
  }

  function width(observed, level = 3) {
    const {grid, values, a, b, ...meta} = observed;
    const sample = {...meta, threshold_lx: level, value_m: null};
    if (meta.reason) return sample;
    const edges = [];
    for (let i = a; i < b; ++i)
      if ((values[i] >= level) !== (values[i + 1] >= level)) edges.push(edgePosition(grid, values, i, level));
    sample.crossings = edges.length;
    if (values[a] >= level) edges.unshift(null);
    if (values[b] >= level) edges.push(null);
    const intervals = [];
    for (let i = 0; i < edges.length; i += 2) intervals.push([edges[i], edges[i + 1]]);
    sample.candidate_intervals_m = intervals;
    const center = intervals.find(([left, right]) => left !== null && right !== null && left <= 0 && right >= 0);
    if (center) return {...sample, selection: "含车辆中心线的连续亮区", edges_m: center, value_m: center[1] - center[0]};
    if (intervals.some(bounds => bounds.includes(null)))
      return {...sample, reason: `横向有效范围未包围 ${level} lx 光型的两侧边界，且无独立闭合的中心亮区`};
    if (intervals.length === 1 && !meta.missing_before && !meta.missing_after) {
      const [left, right] = intervals[0];
      return {...sample, selection: "完整横线上唯一闭合亮区", edges_m: intervals[0], value_m: right - left};
    }
    return {...sample, reason: "无中心线连续亮区，且未能在完整测线上确定唯一闭合亮区"};
  }

  function widthScan(grid, measure) {
    if (2 * (grid.length - 1) > maxSegments) throw new Error("横向宽度复核超过 200000 段");
    let values = grid.map(measure);
    let coarse = width(observe(grid, values));
    const initialStep = grid[1] - grid[0];
    let step = initialStep;
    const history = [];
    let sample;
    for (;;) {
      [grid, values] = refine(grid, values, measure);
      const fine = width(observe(grid, values));
      sample = verify(coarse, fine, step);
      history.push({step_m: step / 2, crossings: fine.crossings ?? null, edges_m: fine.edges_m ?? null,
        value_m: fine.value_m, reason: sample.reason ?? null});
      if (step / 2 <= 0.005 + 1e-10 && (sample.value_m !== null || (coarse.value_m === null && fine.value_m === null))) break;
      if (2 * (grid.length - 1) > maxSegments) {
        sample.value_m = null;
        sample.reason = "达到横向采样上限，3 lx 宽度仍未通过复核";
        break;
      }
      coarse = fine;
      step /= 2;
    }
    Object.assign(sample.refinement, {initial_step_m: initialStep, target_step_m: 0.005, history});
    return sample;
  }

  function lowBeam(pair, options = {}) {
    const {projection = "radial", step_m = 0.25, max_distance_m = 350, half_width_m = 80} = options;
    if (projection === "radial") return lowBeam260114((x, y, z) => pair.lux(x, y, z, "radial", true), options);
    if (!["vertical", "horizontal"].includes(projection)) throw new Error("未知投影：" + projection);
    const field = (x, y, z) => pair.lux(x, y, z, projection);
    const yGrid = positions(max_distance_m, step_m);
    const half = positions(half_width_m, step_m);
    const xGrid = half.slice(1).reverse().map(x => -x).concat(half);
    const rows = {};
    lines.forEach(([key, offsets, height, curve], i) => {
      rows[key] = distanceRows(field, yGrid, offsets, height, curve, "S.5.2.1." + (i + 1));
    });
    widths.forEach(([key, , distances, height], i) => {
      const samples = distances.map(y => ({y_m: y, z_m: height,
        ...widthScan(xGrid, x => field(x, y, height))}));
      rows[key] = summarize(samples, "S.5.2.1." + (i + 4));
    });
    return rows;
  }

  function adbScene(pair, options = {}) {
    const {projection = "radial", projection_1_5m = projection, step_m = 0.25, max_distance_m = 350} = options;
    if (!["radial", "vertical", "horizontal"].includes(projection) || !["radial", "vertical"].includes(projection_1_5m))
      throw new Error("ADB 投影无效，高层需选径向或垂直投影");
    const grid = positions(max_distance_m, step_m);
    const rows = {};
    for (const [key, offsets, height, curve] of lines) {
      for (const [id, z, proj] of [[key, height, projection], [key + "_1_5m", 1.5, projection_1_5m]]) {
        rows[id] = distanceRows((x, y, h) => pair.lux(x, y, h, proj), grid, offsets, z, curve,
          "S.5.2.3.1", id === key);
      }
    }
    return rows;
  }

  // 2024 Fig. 3-68 and 2027 Fig. S.11 share the same 50 m screen.
  // Rows run top to bottom and columns run from vehicle left to right.
  function glareFluxGrids(pair, adb, includeWeight1) {
    const weights = adb ? [[0.2], [0.5], [1], [1], [0.5]] : [
      [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2], [0.2, 0.2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.2],
      [0.2, 0.2, 0.5, 1, 1, 1, 0.5, 0.2], [0.2, 0.2, 0.5, 1, 1, 1, 0.5, 0.2],
      [0.2, 0.2, 0.5, 0.5, 0.5, 0.5, 0.5, 0.2]
    ];
    const [xmin, xmax] = adb ? [-4.2, -1.75] : [-7.9, 1.3];
    const w = (xmax - xmin) / weights[0].length;
    const h = (1.62 - 0.93) / 5;
    function verticalLux(x, z) {
      const lux = pair.lux(x, 50, z, "vertical");
      if (!Number.isFinite(lux) || lux < 0) throw new RangeError("眩光积分区域超出有效配光范围");
      return lux;
    }
    // A clipped IES can cover all interior midpoints but miss a strip at
    // the edge. Check the outline as well for the 2024 estimate.
    if (includeWeight1) {
      for (let i = 0; i <= weights[0].length * 16; ++i) {
        const x = xmin + w * i / 16;
        verticalLux(x, 0.93);
        verticalLux(x, 1.62);
      }
      for (let j = 1; j < weights.length * 16; ++j) {
        const z = 1.62 - h * j / 16;
        verticalLux(xmin, z);
        verticalLux(xmax, z);
      }
    }
    function integrate(n) {
      let sum = 0;
      const weight1Cells = [];
      weights.forEach((row, j) => row.forEach((weight, i) => {
        let cellSum = 0;
        const weight1 = includeWeight1 && weight === 1;
        for (let iz = 0; iz < n; ++iz) {
          const z = 1.62 - h * (j + (iz + 0.5) / n);
          for (let ix = 0; ix < n; ++ix) {
            const x = xmin + w * (i + (ix + 0.5) / n);
            const lux = verticalLux(x, z);
            sum += weight * lux;
            if (weight1) cellSum += lux;
          }
        }
        if (weight1) weight1Cells.push({row: j + 1, column: i + 1, flux_lm: cellSum * w * h / n ** 2});
      }));
      return {flux: sum * w * h / n ** 2, weight1Cells};
    }
    return [integrate(8), integrate(16)];
  }

  function weightedFlux(pair, adb = false) {
    const [coarse, fine] = glareFluxGrids(pair, adb, false);
    return {flux_lm: fine.flux, grid_delta_lm: Math.abs(fine.flux - coarse.flux),
      grid: "16 × 16 samples per weight cell", source: "S.5.2.4.4 / Fig S.11"};
  }

  function weightedFlux2024(pair, adb = false) {
    const [coarse, fine] = glareFluxGrids(pair, adb, true);
    const weight1Cells = fine.weight1Cells.map((cell, i) => ({
      ...cell, grid_delta_lm: Math.abs(cell.flux_lm - coarse.weight1Cells[i].flux_lm)
    }));
    const sumFlux = cells => cells.reduce((sum, cell) => sum + cell.flux_lm, 0);
    const weight1Total = sumFlux(weight1Cells);
    return {flux_lm: fine.flux, grid_delta_lm: Math.abs(fine.flux - coarse.flux),
      weight1_cells: weight1Cells, weight1_total_lm: weight1Total,
      weight1_total_delta_lm: Math.abs(weight1Total - sumFlux(coarse.weight1Cells)),
      grid: "各权重格内 8 × 8 与 16 × 16 中点积分", source: "3.2.2.2.4.4 / 图 3-68"};
  }

  return {parseIES, makePair, lowBeam, lowBeam260114, highBeam, adbScene, weightedFlux, weightedFlux2024,
    contours: {positions, observe, refine, verify, longitudinal, width}};
})();
