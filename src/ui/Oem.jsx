import React, {Fragment, useState} from 'react';
import {Dialog} from './Dialog.jsx';

const beams = [['low_beam', '近光'], ['high_beam', '远光']];
const laneNames = {
  lane_center_x_m: '车道中心 CL', left_lane_line_x_m: '左车道线 LE', right_lane_line_x_m: '右车道线 RE',
  outer_left_lane_line_x_m: '左外车道线 LELL', outer_right_lane_line_x_m: '右外车道线 RELL'
};
const sideChoices = {left: '中心线左侧', right: '中心线右侧', total: '左右总宽', min_of_sides: '左右较小值'};
const states = {pass: '达标', fail: '未达标', must_only: '仅达必达目标', graded: '已定级',
  measured_only: '仅记录', not_evaluated: '待测量', needs_condition: '待补条件'};
const tierNames = {limit: '目标', requirement: '要求', common: '各级共用', must: '必达', recommend: '推荐'};

// Each pair is [installation height, full left-to-right spacing], in metres.
const referenceMounts = {
  changan: [
    {name: '第 5–27 行 · 对比样件', cells: 'C2:C3', low: [.75, 1.5], high: [.75, 1.5]},
    {name: '第 33–46 行 · 目标值对照', cells: 'C30', low: [.75, 1.57], high: [.75, 1.57]}
  ],
  baic: [{cells: 'D4:D5', low: [.75, 1.5], high: [.75, 1.5]}],
  geely: [{cells: 'D2:D3', low: [.75, 1.5], high: [.75, 1.5]}],
  dongfeng_sanli: [{cells: 'D1:D2', low: [.75, 1.5], high: [.75, 1.5]}],
  nissan: [{cells: 'C4', low: [.78, 1.35], high: [.78, 1.35]}],
  chery: [
    {name: 'T09 · 2026-10-30', cells: 'G1:G4', low: [.703,1.976], high: [.788,1.976]},
    {name: 'T09 · 2026-10-16', cells: 'H1:H4', low: [.677,1.938], high: [.874,1.92]}
  ]
};

export function applyReferenceMount(lamps, brand, index) {
  const preset = referenceMounts[brand][index];
  for (const [beam, coords] of [['low_beam',preset.low], ['high_beam',preset.high]]) {
    for (const [side, sign] of [['left', -1], ['right', 1]]) {
      const lamp = lamps[beam][side];
      lamp.z_m = coords[0];
      lamp.x_m = sign * coords[1] / 2;
    }
  }
}

export function OemLampPresets({project, onChange}) {
  const sets = referenceMounts[project.oem.brand];
  const [index, setIndex] = useState(sets?.length === 1 ? '0' : '');
  if (!sets) return <p className="field-note">原表未注明完整灯位，请按本次车辆的安装坐标设置。</p>;
  const preset = index === '' ? null : sets[Number(index)];
  function apply() {
    applyReferenceMount(project.lamps, project.oem.brand, index);
    onChange();
  }
  return <details><summary>汇总表参考灯位</summary>
    {sets.length > 1 && <div className="field-row"><label>表中测试条件
      <select value={index} onChange={event => setIndex(event.target.value)}><option value="">请选择</option>
        {sets.map((s,i) => <option value={i} key={s.cells}>{s.name}</option>)}
      </select></label></div>}
    {preset && <>
      <p className="field-note">来源 {globalThis.OEMLighting.brands[project.oem.brand].sheet}!{preset.cells}
        <br />近光高 {preset.low[0]} m，左右间距 {preset.low[1]} m
        <br />远光高 {preset.high[0]} m，左右间距 {preset.high[1]} m</p>
      <p className="field-note">应用后将更新当前项目共享的近、远光左右灯横坐标和高度。</p>
      <button type="button" className="mini" onClick={apply}>应用参考灯位</button>
    </>}
  </details>;
}

function getInputs(project) {
  return project.oem.profiles?.[project.oem.brand] ?? {};
}

function updateInput(project, group, key, value, onChange) {
  const profiles = project.oem.profiles ??= {};
  const profile = profiles[project.oem.brand] ??= {};
  const target = group ? (profile[group] ??= {}) : profile;
  if (value === undefined) delete target[key];
  else target[key] = value;
  onChange();
}

function numeric(input) {
  return input.value === '' && !input.validity.badInput ? undefined : input.valueAsNumber;
}

function Choice({name, label, value, options, onChange}) {
  return <div className="field-row"><label>{label}
    <select id={'oem-' + name} value={value ?? ''} onChange={event => onChange(event.target.value || undefined)}>
      <option value="">待确认</option>
      {Object.entries(options).map(([key, title]) => <option key={key} value={key}>{title}</option>)}
    </select>
  </label></div>;
}

function InputNumber({name, label, value, onChange, min, unit}) {
  return <div className="field-row"><label>{label}{unit ? ' (' + unit + ')' : ''}
    <input type="number" id={'oem-' + name} min={min} step="any" defaultValue={value ?? ''}
      onChange={event => onChange(numeric(event.target))} />
  </label></div>;
}

export function OemMeasurements({project, onChange}) {
  const rules = globalThis.OEMLighting.brands[project.oem.brand].items;
  const current = getInputs(project);
  const values = current.values ?? {};
  const [query, setQuery] = useState('');
  const term = query.trim().toLowerCase();
  return <>
    <p className="field-note">已填写的实测值优先用于判定。留空的项目可按已分配的 IES 和测量条件计算。</p>
    {rules.length > 12 && <div className="field-row"><label>查找测项
      <input type="search" value={query} placeholder="按名称或工作表位置" onChange={e => setQuery(e.target.value)} />
    </label></div>}
    {beams.map(([beam, title]) => {
      const rows = rules.filter(item => item.beam === beam &&
        (!term || (item.label + ' ' + item.source).toLowerCase().includes(term)));
      return rows.length > 0 && <details key={beam} open={!!term || beam === 'low_beam'}>
        <summary>{title}<small>{rows.length} 项</small></summary>
        {rows.map(item => <InputNumber key={item.id} name={'value-' + item.id} label={item.label}
          unit={item.parameters.confirm_unit && !current.geometry?.foton_point_unit ? '原表点值，未标单位' : item.unit}
          min="0" value={values[item.id]}
          onChange={value => updateInput(project, 'values', item.id, value, onChange)} />)}
      </details>;
    })}
  </>;
}

export function OemControls({project, onChange}) {
  const spec = globalThis.OEMLighting.brands[project.oem.brand];
  const current = getInputs(project);
  const geo = current.geometry ?? {};
  const rules = spec.items;
  const params = rules.map(rule => rule.parameters);
  const widthFields = [...new Set(params.map(p => p.side).filter(name => /^w\d+_side$/.test(name)))];
  const hasArea = rules.some(r => ['max_width', 'max_distance','workbook_width'].includes(r.operation));
  const save = (key, value) => updateInput(project, 'geometry', key, value, onChange);
  const select = (name, label, options) => <Choice key={name} name={name} label={label}
    value={geo[name]} options={options} onChange={value => save(name,value)} />;
  const number = (name, label, min) => <InputNumber key={name} name={name} label={label} unit="m" min={min}
    value={geo[name]} onChange={value => save(name,value)} />;
  const usePlane = params.some(p => p.z === null);
  const lanes = Object.entries(laneNames).filter(([name]) => params.some(p => p.x === name));
  const hasConditions = spec.variants || usePlane || lanes.length || widthFields.length || hasArea ||
    rules.some(r => r.operation === 'flux' || r.parameters.confirm_unit);
  return <>
    {spec.variants && <Choice name="variant" label="光源和辅助照明档位" value={current.variant}
      options={spec.variants} onChange={v => updateInput(project, null, 'variant', v, onChange)} />}
    {usePlane && number('plane_z_m','测量面离地高度',0)}
    {lanes.length > 0 && <p className="field-note">车道线横坐标以车身中心为零，向右为正。</p>}
    {lanes.map(([key, name]) => number(key,name + '横坐标'))}
    {widthFields.map(name => select(name,'W' + name.slice(1,-5) + ' 宽度定义',sideChoices))}
    {rules.some(r => r.operation === 'workbook_width') && select('chery_width_axis','原图中距离与宽度的方向',{
      forward: '距离向车前，宽度沿左右', right: '距离向车右，宽度沿前后', left: '距离向车左，宽度沿前后'
    })}
    {rules.some(r => r.operation === 'flux') && select('flux_lamp', '角域光通量使用的单灯', {left:'左灯',right:'右灯'})}
    {params.some(p => p.confirm_unit) && select('foton_point_unit', '福田测点原始单位', {lx:'已确认是 lx'})}
    {hasArea && <details><summary>等照度线搜索范围</summary>
      <p className="field-note">输入测量图覆盖区域，横向向右为正，纵向向前为正。</p>
      {['横向最小值','横向最大值','纵向最小值','纵向最大值'].map((label,i) =>
        <InputNumber key={label} name={'roi-' + i} label={label} unit="m" value={geo.roi_m?.[i]} onChange={v => {
          const roi = [...(geo.roi_m ?? [null,null,null,null])];
          roi[i] = v ?? null;
          save('roi_m', roi.every(n => n == null) ? undefined : roi);
        }} />)}
      {number('area_step_m','二维扫描步长',0.05)}
    </details>}
    {!hasConditions && <p className="field-note">本页测项已给出测量条件。灯具位置和接收面可在「灯具配光」中设置。</p>}
  </>;
}

const format = n => typeof n === 'number' && Number.isFinite(n) ? String(Number(n.toFixed(3))) : '—';

function gradeLabel(tier, brand) {
  if (tier.startsWith('grade_')) return (brand === 'baic' ? 'L' : '') + tier.slice(6) + (brand === 'baic' ? '' : '级');
  return tierNames[tier] ?? tier;
}

function targetText(test, brand) {
  const op = {'>=':'≥','<=':'≤'}[test.op] ?? test.op;
  return gradeLabel(test.tier, brand) + ' ' + op + ' ' + format(test.limit);
}

export function OemResults({preview,report,exportMenu}) {
  const result = report ?? preview;
  const [selected, setSelected] = useState(null);
  const [filter, setFilter] = useState('all');
  const row = result.items.find(item => item.id === selected);
  const hasValue = item => item.value != null;
  const measured = report ? result.items.filter(hasValue).length : 0;
  const eligible = result.items.filter(item => ['pass','must_only','graded','fail'].includes(item.status));
  const failed = eligible.filter(item => item.status === 'fail').length;
  const visible = result.items.filter(item => filter === 'all' || item.group === filter ||
    (filter === 'pending' && (!report || ['not_evaluated','needs_condition'].includes(item.status))) ||
    (filter === 'fail' && report && item.status === 'fail'));
  return <section className="results" aria-labelledby="results-heading">
    <div className="result-heading"><div className="result-title"><h2 id="results-heading">企标评价结果</h2>
      <span id="result-version">{result.sheet}</span></div>{exportMenu}</div>
    <div className="metrics">
      <div className="metric lead"><span>已取得测量值</span><strong>{measured} / {result.items.length}</strong>
        <div className="progress-track"><i style={{width: (100 * measured / result.items.length || 0) + '%'}} /></div></div>
      <div className="metric"><span>已判定</span><strong>{report ? eligible.length : '—'}</strong><small>含逐项定级</small></div>
      <div className="metric"><span>未达标</span><strong>{report ? failed : '—'}</strong></div>
    </div>
    <div className="card score-card"><div className="card-head"><h3>分项明细</h3>
      <label className="filter-label">筛选<select value={filter} onChange={e => setFilter(e.target.value)}>
        <option value="all">全部项目</option>{beams.map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        <option value="fail">未达标</option><option value="pending">待补数据</option>
      </select></label></div>
      <div className="table-wrap"><table aria-label="企业标准分项判定">
        <thead><tr><th>评价项目</th><th>测量值</th><th>判定</th><th>目标或档位</th></tr></thead>
        <tbody>{beams.map(([beam,title]) => {
          const part = visible.filter(item => item.group === beam);
          return !!part.length && <Fragment key={beam}>
            <tr className="group"><th colSpan={4}>{title}</th></tr>
            {part.map(item => <tr key={item.id} data-row={item.id}>
              <td><button className="row-link" onClick={() => setSelected(item.id)}>{item.label}</button>
                {report && item.value_source && <small>{item.value_source}</small>}</td>
              <td>{report && hasValue(item) ? format(item.value) + ' ' + item.unit : '—'}</td>
              <td>{!report ? '—' : item.grade != null ? gradeLabel('grade_' + item.grade, result.brand) :
                (states[item.status] ?? item.status)}</td>
              <td>{item.assessments.length > 2 ? item.assessments.length + ' 档' :
                (item.assessments.map(a => targetText(a, result.brand)).join(' / ') || '—')}</td>
            </tr>)}
          </Fragment>;
        })}</tbody>
      </table></div>
      <div className="table-note">{!visible.length ? '当前筛选下没有项目。' :
        '点击评价项目可查看原表位置、各档限值与判定依据。'}</div>
    </div>
    {row && <Dialog title={row.label} onClose={() => setSelected(null)}>
      <dl className="kv"><dt>原表位置</dt><dd>{row.clause}</dd>
        <dt>测量值</dt><dd>{report && hasValue(row) ? format(row.value) + ' ' + row.unit : '—'}</dd>
        {report && row.value_source && <><dt>取值来源</dt><dd>{row.value_source}</dd></>}
        {report && row.reason && <><dt>说明</dt><dd>{row.reason}</dd></>}
      </dl>
      {row.assessments.length > 0 && <table><thead><tr><th>目标</th><th>要求</th><th>裕量</th><th>结果</th><th>来源单元格</th></tr></thead>
        <tbody>{row.assessments.map((test,i) => <tr key={i}><td>{gradeLabel(test.tier,result.brand)}</td>
          <td>{test.op === '<=' ? '≤' : '≥'} {format(test.limit)} {row.unit}</td>
          <td>{report && test.margin != null ? (test.margin > 0 ? '+' : '') + format(test.margin) : '—'}</td>
          <td>{!report || test.passed == null ? '—' : test.passed ? '达标' : '未达标'}</td>
          <td>{test.cell}</td></tr>)}</tbody></table>}
    </Dialog>}
  </section>;
}

