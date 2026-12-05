import "./optics.js";
import {measureCheryWidth} from "./oem-chery.js";

const contours = globalThis.CNCAPOptics.contours;
const sides = ["total", "left", "right", "min_of_sides"];
const radians = Math.PI / 180;

function setting(settings, name) {
  const value = settings[name];
  if (value === undefined || value === null || value === "") throw new Error("请补充测量参数 " + name);
  return value;
}

function coordinate(value, settings) {
  const n = typeof value === "string" ? setting(settings, value) : value;
  if (!Number.isFinite(n)) throw new Error("测量坐标应为有限数值，单位 m");
  return n;
}

function interval(min, max, step) {
  return contours.positions(max - min, step).map(d => min + d);
}

function sampleLine(grid, read, evaluate, alongRoad) {
  const values = grid.map(read);
  const coarse = evaluate(contours.observe(grid, values));
  const fine = evaluate(contours.observe(...contours.refine(grid, values, read)));
  const result = contours.verify(coarse, fine, grid[1] - grid[0], alongRoad);
  if (result.value_m === null) throw new Error(result.reason || "测线没有可确认的等照度交点");
  return result.value_m;
}

function widthAt(lux, y, z, level, side, settings) {
  const half = contours.positions(settings.half_width_m ?? 80, settings.step_m ?? 0.25);
  const grid = half.slice(1).reverse().map(x => -x).concat(half);
  if (!sides.includes(side)) throw new Error("请确定宽度采用总宽、左宽、右宽或左右较小值");
  return sampleLine(grid, x => lux(x, y, z), observed => {
    const sample = contours.width(observed, level);
    if (sample.value_m === null || side === "total") return sample;
    const [left, right] = sample.edges_m;
    if (left > 0 || right < 0) return {...sample, value_m: null, reason: "光型未跨越车辆中心线，无法确定单侧宽度"};
    return {...sample, value_m: {left: -left, right, min_of_sides: Math.min(-left, right)}[side]};
  }, false);
}

// Bilinear candela within each measured angular cell, integrated against cos(v) dh dv.
function partialFlux(grid, h, v) {
  if (!grid) throw new Error("缺少所选侧的 IES 文件");
  function angles(axis, [lo, hi]) {
    if (!(axis[0] <= lo && lo < hi && hi <= axis[axis.length - 1])) throw new Error("单灯 IES 未覆盖完整积分角域");
    return [lo, ...axis.filter(a => a > lo && a < hi), hi];
  }
  const hs = angles(grid.horizontal, h), vs = angles(grid.vertical, v);
  const weights = vs.slice(1).map((v1, i) => {
    const a = vs[i] * radians, b = v1 * radians;
    const avgCos = 2 * Math.sin((a+b)/2) * Math.sin((b-a)/2) / (b-a);
    return [avgCos - Math.sin(a), Math.sin(b) - avgCos];
  });
  function strip(hAngle) {
    let lo = grid.candela(hAngle, vs[0]), sum = 0;
    for (let i = 0; i < weights.length; i++) {
      const hi = grid.candela(hAngle, vs[i+1]);
      if (!Number.isFinite(lo) || !Number.isFinite(hi)) throw new Error("角域内光强数据不完整");
      sum += weights[i][0]*lo + weights[i][1]*hi;
      lo = hi;
    }
    return sum;
  }
  let total = 0, left = strip(hs[0]);
  for (let j = 1; j < hs.length; j++) {
    const right = strip(hs[j]);
    total += (hs[j] - hs[j-1]) * radians * (left + right) / 2;
    left = right;
  }
  return total;
}

// Both extrema refer to one bounded illuminated region in the confirmed search rectangle.
function areaExtrema(lux, z, level, roi, step) {
  if (!Array.isArray(roi) || roi.length !== 4 || !roi.every(Number.isFinite))
    throw new Error("请确认二维搜索区 [x 最小, x 最大, y 最近, y 最远]（m）");
  const [x0, x1, y0, y1] = roi;
  if (!(x0 < x1 && 0 <= y0 && y0 < y1 && Number.isFinite(step) && step > 0))
    throw new Error("二维搜索范围或步长无效");
  if ((Math.ceil((x1-x0)/step)+1) * (Math.ceil((y1-y0)/step)+1) > 400000)
    throw new Error("二维搜索超过 40 万点，请调整搜索区或步长");
  const xs = interval(x0, x1, step), ys = interval(y0, y1, step);
  let previous = null, regionEnded = false, widest = 0, farthest = null;
  const edge = (a, b, first, second) => a + (b-a)*(level-first)/(second-first);
  for (let j = 0; j < ys.length; j++) {
    const y = ys[j], row = xs.map(x => lux(x, y, z));
    if (!row.every(Number.isFinite)) throw new Error("二维搜索区存在 IES 缺测方向");
    const reaches = row.some(lx => lx >= level);
    if (row[0] >= level || row[row.length-1] >= level || ((j === 0 && y0 > 0 || j === ys.length-1) && reaches))
      throw new Error("等照度线触及搜索边界，请扩大或调整二维搜索区");
    const edges = [];
    for (let i = 1; i < xs.length; i++) {
      if ((row[i-1] >= level) !== (row[i] >= level)) edges.push(edge(xs[i-1], xs[i], row[i-1], row[i]));
    }
    if (edges.length > 2 || (regionEnded && reaches))
      throw new Error("二维区域出现分离亮区，请确认企标取值口径");
    if (edges.length === 2) widest = Math.max(widest, edges[1] - edges[0]);
    else if (widest > 0) regionEnded = true;
    if (previous) {
      for (let i = 0; i < xs.length; i++) {
        if (previous[i] >= level && row[i] < level) {
          farthest = Math.max(farthest ?? y0, edge(ys[j-1], y, previous[i], row[i]));
        }
      }
    }
    previous = row;
  }
  if (widest === 0 || farthest === null) throw new Error("二维搜索区未包围指定等照度线");
  return {max_width: widest, max_distance: farthest};
}

export function measureOem(rule, context, settings = {}) {
  const {operation, parameters: p} = rule;
  if (operation === "manual") throw new Error(p.reason);
  if (operation === "flux") {
    const lamp = setting(settings, "flux_lamp");
    if (!["left", "right"].includes(lamp)) throw new Error("请选择用于光通量积分的左灯或右灯");
    return partialFlux(context.grids?.[lamp], p.h, p.v);
  }
  if (!context.pair) throw new Error("请分配该灯型的左右 IES 文件");
  const projection = settings.projection || "radial";
  if (!["radial", "horizontal", "vertical"].includes(projection)) throw new Error("请选择有效的照度投影");
  const lux = (x, y, z) => context.pair.lux(x, y, z, projection);
  const z = coordinate(p.z ?? "plane_z_m", settings);
  if (p.confirm_unit && settings.foton_point_unit !== "lx") throw new Error("请确认福田点值的原表单位为 lx");
  if (operation === "workbook_width") return measureCheryWidth(lux, p, z, settings);
  if (operation === "point" || operation === "distance" || operation === "line_peak") {
    const x = coordinate(p.x, settings);
    if (operation === "point") {
      const value = lux(x, p.y, z);
      if (!Number.isFinite(value)) throw new Error("测点超出 IES 有效角域");
      return value;
    }
    const step = settings.step_m ?? 0.25;
    if (operation === "line_peak") {
      const grid = interval(p.y_min, p.y_max, step/2);
      let peak = 0;
      for (const y of grid) {
        const value = lux(x, y, z);
        if (!Number.isFinite(value)) throw new Error("峰值搜索区间存在 IES 缺测方向");
        peak = Math.max(peak, value);
      }
      return peak;
    }
    const grid = interval(0.001, settings.max_distance_m ?? 350, step);
    return sampleLine(grid, y => lux(x, y, z), observed => contours.longitudinal(observed, p.lux), true);
  }
  if (operation === "width" || operation === "mean_width") {
    const side = sides.includes(p.side) ? p.side : setting(settings, p.side);
    const stations = operation === "width" ? [p.y] : p.ys;
    return stations.reduce((sum, y) => sum + widthAt(lux, y, z, p.lux, side, settings), 0) / stations.length;
  }
  if (operation === "max_distance" || operation === "max_width") {
    const roi = setting(settings, "roi_m"), step = settings.area_step_m ?? 1;
    const key = JSON.stringify([rule.beam, projection, z, p.lux, roi, step]);
    let cached = context.areaCache?.get(key);
    if (!cached) {
      cached = [step, step/2].map(spacing => areaExtrema(lux, z, p.lux, roi, spacing));
      context.areaCache?.set(key, cached);
    }
    if (Math.abs(cached[0][operation] - cached[1][operation]) > 0.05)
      throw new Error("二维极值半步长复核差异超过 0.05 m，请减小扫描步长");
    return cached[1][operation];
  }
  throw new Error("尚未定义该项的 IES 测量方式：" + operation);
}
