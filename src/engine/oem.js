import base from './oem-base.json';
import chery from './oem-chery.json';
import jac from './oem-jac.json';
import road from './oem-dongliu.json';
import {selectCheryTargets} from './oem-chery.js';
import {measureOem} from './oem-optics.js';

const brands = {...base, chery_passenger: chery.chery_passenger, jac, chery_vave: chery.chery_vave, ...road};
const workbook = '车企企标汇总.xlsx';
const sha256 = '8558e4cfdab39f96d8a993ca30cb3ddc16284245211c432001e945ba6748c9fb';
const geometryKeys = new Set(['plane_z_m', 'lane_center_x_m', 'right_lane_line_x_m', 'left_lane_line_x_m',
  'outer_left_lane_line_x_m', 'outer_right_lane_line_x_m', 'flux_lamp', 'foton_point_unit',
  'w5_side','w7_side','w10_side','w20_side','w40_side','w60_side','w100_side','chery_width_axis','roi_m','area_step_m']);
const sides = ['left','right'];
const widthSides = [...sides,'total','min_of_sides'];

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function validateProfile(brand, data) {
  if (!Object.hasOwn(brands,brand) || !record(data)) throw Error('无效的企业评价配置');
  const {values = {}, geometry = {}, variant} = data;
  if (Object.keys(data).some(key => !['values','geometry','variant'].includes(key)) ||
      !record(values) || !record(geometry)) throw Error('企业输入应包含实测值、测量条件或档位');
  const profile = brands[brand];
  if (variant && !Object.hasOwn(profile.variants ?? {}, variant)) throw Error('未知的光源与辅助照明档位');
  const ids = new Set(profile.items.map(rule => rule.id));
  for (const [id,value] of Object.entries(values)) {
    if (!ids.has(id) || (value != null && !(Number.isFinite(value) && value >= 0))) throw Error('无效的企标测量值：' + id);
  }
  for (const [key,v] of Object.entries(geometry)) {
    if (!geometryKeys.has(key)) throw Error('未知的企标条件：' + key);
    if (v == null) continue;
    if (key === 'roi_m') {
      if (!Array.isArray(v) || v.length !== 4 || !v.every(n => n === null || Number.isFinite(n))) throw Error('二维搜索范围需要四个坐标');
      continue;
    }
    const options = key.endsWith('_side') ? widthSides :
      {flux_lamp:sides, foton_point_unit:['lx'], chery_width_axis:['forward','left','right']}[key];
    if (options ? !options.includes(v) : !Number.isFinite(v)) throw Error('企标条件无效：' + key);
    if ((key === 'area_step_m' && (v < .05 || v > 5)) || (key === 'plane_z_m' && v < 0))
      throw Error('企标计算范围无效：' + key);
  }
}

function assess(value, targets, gradeOrder) {
  const assessments = targets.map(goal => {
    const margin = value == null ? null : goal.op === '<=' ? goal.limit-value : value-goal.limit;
    return {...goal, margin, passed: margin == null ? null : margin >= 0};
  });
  let status, grade = null;
  if (value == null) status = 'not_evaluated';
  else if (!targets.length) status = 'measured_only';
  else if (targets[0].tier.startsWith('grade_')) {
    const grades = assessments.filter(a => a.passed).map(a => Number(a.tier.slice(6)));
    if (grades.length) grade = (gradeOrder === 'higher_is_better' ? Math.max : Math.min)(...grades);
    status = grade == null ? 'fail' : 'graded';
  } else if (!assessments[0].passed) status = 'fail';
  else status = assessments.every(a => a.passed) ? 'pass' : 'must_only';
  return {assessments, status, grade};
}

export function calculate(config, loadGrid) {
  const {brand, values = {}, geometry = {}, variant, photometry = {}} = config;
  validateProfile(brand, {values, geometry, variant});
  const profile = brands[brand];
  const settings = {...geometry};
  for (const key of ['step_m','max_distance_m','half_width_m','projection'])
    if (photometry[key] != null) settings[key] = photometry[key];
  if (settings.roi_m?.some(v => v == null)) delete settings.roi_m;
  const inputs = {}, contexts = {}, byId = new Map();
  for (const beam of ['low_beam','high_beam']) {
    const lamps = photometry[beam];
    if (!lamps || !loadGrid) continue;
    const grids = {}, specs = {};
    inputs[beam] = {};
    for (const side of sides) {
      const lamp = lamps[side];
      if (!lamp?.ies) continue;
      const grid = loadGrid(lamp.ies);
      if (!grid) throw Error('未载入配光文件：'+lamp.ies);
      grids[side] = grid;
      specs[side] = {...lamp, grid};
      inputs[beam][side] = {...lamp, file:grid.metadata()};
    }
    const pair = specs.left && specs.right ? globalThis.CNCAPOptics.makePair(specs.left,specs.right) : null;
    contexts[beam] = {pair, grids, areaCache:new Map()};
  }
  const items = profile.items.map(rule => {
    const {id, beam, parameters, operation} = rule;
    const selection = selectCheryTargets(rule,variant);
    let value = values[id] ?? null, reason = '', source = value == null ? null : '输入测量值';
    if (value == null) {
      if (operation === 'ratio') {
        const a = byId.get(parameters.numerator), b = byId.get(parameters.denominator);
        if (a?.value != null && b?.value > 0 && a.value_source === b.value_source && Number.isFinite(a.value/b.value)) {
          value = a.value/b.value;
          source = '由同工况测点计算';
        } else reason = '需同来源的两个照度值，且分母须大于零。';
      } else if (operation === 'manual') reason = parameters.reason;
      else if (!contexts[beam]?.pair && !(operation === 'flux' && contexts[beam])) reason = '请补充对应灯位 IES 或录入测量值。';
      else {
        try {
          value = measureOem(rule, contexts[beam], settings);
          if (!Number.isFinite(value)) throw Error('测点缺少有效照度或等照度线边界。');
          source = 'IES 工程估算';
        } catch (e) { value = null; reason = e.message; }
      }
    }
    const assessed = assess(value,selection.targets,profile.grade_order);
    if (selection.reason) {
      assessed.status = 'needs_condition';
      reason = [selection.reason,reason].filter(Boolean).join(' ');
    } else if (value != null && !selection.targets.length && operation === 'manual') reason = parameters.reason;
    const unit = parameters.confirm_unit && !settings.foton_point_unit ? '原表点值（未标单位）' : rule.unit;
    const item = {id, group:beam, label:rule.label, unit, value, value_source:source,
      ...assessed, clause:profile.sheet+'!'+rule.source, reason};
    byId.set(id,item);
    return item;
  });
  const summary = Object.fromEntries(['pass','graded','must_only','fail','measured_only','not_evaluated','needs_condition'].map(key => [key,0]));
  for (const row of items) summary[row.status]++;
  return {edition:'oem', brand, sheet:profile.sheet, project:config.project ?? '', variant:variant || null,
    basis:workbook+' · '+profile.sheet, source_sha256:sha256, items, summary, inputs, input_config:config,
    missing:items.filter(row => ['not_evaluated','needs_condition'].includes(row.status)).map(row => row.id), total:null};
}

globalThis.OEMLighting = {brands, calculate, validateProfile};
