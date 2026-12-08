/* Nominal static-lamp road simulation. Geometry: C-IASI HLT-C0 §3.13 and
 * Fig. 2. Coordinates in metres: x right, y forward, z up; origin below the
 * vehicle's front edge centre. No roll, dynamic aiming or suspension motion. */
globalThis.CIASIRoad = (() => {
  'use strict';

  const step = 0.05;
  // Lane clear width 3.50 m and markings 0.15 m wide. P1–P3 sit on
  // marking centrelines. P4 uses the specified offset from vehicle centre.
  const halfLane = (3.5 + 0.15) / 2;
  const sensors = {
    P1: {offset_right_m: halfLane, height_m: 0.25, near_m: 10},
    P2: {offset_right_m: -halfLane, height_m: 0.25, near_m: 10},
    P3: {offset_right_m: -3 * halfLane, height_m: 0.25, near_m: 15},
    P4: {offset_right_m: -3.2, height_m: 1.1, near_m: 5}
  };
  // Signed radius: positive for a right turn.
  const roads = {straight: 0, left_250: -250, right_250: 250, left_150: -150, right_150: 150};

  function loadPair(config, beam, getIES, inputs) {
    const specs = [];
    const files = {};
    for (const side of ['left', 'right']) {
      const lamp = config[side];
      if (typeof lamp?.ies !== 'string' || !lamp.ies.trim())
        throw new Error(beam + ' 需要完整的左右灯 IES。');
      const grid = getIES(lamp.ies);
      if (!grid) throw new Error('找不到 IES 文件 ' + lamp.ies);
      const {ies, x_m, y_m, z_m, yaw_deg = 0, pitch_deg = 0} = lamp;
      files[side] = {ies, x_m, y_m, z_m, yaw_deg, pitch_deg, file: grid.metadata()};
      specs.push({grid, x_m, y_m, z_m, yaw_deg, pitch_deg});
    }
    inputs[beam] = files;
    return globalThis.CNCAPOptics.makePair(...specs);
  }

  // Express a stationary receiving point and its plane normal in the moving
  // vehicle's frame. The longitudinal independent variable is centreline arc
  // length from the front edge of the vehicle to the measurement station.
  function* trace(pairs, radius, sensor) {
    const {near_m: near, height_m: height, offset_right_m: offset} = sensors[sensor];
    const far = radius ? 120 : 220;
    const intervals = Math.round((far - near) / step);
    for (let i = 0; i <= intervals; ++i) {
      const distance = near + (far - near) * i / intervals;
      const theta = radius ? distance / radius : 0;
      const sin = Math.sin(theta), cos = Math.cos(theta);
      const x = radius * (1 - cos) + offset * cos;
      const y = radius ? (radius - offset) * sin : distance;
      const normal = [sin, cos, 0];
      let sum = 0;
      for (const pair of pairs) {
        const lux = pair.lux(x, y, height, normal);
        if (lux == null) {
          sum = null;
          break;
        }
        sum += lux;
      }
      yield [distance, sum];
    }
  }

  function visibility(pairs, radius, sensor) {
    const far = radius ? 120 : 220;
    const meta = {sensor, ...sensors[sensor], far_m: far};
    let previousDistance = null, previousLux = null;
    for (const [distance, lux] of trace(pairs, radius, sensor)) {
      if (lux == null) return {...meta, value_m: null, missing_at_m: distance,
        continuous_through_m: previousDistance, reason: '5 lx 连续区间内有方向超出 IES 角域'};
      if (lux <= 5) {
        if (previousDistance == null) return {...meta, value_m: 0, near_lx: lux,
          reason: '近端照度未超过 5 lx'};
        const fraction = (previousLux - 5) / (previousLux - lux);
        return {...meta, value_m: previousDistance + fraction * (distance - previousDistance),
          bracket_m: [previousDistance, distance], bracket_lx: [previousLux, lux],
          reason: '近端连续亮区首次降至 5 lx，在相邻采样点间插值'};
      }
      previousDistance = distance;
      previousLux = lux;
    }
    return {...meta, value_m: far, reason: '全程超过 5 lx，按道路试验长度取上界'};
  }

  function combine(receivers) {
    const known = receivers.filter(receiver => receiver.value_m != null);
    const min = known.length ? Math.min(...known.map(receiver => receiver.value_m)) : null;
    // A later missing direction on the longer side cannot shorten a
    // completely measured shorter side. A gap before that distance can.
    const uncertain = receivers.some(receiver => receiver.value_m == null &&
      (min == null || min > (receiver.continuous_through_m ?? 0)));
    const value = uncertain ? null : min;
    const reason = value == null ? 'IES 角域未覆盖确定能见距离所需的连续区间' :
      receivers.length === 1 ? known[0].reason : '弯道取两侧较短的连续能见距离';
    return {value_m: value, reason, step_m: step, receivers};
  }

  function simulate(photometry, getIES, options = {}) {
    const composition = options.high_beam_composition ?? photometry.high_beam_composition ?? 'combined';
    if (!['combined', 'high_only'].includes(composition)) throw new Error('远光点亮组合无效');
    if (typeof getIES !== 'function' && (photometry.low_beam || photometry.high_beam))
      throw new Error('需要提供 IES 文件读取函数');
    const result = {low_beam: {}, high_beam: {}, glare: {}, inputs: {}};
    const pairs = {};
    for (const beam of ['low_beam', 'high_beam']) {
      if (photometry[beam]) pairs[beam] = loadPair(photometry[beam], beam, getIES, result.inputs);
    }
    for (const [beam, pair] of Object.entries(pairs)) {
      const needsLow = beam === 'high_beam' && composition === 'high_only';
      const enabled = needsLow ? [pair, pairs.low_beam] : [pair];
      for (const [key, radius] of Object.entries(roads)) {
        const evaluations = radius ? [[key, ['P1', 'P2']]] :
          [['straight_right', ['P1']], ['straight_left', ['P3']]];
        for (const [name, sensorNames] of evaluations) {
          result[beam][name] = needsLow && !pairs.low_beam
            ? {value_m: null, reason: '纯远光测试还需叠加左右近光 IES'}
            : combine(sensorNames.map(sensor => visibility(enabled, radius, sensor)));
        }
        if (beam === 'low_beam') {
          result.glare[key] = {sensor: 'P4', ...sensors.P4, step_m: step,
            samples: Array.from(trace(enabled, radius, 'P4'))};
        }
      }
    }
    return result;
  }

  return {simulate};
})();
