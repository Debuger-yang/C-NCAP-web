// Browser project model. File references and geometry are shared across both editions.
globalThis.CNCAPProject = (() => {
  const scenes = ['oncoming_50', 'oncoming_100', 'oncoming_200', 'following_50', 'following_100', 'following_200'];
  const beams = ['low_beam', 'high_beam', ...scenes];
  const sides = ['left', 'right'];
  const groups = {
    low_beam: '基础近光',
    high_beam: '远光',
    adb: '自适应远光',
    bonus: '加分项',
    penalty: '扣分项'
  };
  const low = {
    straight: '直道引导距离',
    curve: '弯道引导距离',
    pedestrian: '左侧行人可见度',
    intersection_width: '路口行人探测宽度',
    curve_width: '弯道照明宽度'
  };
  const high = Object.fromEntries([1, 2, 3, 4, 5].map(i => ['point' + i, '照明范围点' + i]));
  const norms = {
    projection: 'radial',
    projection_1_5m: 'radial',
    step_m: 0.25,
    max_distance_m: 350,
    half_width_m: 80
  };
  const normalize = s => String(s).replace(/\\/g, '/').replace(/^(\.\/)+/, '');
  const basename = s => normalize(s).split('/').at(-1);

  // LucidShape vehicle coordinates (front, left, up) at the UI boundary.
  // Project files and the road engines use (right, front, up).
  function vehicleMount({x_m, y_m, z_m}) {
    return {front_m: y_m, side_m: x_m === 0 ? 0 : -x_m, height_m: z_m};
  }

  function roadMount({front_m, side_m, height_m}) {
    return {x_m: side_m === 0 ? 0 : -side_m, y_m: front_m, z_m: height_m};
  }

  function beamName(beam) {
    return groups[beam] || ('ADB ' + (beam.startsWith('oncoming') ? '对向' : '跟车') + ' ' + beam.split('_')[1] + ' m');
  }

  function metricFields(year, beam) {
    if (beam === 'high_beam') return high;
    if (beam === 'low_beam' || year === '2024') return low;
    const base = Object.entries(low).slice(0, 3);
    return Object.fromEntries([
      ...base.map(([k, v]) => [k, v + (k === 'pedestrian' ? '（0.25 m）' : '（路面）')]),
      ...base.map(([k, v]) => [k + '_1_5m', v + '（1.5 m）'])
    ]);
  }

  function fresh() {
    const lamps = {},
      measurements = {};
    for (const beam of beams) {
      measurements[beam] = {};
      lamps[beam] = Object.fromEntries(sides.map(side => [side, {
        ies: '',
        x_m: side === 'left' ? -.75 : .75,
        y_m: 0,
        z_m: .75,
        yaw_deg: 0,
        pitch_deg: 0
      }]));
    }
    return {
      year: '2027',
      project: '',
      hasAdb: false,
      lamps,
      measurements,
      iasi: {measurements: {low_beam: {}, high_beam: {}, glare: {}}, evidence: {}},
      oem: {brand: 'changan', profiles: {}},
      evidence: {
        2024: {},
        2027: {}
      },
      basicGlareByMode: {},
      options: {
        ...norms
      },
      assets: new Map()
    };
  }

  function setMode(s, hasAdb) {
    if (hasAdb === s.hasAdb) return;
    const evidence = s.evidence['2024'],
      previous = s.hasAdb ? 'adb' : 'basic',
      next = hasAdb ? 'adb' : 'basic';
    if (Object.hasOwn(evidence, 'basic_glare')) s.basicGlareByMode[previous] = evidence.basic_glare;
    else delete s.basicGlareByMode[previous];
    if (Object.hasOwn(s.basicGlareByMode, next)) evidence.basic_glare = s.basicGlareByMode[next];
    else delete evidence.basic_glare;
    s.hasAdb = hasAdb;
  }

  function engine(year) {
    if (year === 'oem') return globalThis.OEMLighting;
    if (year === 'iasi2026') return globalThis.CIASI2026;
    return year === '2024' ? globalThis.CNCAP2024 : globalThis.CNCAP2027;
  }

  function fields(s) {
    const e = engine(s.year);
    return (e.fieldsFor ? e.fieldsFor(s.hasAdb) : e.fields).filter(f =>
      (!f.adbOnly || s.hasAdb) && (!f.nonAdbOnly || !s.hasAdb));
  }

  function active(s) {
    return s.hasAdb && ['2024', '2027'].includes(s.year) ? beams : beams.slice(0, 2);
  }

  function completeLampPair(pair) {
    return sides.every(side => Boolean(pair[side].ies));
  }

  function lampReferences(project) {
    const assigned = active(project).filter(beam => project.year !== 'iasi2026' || completeLampPair(project.lamps[beam]));
    return assigned.flatMap(beam =>
      sides.map(side => project.lamps[beam][side].ies).filter(Boolean));
  }

  function config(s) {
    if (s.year === 'oem') {
      const {brand, profiles} = s.oem;
      const {projection, step_m, max_distance_m, half_width_m} = s.options;
      const photometry = {projection, step_m, max_distance_m, half_width_m};
      for (const beam of active(s)) {
        const lamps = sides.filter(side => s.lamps[beam][side].ies);
        if (lamps.length) photometry[beam] = Object.fromEntries(lamps.map(side => [side, {...s.lamps[beam][side]}]));
      }
      return structuredClone({edition:'oem', brand, project:s.project, ...profiles[brand], photometry});
    }
    if (s.year === 'iasi2026') {
      const {measurements, evidence, high_beam_composition = 'combined'} = s.iasi;
      const input = structuredClone({edition: s.year, project: s.project, measurements, evidence});
      const pairs = active(s).filter(beam => completeLampPair(s.lamps[beam]));
      if (pairs.length || high_beam_composition !== 'combined') {
        input.photometry = {high_beam_composition};
        for (const beam of pairs) input.photometry[beam] = structuredClone(s.lamps[beam]);
      }
      if (input.evidence.has_adb === false) {
        for (const field of engine(s.year).fields)
          if (field.type === 'adb') delete input.evidence[field.key];
      }
      return input;
    }
    const photometry = s.year === '2024' ? {
      projection: 'radial'
    } : {
      ...s.options
    };
    const measurements = {};
    for (const beam of active(s)) {
      const pair = s.lamps[beam];
      const values = Object.fromEntries(Object.keys(metricFields(s.year, beam))
        .filter(k => s.measurements[beam][k] != null).map(k => [k, s.measurements[beam][k]]));

      function put(target, value) {
        if (scenes.includes(beam))(target.adb_scenarios ??= {})[beam] = value;
        else target[beam] = value;
      }
      if (Object.keys(values).length) put(measurements, values);
      if (sides.some(side => pair[side].ies)) {
        if (sides.some(side => !pair[side].ies)) throw Error(beamName(beam) + '：请选择左右两侧 IES，或清空该组配光后使用实测值。');
        put(photometry, Object.fromEntries(sides.map(side => [side, {
          ...pair[side]
        }])));
      }
    }
    const evidence = Object.fromEntries(fields(s).filter(f => Object.hasOwn(s.evidence[s.year], f.key))
      .map(f => [f.key, s.evidence[s.year][f.key]]));
    return {
      project: s.project,
      has_adb: s.hasAdb,
      measurements,
      evidence,
      photometry
    };
  }
  // Unqualified basenames resolve only if unique. Keep distinct directory paths intact.
  function resolve(assets, reference, lampReferences = []) {
    const source = normalize(reference).toLowerCase();
    const keys = [...assets.keys()];
    const exact = keys.filter(k => normalize(k).toLowerCase() === source);
    if (exact.length === 1) return exact[0];
    const sourceName = basename(source);
    const sharedName = lampReferences.some(r => {
      const other = normalize(r).toLowerCase();
      return other !== source && basename(other) === sourceName;
    });
    const suffix = keys.filter(k => normalize(k).toLowerCase().endsWith('/' + source));
    if (suffix.length === 1 && (source.includes('/') || !sharedName)) return suffix[0];
    if (sharedName) throw Error(reference + ' 与另一灯位引用的 IES 同名，请导入对应目录或手动指定该灯位。');
    const same = keys.filter(k => basename(k).toLowerCase() === basename(source).toLowerCase());
    if (same.length === 1) return same[0];
    if (same.length > 1) throw Error(reference + ' 匹配多个文件，请在灯位下拉框选择完整路径。');
    throw Error('请导入项目引用的 IES 文件：' + reference);
  }

  function guess(path) {
    const name = basename(path).replace(/\.ies$/i, '').toLowerCase();
    const simple = name.match(/^(lb|hb)(l|r)$/);
    const line = name.match(/^adb([lr])([1-6])$/);
    if (simple) return [simple[1] === 'lb' ? 'low_beam' : 'high_beam', simple[2] === 'l' ? 'left' : 'right'];
    if (line) return [scenes[Number(line[2]) - 1], line[1] === 'l' ? 'left' : 'right'];
    const markers = [...name.matchAll(/(?:^|[^a-z0-9])(lb|hb|line[1-6])(?=$|[^a-z0-9])/g)];
    if (markers.length !== 1) return null;
    const marker = markers[0];
    const tail = name.slice(marker.index + marker[0].length);
    const tags = [...tail.matchAll(/(?:^|[^a-z0-9])(l|r|left|right)(?=$|[^a-z0-9])/g)];
    if (tags.length !== 1) return null;
    const beam = marker[1] === 'lb' ? 'low_beam' : marker[1] === 'hb' ? 'high_beam' : scenes[Number(marker[1].at(-1)) - 1];
    return [beam, tags[0][1].startsWith('l') ? 'left' : 'right'];
  }

  function addFiles(s, files, target) {
    const added = [];
    const used = new Set([...s.assets.keys()].map(k => normalize(k).toLowerCase()));
    for (const file of files) {
      if (!/\.ies$/i.test(file.name)) continue;
      const existing = [...s.assets.entries()].find(([, v]) => v === file);
      if (existing) {
        added.push(existing[0]);
        continue;
      }
      // File.name carries no directory for individual picks. A stable qualified key
      // keeps a saved manual lamp selection distinct from an imported bare filename.
      const reference = normalize(file.webkitRelativePath || '单个文件/' + file.name);
      let path = reference,
        count = 1;
      while (used.has(path.toLowerCase())) path = '导入 ' + (++count) + '/' + reference;
      s.assets.set(path, file);
      used.add(path.toLowerCase());
      added.push(path);
    }
    if (target && added.length === 1) s.lamps[target.beam][target.side].ies = added[0];
    else {
      const candidates = new Map();
      for (const path of s.assets.keys()) {
        const matched = guess(path);
        if (matched) {
          const key = matched.join('/');
          if (!candidates.has(key)) candidates.set(key, []);
          candidates.get(key).push(path);
        }
      }
      for (const [slot, paths] of candidates) {
        const [beam, side] = slot.split('/');
        if (!s.lamps[beam][side].ies && paths.length === 1) s.lamps[beam][side].ies = paths[0];
      }
    }
    return added;
  }
  const lampKeys = ['ies', 'x_m', 'y_m', 'z_m', 'yaw_deg', 'pitch_deg'];

  function objectFields(data, label, allowed) {
    if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error(label + ' 需要 JSON 对象');
    const unknown = Object.keys(data).filter(k => !allowed.includes(k));
    if (unknown.length) throw Error(label + ' 含未知字段 ' + unknown.join('、'));
    return data;
  }

  function optionalMap(parent, key, label, allowed) {
    return objectFields(Object.hasOwn(parent, key) ? parent[key] : {}, label, allowed);
  }

  function importEdition(raw, current, measured, optics) {
    const editions = new Set();
    if (Object.hasOwn(raw, 'edition')) {
      if (!['2024', '2027'].includes(String(raw.edition))) throw Error('未知的规程版本 ' + raw.edition);
      editions.add(String(raw.edition));
    }
    if (Object.hasOwn(raw, 'adjustments')) editions.add('2024');
    if (Object.keys(norms).some(k => k !== 'projection' && Object.hasOwn(optics, k)) ||
      ('projection' in optics && optics.projection !== 'radial')) editions.add('2027');
    const fields24 = new Set(engine('2024').fields.map(f => f.key));
    const fields27 = new Set(engine('2027').fields.map(f => f.key));
    for (const key of Object.keys(raw.evidence ?? {})) {
      if (fields24.has(key)) editions.add('2024');
      if (fields27.has(key)) editions.add('2027');
    }
    for (const metrics of Object.values(measured.adb_scenarios ?? {})) {
      for (const key of Object.keys(metrics ?? {})) {
        if (['intersection_width', 'curve_width'].includes(key)) editions.add('2024');
        if (key.endsWith('_1_5m')) editions.add('2027');
      }
    }
    if (editions.size > 1) throw Error('项目同时含有 2024 和 2027 的专属字段，请核对原始配置。');
    return editions.size ? [...editions][0] : current;
  }

  function importLamp(s, year, beam, side, raw) {
    const spec = objectFields(raw, beam + '.' + side, lampKeys);
    if (typeof spec.ies !== 'string' || !spec.ies.trim()) throw Error(beam + '.' + side + ' 缺少 IES 路径');
    for (const key of lampKeys.slice(1)) {
      const optional = ['yaw_deg','pitch_deg'].includes(key) || (year === '2024' && key === 'y_m');
      if (optional && !Object.hasOwn(spec, key)) continue;
      if (!Number.isFinite(spec[key]) || (key === 'z_m' && spec[key] <= 0)) throw Error(beam + '.' + side + '.' + key + ' 灯位参数无效');
    }
    Object.assign(s.lamps[beam][side], spec);
  }

  function fromConfig(raw, current, assets) {
    if (raw?.edition === 'oem') {
      objectFields(raw, '车企项目', ['edition','project','brand','values','variant','geometry','photometry']);
      if ('project' in raw && typeof raw.project !== 'string') throw Error('project 需要项目名称');
      const {brand, values, geometry, variant} = raw;
      const profile = Object.fromEntries(Object.entries({values, geometry, variant}).filter(([,v]) => v !== undefined));
      engine('oem').validateProfile(brand,profile);
      const s = fresh();
      Object.assign(s,{year:'oem',project:raw.project ?? '',oem:{brand,profiles:{[brand]:profile}},assets:new Map(assets)});
      const optionKeys = ['projection','max_distance_m','half_width_m','step_m'];
      const optics = optionalMap(raw, 'photometry', 'photometry', [...active(s),...optionKeys]);
      for (const key of optionKeys) if (Object.hasOwn(optics,key)) s.options[key] = optics[key];
      for (const beam of active(s))
        for (const [side,spec] of Object.entries(optionalMap(optics,beam,beam,sides))) importLamp(s,'oem',beam,side,spec);
      return s;
    }
    if (raw?.edition === 'iasi2026') {
      const s = fresh();
      s.year = raw.edition;
      s.project = raw.project ?? '';
      s.assets = new Map(assets);
      objectFields(raw, 'C-IASI 项目', ['edition', 'project', 'measurements', 'evidence', 'photometry']);
      if (typeof s.project !== 'string') throw Error('project 需要项目名称');
      s.iasi = readIasi(s.iasi, raw.measurements, raw.evidence);
      const photometry = optionalMap(raw, 'photometry', 'C-IASI 配光', [...active(s), 'high_beam_composition']);
      readIasiComposition(s.iasi, photometry);
      for (const beam of active(s)) {
        if (!Object.hasOwn(photometry, beam)) continue;
        const pair = objectFields(photometry[beam], beam, sides);
        for (const side of sides) importLamp(s, s.year, beam, side, pair[side]);
      }
      return s;
    }
    objectFields(raw, '配置', ['edition', 'project', 'has_adb', 'photometry', 'measurements', 'adjustments', 'evidence']);
    if (typeof raw.has_adb !== 'boolean') throw Error('项目中缺少有效的 has_adb 车型配置。');
    if ('project' in raw && typeof raw.project !== 'string') throw Error('project 需要项目名称');
    const beamKeys = ['low_beam', 'high_beam', 'adb_scenarios'];
    const measured = optionalMap(raw, 'measurements', 'measurements', beamKeys);
    const optics = optionalMap(raw, 'photometry', 'photometry', [...beamKeys, ...Object.keys(norms)]);
    for (const [source, label] of [
        [measured, 'measurements'],
        [optics, 'photometry']
      ]) {
      optionalMap(source, 'adb_scenarios', label + '.adb_scenarios', raw.has_adb ? scenes : []);
    }
    const year = importEdition(raw, ['2024','2027'].includes(current) ? current : '2027', measured, optics);
    const s = fresh();
    s.year = year;
    s.project = raw.project ?? '';
    s.hasAdb = raw.has_adb;
    s.assets = new Map(assets);
    const evidenceKeys = fields(s).map(f => f.key);
    const adjustments = optionalMap(raw, 'adjustments', 'adjustments', evidenceKeys);
    const evidence = optionalMap(raw, 'evidence', 'evidence', evidenceKeys);
    for (const k of Object.keys(adjustments))
      if (Object.hasOwn(evidence, k)) throw Error(k + ' 同时出现在 adjustments 和 evidence 中');
    s.evidence[year] = {
      ...adjustments,
      ...evidence
    };
    for (const k of Object.keys(norms))
      if (Object.hasOwn(optics, k)) s.options[k] = optics[k];
    if (!Object.hasOwn(optics, 'projection_1_5m') && optics.projection === 'vertical') s.options.projection_1_5m = 'vertical';
    if (year === '2027' && (Object.hasOwn(optics, 'low_beam') || Object.keys(optics.adb_scenarios ?? {}).length) &&
      !['radial', 'vertical', 'horizontal'].includes(optics.projection)) throw Error('IES 路照项目缺少有效 projection');
    if (Object.keys(optics.adb_scenarios ?? {}).length && year === '2027' &&
      !['radial', 'vertical'].includes(optics.projection_1_5m ?? optics.projection)) throw Error('ADB 高层需要指定径向或垂直接收面');
    for (const beam of beams) {
      const groupSource = scenes.includes(beam) ? optics.adb_scenarios : optics;
      if (groupSource && Object.hasOwn(groupSource, beam)) {
        const pair = objectFields(groupSource[beam], beam, sides);
        for (const side of sides) importLamp(s,year,beam,side,pair[side]);
      }
      const source = scenes.includes(beam) ? measured.adb_scenarios : measured;
      if (source && Object.hasOwn(source, beam)) s.measurements[beam] = {
        ...objectFields(source[beam], beam, Object.keys(metricFields(year, beam)))
      };
    }
    // Imported measurements and evidence can be validated before their IES files are available.
    const check = {
      has_adb: s.hasAdb,
      measurements: measured,
      evidence: s.evidence[year]
    };
    if (year === '2027') check.photometry = {
      ...s.options
    };
    engine(year).calculate(check);
    return s;
  }
  async function portable(s) {
    const {
      assets,
      ...current
    } = s;
    const settings = structuredClone(current);
    if (s.year !== 'oem' && !Object.keys(s.oem.profiles).length && s.oem.brand === 'changan') delete settings.oem;
    // Older C-NCAP project readers can still open projects with no C-IASI data.
    if (s.year !== 'iasi2026' && !s.iasi.high_beam_composition && !Object.keys(s.iasi.evidence).length &&
        Object.values(s.iasi.measurements).every(group => !Object.keys(group).length)) delete settings.iasi;
    const files = await Promise.all([...assets].map(([path, file]) => new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({
        path,
        base64: reader.result.split(',')[1]
      });
      reader.onerror = () => reject(Error('无法读取 ' + path));
      reader.readAsDataURL(file);
    })));
    return {
      format: 'cncap-web-project',
      schema: 1,
      settings,
      files
    };
  }

  function open(raw, year, assets) {
    if (raw?.format !== 'cncap-web-project') {
      if (raw?.items) throw Error('请选择项目配置。评分结果 JSON 可用于查看分项，输入保存在 input_config 中。');
      return fromConfig(raw, year, assets);
    }
    objectFields(raw, '前端项目', ['format', 'schema', 'settings', 'files']);
    if (raw.schema !== 1 || !['2024', '2027', 'iasi2026','oem'].includes(raw.settings?.year) || !Array.isArray(raw.files)) throw Error('不支持的前端项目格式。');
    const data = objectFields(raw.settings, '项目设置', ['year', 'hasAdb', 'project', 'lamps', 'measurements', 'evidence', 'options', 'basicGlareByMode', 'iasi','oem']);
    const s = fresh();
    if (typeof data.hasAdb !== 'boolean' || typeof data.project !== 'string') throw Error('无效的项目属性。');
    Object.assign(s, {
      year: data.year,
      hasAdb: data.hasAdb,
      project: data.project
    });
    if (Object.hasOwn(data, 'iasi')) {
      const iasi = objectFields(data.iasi, 'C-IASI 设置', ['measurements', 'evidence', 'high_beam_composition']);
      s.iasi = readIasi(s.iasi, iasi.measurements, iasi.evidence, true);
      readIasiComposition(s.iasi, iasi);
    }
    if (Object.hasOwn(data, 'oem')) {
      const oem = objectFields(data.oem, '企业评价', ['brand','profiles']);
      const api = engine('oem');
      if (!Object.hasOwn(api.brands,oem.brand)) throw Error('未知的企标工作表');
      const profiles = objectFields(oem.profiles, '企标数据', Object.keys(api.brands));
      for (const [brand, values] of Object.entries(profiles)) api.validateProfile(brand,values);
      s.oem = structuredClone(oem);
    }
    const lamps = optionalMap(data, 'lamps', '灯位', beams);
    const measured = optionalMap(data, 'measurements', '测量值', beams);
    for (const beam of beams) {
      const pair = optionalMap(lamps, beam, beam, sides);
      for (const side of sides) Object.assign(s.lamps[beam][side], optionalMap(pair, side, beam + '.' + side, lampKeys));
      const keys = [...Object.keys(metricFields('2024', beam)), ...Object.keys(metricFields('2027', beam))];
      Object.assign(s.measurements[beam], optionalMap(measured, beam, beam, keys));
    }
    const evidence = optionalMap(data, 'evidence', 'evidence', ['2024', '2027']);
    for (const y of ['2024', '2027']) s.evidence[y] = {
      ...optionalMap(evidence, y, y + ' 证据', engine(y).fields.map(f => f.key))
    };
    s.basicGlareByMode = {
      ...optionalMap(data, 'basicGlareByMode', 'basicGlareByMode', ['basic', 'adb'])
    };
    Object.assign(s.options, optionalMap(data, 'options', '投影参数', Object.keys(norms)));
    const legacyPaths = new Map(),
      used = new Set();
    for (const f of raw.files) {
      objectFields(f, '文件记录', ['path', 'base64']);
      if (typeof f.path !== 'string' || !/\.ies$/i.test(f.path) || typeof f.base64 !== 'string') throw Error('项目中的 IES 清单无效。');
      const path = normalize(f.path);
      const qualified = path.includes('/') ? path : '单个文件/' + path;
      if (used.has(qualified.toLowerCase())) throw Error('项目中的 IES 路径重复：' + f.path);
      used.add(qualified.toLowerCase());
      if (path !== qualified) legacyPaths.set(path, qualified);
      const bytes = Uint8Array.from(atob(f.base64), c => c.charCodeAt(0));
      s.assets.set(qualified, new File([bytes], basename(path), {
        type: 'application/octet-stream'
      }));
    }
    for (const beam of beams)
      for (const side of sides) {
        const spec = s.lamps[beam][side];
        if (legacyPaths.has(spec.ies)) spec.ies = legacyPaths.get(spec.ies);
      }
    return s;
  }
  function readIasiComposition(settings, source) {
    if (!Object.hasOwn(source, 'high_beam_composition')) return;
    if (!['combined', 'high_only'].includes(source.high_beam_composition)) throw Error('无法识别远光点亮组合');
    if (source.high_beam_composition === 'high_only') settings.high_beam_composition = 'high_only';
  }

  function readIasi(defaults, measurements = {}, evidence = {}, portableProject = false) {
    const data = structuredClone({measurements: {...defaults.measurements,
      ...objectFields(measurements, 'C-IASI 测量值', Object.keys(defaults.measurements))}, evidence});
    // The project retains valid trial records while the user has the ADB option off.
    const check = portableProject && evidence?.has_adb === false
      ? {...data, evidence: {...evidence, has_adb: true}} : data;
    engine('iasi2026').calculate(check);
    return data;
  }
  return {
    fresh,
    vehicleMount,
    roadMount,
    setMode,
    active,
    lampReferences,
    fields,
    config,
    open,
    portable,
    resolve,
    addFiles,
    guess,
    beamName,
    metricFields,
    engine,
    groups,
    scenes,
    sides,
    norms,
    basename
  };
})();
