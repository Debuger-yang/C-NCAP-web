import React, {Fragment, useState} from 'react';

const groups = [
  {id: 'low_beam', name: '近光能见度', tab: '近光'},
  {id: 'high_beam', name: '远光能见度', tab: '远光'},
  {id: 'glare', name: '近光眩光', tab: '眩光'},
  {id: 'advanced', name: '高级前照灯', tab: '高级灯光'}
];

const points = value => Number.isFinite(value) ? value.toFixed(3) : '—';

function numberFrom(input) {
  return input.value === '' ? undefined : input.valueAsNumber;
}

function BooleanInput({field, value, save, id}) {
  return <label htmlFor={id}>{field.label}
    <select id={id} value={value == null ? '' : String(value)}
      onChange={e => save(e.target.value === '' ? undefined : e.target.value === 'true')}>
      <option value="">待确认</option><option value="true">具备</option><option value="false">不具备</option>
    </select>
  </label>;
}

function AdbInput({field, value, save, id}) {
  const record = value && typeof value === 'object' ? value : {};
  const mode = typeof value === 'boolean' ? String(value) : value == null ? '' : 'measured';
  const [noResponse, setNoResponse] = useState(record.response_s === 'no_response');
  return <>
    <label htmlFor={id}>{field.label}
      <select id={id} value={mode} onChange={e => {
        setNoResponse(false);
        const choice = e.target.value;
        save(choice === 'measured' ? {} : choice === '' ? undefined : choice === 'true');
      }}>
        <option value="">待补试验记录</option><option value="measured">录入距离和激发时间</option>
        <option value="true">试验达标</option><option value="false">未达标或未配备</option>
      </select>
    </label>
    {mode === 'measured' && <>
      <div className="form-grid">
        <label>有效评价距离 (m)<input aria-label={field.label + '有效评价距离'} type="number"
          step="any" min="0" value={record.evaluation_distance_m ?? ''}
          onChange={e => save({...record, evaluation_distance_m: numberFrom(e.target)})} /></label>
        {!noResponse && <label>激发时间 (s)<input aria-label={field.label + '激发时间'} type="number"
          step="any" min="0" value={record.response_s ?? ''}
          onChange={e => save({...record, response_s: numberFrom(e.target)})} /></label>}
      </div>
      <label className="iasi-check"><input type="checkbox" checked={noResponse} onChange={e => {
        setNoResponse(e.target.checked);
        save({...record, response_s: e.target.checked ? 'no_response' : undefined});
      }} />试验中未激发</label>
    </>}
  </>;
}

function sampleText(pairs) {
  return pairs?.map(pair => pair.join(', ')).join('\n') ?? '';
}

function parsePairs(text) {
  const pairs = [];
  for (const [i, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    const tokens = line.trim().split(/[,，;；\t]/).map(t => t.trim());
    const [actual, limit] = tokens.map(Number);
    if (tokens.length !== 2 || tokens.some(t => !t) || !Number.isFinite(actual) ||
        !Number.isFinite(limit) || actual < 0 || limit <= 0) {
      return {error: '第 ' + (i + 1) + ' 行需要两个照度值，实测值须 ≥ 0，限值须 > 0。'};
    }
    pairs.push([actual, limit]);
  }
  return {pairs};
}

function GlareInput({field, value, save, id}) {
  const samples = value && typeof value === 'object';
  const [text, setText] = useState(sampleText(samples ? value.actual_limit_lx : null));
  const parsed = parsePairs(text);
  return <>
    <label htmlFor={id}>{field.label}
      <select id={id} value={samples ? 'samples' : 'percent'} onChange={e => {
        setText('');
        save(e.target.value === 'samples' ? {actual_limit_lx: [], complete_curve: false} : undefined);
      }}>
        <option value="percent">最大超限百分比 ρmax (%)</option>
        <option value="samples">录入各采样点照度 (lx)</option>
      </select>
    </label>
    {samples ? <>
      <label className="iasi-samples">每行填写实测照度和限值照度，用逗号分隔
        <textarea rows="3" aria-label={field.label + '照度样本'} value={text} onChange={e => {
          const raw = e.target.value;
          const next = parsePairs(raw);
          setText(raw);
          save({actual_limit_lx: next.pairs ?? [], complete_curve: false});
        }} />
      </label>
      {parsed.error && <p className="iasi-error" role="alert">{parsed.error}</p>}
      <label className="iasi-check"><input type="checkbox" checked={value.complete_curve === true}
        disabled={!parsed.pairs?.length} onChange={e => save({...value, complete_curve: e.target.checked})} />
        已包含该场景完整照度记录</label>
    </> : <label className="iasi-reading">ρmax (%)
      <input type="number" id={id + '-pct'} aria-label={field.label + '最大超限百分比'} step="any" min="0"
        value={value ?? ''} onChange={e => save(numberFrom(e.target))} />
    </label>}
  </>;
}

export function IasiInputs({project, onChange}) {
  const [tab, setTab] = useState('low_beam');
  const engine = globalThis.CNCAPProject.engine(project.year);
  const adb = project.iasi.evidence.has_adb;
  return <aside className="card inputs" aria-labelledby="inputs-heading">
    <div className="card-head"><h2 id="inputs-heading">评价输入</h2><small id="input-edition">C-IASI 2026</small></div>
    <p className="field-note">依据 2026 年 4 月 8 日初审会资料「整车前照灯」，第 28–33 页。</p>
    <div className="input-tabs" role="group" aria-label="输入类别">{groups.map(group =>
      <button key={group.id} data-tab={group.id} aria-pressed={tab === group.id} onClick={() => setTab(group.id)}>{group.tab}</button>)}</div>
    {groups.map(group => <section key={group.id} hidden={tab !== group.id}>
      <h3>{group.name}</h3>
      {['low_beam', 'high_beam'].includes(group.id) && <p className="field-note">
        填写道路试验测得的能见距离 d。初审资料未给出从 IES 换算该距离所需的照度阈值和测量高度。
      </p>}
      {group.id === 'glare' && <p className="field-note">填写各场景的最大眩光超限百分比 ρmax，也可录入实测照度及对应限值。全程均未超限时填 0%。</p>}
      {group.id === 'advanced' && <div className="field-row iasi-field">
        <label>自适应远光灯（ADB）
          <select id="iasi-has-adb" value={adb == null ? '' : String(adb)} onChange={e => {
            const value = e.target.value;
            if (value === '') delete project.iasi.evidence.has_adb;
            else project.iasi.evidence.has_adb = value === 'true';
            onChange();
          }}>
            <option value="">待确认</option><option value="true">配备</option><option value="false">未配备（四项激发试验计 0 分）</option>
          </select>
        </label>
      </div>}
      {engine.fields.filter(field => field.group === group.id && !(field.type === 'adb' && adb === false)).map(field => {
        const target = group.id === 'advanced' ? project.iasi.evidence : project.iasi.measurements[group.id];
        const value = target?.[field.key];
        const id = 'iasi-' + group.id + '-' + field.key;
        function save(next) {
          const values = group.id === 'advanced' ? project.iasi.evidence : (project.iasi.measurements[group.id] ??= {});
          if (next === undefined) delete values[field.key];
          else values[field.key] = next;
          onChange();
        }
        return <div key={field.key} className="field-row iasi-field">
          {field.type === 'boolean' ? <BooleanInput {...{field, id, value, save}} />
            : field.type === 'adb' ? <AdbInput {...{field, id, value, save}} />
            : field.type === 'glare' ? <GlareInput {...{field, id, value, save}} />
            : <label htmlFor={id}>{field.label} ({field.unit})
              <input id={id} type="number" min={field.min} max={field.max} step="any" defaultValue={value ?? ''}
                onChange={e => save(numberFrom(e.target))} />
            </label>}
          {field.type === 'number' && <small className="iasi-field-hint">≤ {field.lower} m 得 0 分，≥ {field.upper} m 得 {field.max_score} 分</small>}
          {field.type === 'adb' && <small className="iasi-field-hint">{field.hint}</small>}
        </div>;
      })}
    </section>)}
  </aside>;
}

function reading(row) {
  const value = row.value;
  if (value == null) return '—';
  if (typeof value === 'number') return Number(value.toFixed(3)) + (row.unit ? ' ' + row.unit : '');
  return value === 'no_response' ? '未激发' : String(value);
}

export function IasiResults({report, preview, exportMenu}) {
  const rows = (report ?? preview).items;
  const assessed = report?.items.filter(item => item.score != null).length ?? 0;
  return <section className="results" aria-labelledby="results-heading">
    <div className="result-heading">
      <div className="result-title"><h2 id="results-heading">评分结果</h2><span id="result-version">C-IASI 2026 · 整车前照灯</span></div>
      {exportMenu}
    </div>
    <div className="metrics">
      <div className="metric lead"><span>整车前照灯总分</span><strong id="iasi-total">{points(report?.total)}</strong><small>满分 17 分</small></div>
      <div className="metric"><span>已评分项合计</span><strong>{assessed ? points(report.known_subtotal) : '—'}</strong><small>含已评眩光扣分</small></div>
      <div className="metric"><span>评定进度</span><strong>{assessed} / {rows.length}</strong>
        <div className="progress-track"><i style={{width: (rows.length ? 100 * assessed / rows.length : 0) + '%'}} /></div></div>
    </div>
    <div className="card score-card"><div className="card-head"><h3>分项明细</h3></div>
      <div className="table-wrap"><table aria-label="C-IASI 2026 前照灯评分">
        <thead><tr><th>评价项目</th><th>测试值 / 状态</th><th>得分</th><th>分值范围</th></tr></thead>
        <tbody>{groups.map(group => <Fragment key={group.id}>
          <tr className="group"><th colSpan={4}>{group.name}{report?.base_subtotals?.[group.id] != null &&
            <small>小计 {points(report.base_subtotals[group.id])}</small>}</th></tr>
          {rows.filter(row => row.group === group.id).map(row => <tr key={row.id} data-row={row.id}>
            <td>{row.label}{report && row.reason && row.reason !== preview.items.find(item => item.id === row.id)?.reason &&
              <span className="iasi-row-note">{row.reason}</span>}</td>
            <td>{report ? reading(row) : '—'}</td>
            <td className={row.score == null ? 'pending' : ''}>{report && row.score == null ? '未评定' : points(row.score)}</td>
            <td>{row.min_score} ～ {row.max_score}</td>
          </tr>)}
        </Fragment>)}</tbody>
      </table></div>
      <div className="table-note" role="status">{report?.aggregation_issue ||
        (!report ? '填写试验数据后，点击「计算评分」。' : report.complete ? '已完成全部分项评定。' : '尚有 ' + (rows.length - assessed) + ' 项待评定。')}
      </div>
    </div>
  </section>;
}
