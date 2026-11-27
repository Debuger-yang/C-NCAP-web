/* C-NCAP 2027 Appendix S. An interval selection is stored separately from a numeric reading. */
globalThis.CNCAP2027EvidenceBands = (() => {
  'use strict';

  const option = (value, label, contains) => ({value, label, contains});
  const absoluteDeviation = limit => [
    option('within_limit', '偏差绝对值 ≤ ' + limit + '%', n => Math.abs(n) <= limit),
    option('over_limit', '偏差绝对值 > ' + limit + '%', n => Math.abs(n) > limit)
  ];
  const vertical = absoluteDeviation(0.4);
  const horizontal = absoluteDeviation(1.0);
  const drift = [
    option('down_over', '下移超过 3.0 mrad', n => n < -3),
    option('within_limit', '−3.0 至 +2.0 mrad（含两端）', n => n >= -3 && n <= 2),
    option('up_over', '上移超过 2.0 mrad', n => n > 2)
  ];
  const sharpness = [
    option('within_limit', 'G ≤ 0.48', n => n >= 0 && n <= 0.48),
    option('over_limit', 'G > 0.48', n => n > 0.48)
  ];
  const activation = distance => [
    option('meets_distance', '激发距离 ≥ ' + distance + ' m', n => n >= distance),
    option('below_distance', '激发距离 < ' + distance + ' m', n => n >= 0 && n < distance),
    option('no_activation', '未激发')
  ];
  const response = [
    option('under_1_5s', '响应时间 < 1.5 s', n => n >= 0 && n < 1.5),
    option('at_least_1_5s', '响应时间 ≥ 1.5 s', n => n >= 1.5),
    option('no_response', '未响应')
  ];
  // S.3.3.5.1.1 assigns the sensor observations at one and two lanes
  // to successive categories, giving precise endpoints for table 8.
  const singleMask = [
    option('under_1_lane', '已遮蔽，宽度 < 1 个车道', n => n > 0 && n < 1),
    option('from_1_to_under_2_lanes', '1 ≤ 宽度 < 2 个车道', n => n >= 1 && n < 2),
    option('at_least_2_lanes', '宽度 ≥ 2 个车道', n => n >= 2),
    option('not_masked', '未有效遮蔽')
  ];
  const fields = new Map([
    ['activation_oncoming_m', activation(400)],
    ['activation_following_m', activation(100)],
    ['response_oncoming_s', response],
    ['response_following_s', response],
    ['single_mask_lanes', singleMask]
  ]);
  for (const side of ['left', 'right']) {
    fields.set('cutoff_vertical_' + side + '_pct', vertical);
    fields.set('cutoff_horizontal_' + side + '_pct', horizontal);
    fields.set('cutoff_drift_' + side + '_mrad', drift);
    fields.set('cutoff_sharpness_' + side, sharpness);
  }

  function forKey(key) {
    return fields.get(key)?.map(({value, label}) => ({value, label}));
  }

  function classify(key, reading) {
    const options = fields.get(key);
    if (typeof reading === 'string') return options?.find(item => item.value === reading)?.value;
    if (Number.isFinite(reading)) return options?.find(item => item.contains?.(reading))?.value;
    return undefined;
  }

  return {forKey, classify};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.CNCAP2027EvidenceBands;
