// The target columns are lamp configurations; they are not successive grades.
export function selectCheryTargets(rule, variant) {
  if (!rule.variant_targets) return {targets: rule.targets, reason: null};
  const match = /^(halogen|led_[abc])_(base|aux)$/.exec(variant || '');
  const column = match && rule.variant_targets[match[1]];
  if (!column) return {targets: [], reason: '请选择汇总表中的光源档位及辅助照明状态。'};
  const limit = Object.hasOwn(column, 'limit') ? column.limit : column[match[2]];
  if (!Number.isFinite(limit)) {
    return {targets: [], reason: '汇总表 ' + column.cell + ' 仅列出卤素无辅助照明的值，有辅助照明的限值待确认。'};
  }
  return {targets: [{tier: 'limit', op: '>=', limit, cell: column.cell}], reason: null};
}

// Find the two edges of the lit interval at one station. Outside the IES
// field of view only a closed, observed interval can supply a width.
function widthAt(sample, lo, hi, segments, level) {
  let previous = null, left = null, right = null;
  let started = false, ended = false, clipped = false;
  for (let i = 0; i <= segments; i++) {
    const position = lo + (hi - lo) * i / segments;
    const lux = sample(position);
    if (!Number.isFinite(lux)) {
      clipped = true;
      if (started) ended = true;
      continue;
    }
    if (ended) throw new Error('宽度测线的有效配光范围内有缺口。');
    if (!started && lux >= level) throw new Error('等照度线的起始边界超出配光或扫描范围。');
    if (started && (lux >= level) !== (previous.lux >= level)) {
      const edge = previous.position + (position - previous.position) * (level - previous.lux) / (lux - previous.lux);
      if (lux >= level) {
        if (left !== null) throw new Error('测线上存在分离亮区，需按企标坐标图核对宽度。');
        left = edge;
      } else {
        right = edge;
      }
    }
    started = true;
    previous = {lux, position};
  }
  if (right !== null) return right - left;
  if (!started || clipped || left !== null) throw new Error('有效配光未包围宽度测线的两侧边界。');
  return 0; // Fully observed dark station within a band of stations.
}

export function measureCheryWidth(lux, parameters, z, geometry = {}) {
  const axis = geometry.chery_width_axis;
  if (!['forward', 'left', 'right'].includes(axis)) {
    throw new Error('需确认原表“横向距离”对应的路照坐标方向，或录入实测宽度。');
  }
  const forward = axis === 'forward';
  const halfWidth = geometry.half_width_m ?? 80;
  const lo = forward ? -halfWidth : 0;
  const hi = forward ? halfWidth : (geometry.max_distance_m ?? 350);
  const [start, stop = start] = parameters.stations_m;
  const step = geometry.step_m ?? 0.25;
  const stationStep = geometry.area_step_m ?? 1;
  if (![lo, hi, start, stop, step, stationStep].every(Number.isFinite) ||
      hi <= lo || stop < start || stationStep <= 0 || step <= 0) throw new Error('宽度扫描范围或步长无效。');
  const along = Math.ceil((hi - lo) / step);
  const across = Math.ceil((stop - start) / stationStep);
  if ((2 * along + 1) * (2 * across + 1) > 400000) throw new Error('宽度扫描超过 40 万点，请核对范围及步长。');
  function scan(refinement) {
    const count = across * refinement;
    let widest = 0;
    for (let j = 0; j <= count; j++) {
      const station = count ? start + (stop - start) * j / count : start;
      const sample = forward ? x => lux(x, station, z) : y => lux(axis === 'right' ? station : -station, y, z);
      widest = Math.max(widest, widthAt(sample, lo, hi, along * refinement, parameters.lux));
    }
    return widest;
  }
  const coarse = scan(1), fine = scan(2);
  if (fine === 0) throw new Error('指定区间内未测得阈值等照度线宽度。');
  if (Math.abs(coarse - fine) > 0.05) throw new Error('宽度用半步长复核时相差超过 0.05 m。');
  return fine;
}
