/* C-IASI April 2026 briefing, slide 30. Both illuminances are in lux. */
globalThis.CIASIGlare = (() => {
  // Return the observed excess in percent (25 means 25%). The score applies
  // the 100% cap separately so the report can retain the original observation.
  function fromSamples(pairs, completeCurve = true) {
    if (!Array.isArray(pairs) || typeof completeCurve !== 'boolean') {
      throw new Error('眩光计算需要实测照度与限值的对照表及完整性确认。');
    }
    let complete = completeCurve && pairs.length > 0;
    let maximum = 0;
    for (const [index, pair] of pairs.entries()) {
      const location = '眩光照度表第 ' + (index + 1) + ' 行';
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw new Error(location + '需要一组实测照度与限值照度（lx）。');
      }
      const [measured, limit] = pair;
      if (measured != null && (!Number.isFinite(measured) || measured < 0)) {
        throw new Error(location + '的实测照度必须为非负有限数值。');
      }
      if (limit != null && (!Number.isFinite(limit) || limit <= 0)) {
        throw new Error(location + '的限值照度必须为正的有限数值。');
      }
      if (measured == null || limit == null) {
        complete = false;
        continue;
      }
      const excess = (measured - limit) / limit * 100;
      if (!Number.isFinite(excess)) throw new Error(location + '的照度比值超出可计算范围。');
      maximum = Math.max(maximum, excess);
    }
    return complete ? maximum : null;
  }

  // April 2026 slide 30: pairs are accumulated exposure in metres and permitted lux.
  const straightOrLeft = [[0, 6], [5, 4], [20, 2], [45, 1], [110, 0.5]];
  const right = [[0, 10], [5, 8], [35, 4], [110, 1]];
  const curves = {straight: straightOrLeft, left_150: straightOrLeft, left_250: straightOrLeft,
    right_150: right, right_250: right};

  function interpolate(x, x0, y0, x1, y1) {
    return y0 + (y1 - y0) * ((x - x0) / (x1 - x0));
  }

  // Invert the exposure distribution. Each sloping road segment contributes part
  // of its length to each lux band it crosses. A constant-lux segment contributes
  // its entire length at that level. This also counts disjoint bright road sections.
  function exposureCurve(samples) {
    const levels = [...new Set(samples.map(point => point[1]))].sort((a, b) => b - a);
    const index = new Map(levels.map((level, i) => [level, i]));
    const band = new Float64Array(levels.length);
    const plateau = new Float64Array(levels.length);
    for (let i = 1; i < samples.length; i++) {
      const [s0, e0] = samples[i - 1], [s1, e1] = samples[i];
      const length = s1 - s0;
      if (e0 === e1) {
        plateau[index.get(e0)] += length;
        continue;
      }
      const hi = Math.max(e0, e1), lo = Math.min(e0, e1);
      const end = index.get(lo);
      for (let k = index.get(hi); k < end; k++) {
        band[k] += length * ((levels[k] - levels[k + 1]) / (hi - lo));
      }
    }
    let exposure = 0;
    const curve = [];
    for (let k = 0; k < levels.length; k++) {
      curve.push([exposure, levels[k]]);
      if (plateau[k] > 0) {
        exposure += plateau[k];
        curve.push([exposure, levels[k]]);
      }
      exposure += band[k];
    }
    return curve;
  }

  function exposureAtLux(curve, threshold) {
    if (curve[0][1] < threshold) return 0;
    for (let i = 1; i < curve.length; i++) {
      const [s1, e1] = curve[i];
      if (e1 < threshold) {
        const [s0, e0] = curve[i - 1];
        return interpolate(threshold, e0, s0, e1, s1);
      }
    }
    return curve[curve.length - 1][0];
  }

  function worstExcess(curve, limits) {
    let worst;
    function consider(distance, actual, limit) {
      const percent = (actual - limit) / limit * 100;
      if (!worst || percent > worst.excess_percent) {
        worst = {exposure_m: distance, actual_lx: actual, limit_lx: limit, excess_percent: percent};
      }
    }
    // Between vertices of both curves actual/limit is a ratio of two linear
    // functions with a positive denominator, so its maximum is at an endpoint.
    let knot = 0;
    for (let i = 0; i < curve.length; i++) {
      const [distance, actual] = curve[i];
      while (knot + 1 < limits.length && limits[knot + 1][0] <= distance) {
        const [boundary, limit] = limits[++knot];
        const [s0, e0] = curve[i - 1];
        consider(boundary, interpolate(boundary, s0, e0, distance, actual), limit);
      }
      const [d0, limit0] = limits[knot];
      const next = limits[knot + 1];
      const limit = next ? interpolate(distance, d0, limit0, next[0], next[1]) : limit0;
      consider(distance, actual, limit);
    }
    return worst;
  }

  // Single nominal P4 trajectory, 2023 near-region check & April 2026 lux limits.
  // Return the uncapped excess just as fromSamples does, except when only the
  // capped score can be established despite a near-region failure.
  function fromRoadTrace(scene, samples) {
    if (!Object.hasOwn(curves, scene)) throw new Error('未知的 C-IASI 眩光道路场景');
    const far = scene === 'straight' ? 220 : 120;
    const pending = reason => ({rho_percent: null, reason});
    if (!Array.isArray(samples) || samples.length < 3 || samples[0]?.[0] !== 5 ||
        samples[samples.length - 1]?.[0] !== far) {
      return pending('需要覆盖 5–' + far + ' m 的完整 P4 照度轨迹');
    }
    let previous = -Infinity, split = -1, nearMax = 0;
    for (let i = 0; i < samples.length; i++) {
      const point = samples[i];
      if (!Array.isArray(point) || point.length !== 2) return pending('P4 样本必须为距离和照度');
      const [distance, lux] = point;
      if (!Number.isFinite(distance) || distance <= previous) return pending('P4 样本距离必须严格递增');
      if (!Number.isFinite(lux) || lux < 0) return pending('P4 在 ' + distance + ' m 处缺少有效照度');
      if (distance <= 10) nearMax = Math.max(nearMax, lux);
      if (distance === 10) split = i;
      previous = distance;
    }
    if (split < 0) return pending('P4 照度轨迹缺少近段分界点 10 m');
    const curve = exposureCurve(samples.slice(split));
    const worst = worstExcess(curve, curves[scene]);
    if (!Number.isFinite(worst.excess_percent)) return pending('P4 照度的超限比例超出可计算范围');
    const farPercent = Math.max(0, worst.excess_percent);
    const details = {near_peak_lx: nearMax, near_limit_lx: 10, far_percent: farPercent,
      worst, exposure_1_lx_m: exposureAtLux(curve, 1), exposure_2_lx_m: exposureAtLux(curve, 2)};
    if (nearMax > 10 && farPercent < 100) {
      return {...details, ...pending('5–10 m 近段照度超过 10 lx，现有评分材料未明确该项与远段超限的合并扣分')};
    }
    if (nearMax > 10) {
      return {...details, rho_percent: 100, capped_only: true, note: '远段已达满扣，显示计分封顶值'};
    }
    return {...details, rho_percent: farPercent};
  }

  return {fromSamples, fromRoadTrace};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.CIASIGlare;
