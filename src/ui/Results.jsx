import React, {Fragment, useEffect, useState} from 'react';
import {Dialog} from './Dialog.jsx';

const ppt = value => value == null ? '—' : value.toFixed(3);
const regulation = value => value == null ? '—' : value.toFixed(3).replace(/0$/, '');
const sourceLabels = {
  default: '模板默认 0 分', evidence: '审核录入', ies: 'IES 工程估算', ies_estimate: '工程估算 · 未达阈值按 0 m', measured: '录入实测值', mixed: 'IES 与实测值', band: '规程档位'
};
const glareDetails = {basic_glare: 'basic_glare', adb_glare: 'adb_glare_50m'};
const lumens = value => Number.isFinite(value) ? value.toFixed(6) + ' lm' : null;
const sourceLabel = row => row.value_source === 'evidence' && row.score == null ? '人工待评' : sourceLabels[row.value_source];

function ScoreFilter({id, value, onChange}) {
  return <label className="filter-label">筛选
    <select id={id} aria-label={id === 'filter' ? '筛选分项' : '筛选对照分项'}
      value={value} onChange={event => onChange(event.target.value)}>
      <option value="all">全部项目</option>
      {Object.entries(globalThis.CNCAPProject.groups).map(([key, name]) =>
        <option key={key} value={key}>{name}</option>)}
      <option value="pending">未评定</option>
    </select>
  </label>;
}

function ItemDetails({row, year, report, onClose}) {
  const itemId = row.id.split('.').at(-1);
  const glare = row.group === 'penalty' && report?.measurement_details?.[glareDetails[itemId]];
  const details = glare || report?.measurement_details?.[row.group]?.[itemId] || (year === '2024' && row.scenario_values_m);
  const bands = Object.entries(row.evidence_bands ?? {}).map(([key, label]) => {
    const field = globalThis.CNCAPProject.engine(year).fields.find(f => f.key === key);
    return [field?.label || key, label];
  });
  const info = [
    ['评价版本', 'C-NCAP ' + year],
    ['组别', globalThis.CNCAPProject.groups[row.group]],
    ['条款', row.clause],
    ['测试值', row.value_m == null ? null : ppt(row.value_m) + ' m'],
    ['PPT 得分', report ? ppt(row.score) : '待计算'],
    ['规程得分', report ? regulation(row.regulation_score) : '待计算'],
    ['取值来源', sourceLabel(row)],
    ...bands,
    ['区域加权光通量', lumens(glare?.flux_lm)],
    ['加密前后加权光通量差', lumens(glare?.grid_delta_lm)],
    ['权重为 1 的分区光通量合计', lumens(glare?.weight1_total_lm)],
    ['评分均值', row.mean_m == null ? null : row.mean_m + ' m'],
    ['标准偏差', row.sd_m == null ? null : row.sd_m + ' m'],
    ['满分界限', row.upper_m == null ? null : row.upper_m + ' m'],
    ['说明', row.reason || (report && row.score == null ? '缺少有效测量值或审核资料' : null)]
  ];
  return <Dialog title={row.label} onClose={onClose}>
    <dl className="kv">{info.filter(([, value]) => value != null && value !== '').map(([name, value]) =>
      <Fragment key={name}><dt>{name}</dt><dd>{value}</dd></Fragment>)}</dl>
    {year === '2027' && row.scenario_values_m && <table><thead><tr><th>工况</th><th>交点或实测距离 (m)</th><th>工程估算 (m)</th><th>按 0 m 估算笔数</th></tr></thead>
      <tbody>{Object.entries(row.scenario_values_m).map(([scene, value]) =>
        <tr key={scene}><td>{scene.replace('oncoming_', '对向 ').replace('following_', '跟车 ')} m</td>
          <td>{ppt(value)}</td><td>{ppt(row.scenario_estimates_m?.[scene])}</td>
          <td>{report?.measurement_details?.[scene]?.[itemId]?.zero_filled_samples ?? '—'}</td></tr>)}</tbody></table>}
    {glare?.weight1_cells?.length > 0 && <details><summary>权重为 1 的分区</summary>
      <table><thead><tr><th>行</th><th>列</th><th>光通量 (lm)</th><th>加密前后差值 (lm)</th></tr></thead>
        <tbody>{glare.weight1_cells.map(cell => <tr key={cell.row + '-' + cell.column}>
          <td>{cell.row}</td><td>{cell.column}</td><td>{cell.flux_lm.toFixed(6)}</td><td>{cell.grid_delta_lm.toFixed(6)}</td>
        </tr>)}</tbody></table></details>}
    {report && details && <details><summary>测量明细</summary><pre>{JSON.stringify(details, null, 2)}</pre></details>}
  </Dialog>;
}

function Summary({report, items}) {
  const complete = report?.complete;
  const regulationComplete = report?.regulation_complete ?? complete;
  const estimateCount = report?.items.filter(row => row.status === 'estimated').length ?? 0;
  const assessed = report?.items.filter(row => row.score != null).length ?? 0;
  return <div className="metrics">
    <div className="metric lead">
      <span id="ppt-label">{complete ? 'PPT 整车总分' : 'PPT 已评小计'}</span>
      <strong id="ppt-score">{ppt(complete ? report.total : report?.known_subtotal)}</strong>
      <small>{estimateCount ? '含 ' + estimateCount + ' 项未达阈值的工程估算' : '光学分项保留三位'}</small>
    </div>
    <div className="metric">
      <span id="reg-label">{regulationComplete ? '规程整车总分' : '规程已评小计'}</span>
      <strong id="reg-score">{regulation(regulationComplete ? report.regulation_total : report?.regulation_known_subtotal)}</strong>
      <small>光学分项保留两位</small>
    </div>
    <div className="metric">
      <span>评定进度</span><strong id="progress-count">{assessed} / {items.length}</strong>
      {estimateCount > 0 && <small>其中 {estimateCount} 项仅供工程估算</small>}
      <div className="progress-track"><i id="progress-bar" style={{width: (items.length ? 100 * assessed / items.length : 0) + '%'}} /></div>
    </div>
  </div>;
}

function ScoreRow({row, assessed, onSelect}) {
  const glare = row.group === 'penalty' && Object.hasOwn(glareDetails, row.id.split('.').at(-1));
  const source = glare || row.value_source === 'default' || row.status === 'estimated' ? sourceLabel(row) : null;
  const cells = [
    assessed ? ppt(row.value_m) : '—',
    assessed && row.score == null ? '未评定' : ppt(assessed ? row.score : null),
    assessed && row.status === 'estimated' ? '待补实测' : regulation(assessed ? row.regulation_score : null),
    (row.min_score ?? 0) + ' ～ ' + row.max_score
  ];
  return <tr data-row={row.id}>
    <td><button className="row-link" onClick={() => onSelect(row.id)}>{row.label}</button>
      {assessed && source && <small>{source}</small>}
    </td>
    {cells.map((value, i) => <td key={i} className={value === '未评定' || value === '—' ? 'pending' : undefined}>{value}</td>)}
  </tr>;
}

function tableNote(report, visibleRows) {
  if (!visibleRows) return '当前筛选下没有项目。';
  if (!report) return '输入准备好后，点击「计算评分」。';
  const pending = report.items.filter(row => row.score == null).length;
  const engineeringOnly = report.items.filter(row => row.status === 'estimated').length;
  const defaults = report.items.filter(row => row.value_source === 'default').length;
  let note = engineeringOnly ? '有 ' + engineeringOnly + ' 项仅计入 PPT 工程估算，规程列仍有 ' + report.regulation_unassessed_count + ' 项待评定。点击项目名称可查看各工况。'
    : report.complete ? '所有分项已完成评定。点击项目名称可查看计算依据。'
    : '尚有 ' + pending + ' 项未评定。已评小计仅汇总已取得的分数。';
  if (defaults) note += ' 其中 ' + defaults + ' 项采用模板默认 0 分。';
  return note;
}

function CurrentScores({report, items, year, filter, setFilter}) {
  const [selectedId, select] = useState(null);
  const selected = selectedId && items.find(row => row.id === selectedId);
  const visible = items.filter(row => filter === 'all' || row.group === filter ||
    (filter === 'pending' && (!report || row.score == null || row.status === 'estimated')));
  return <>
    <Summary report={report} items={items} />
    <div className="card score-card">
      <div className="card-head"><h3>分项明细</h3><ScoreFilter id="filter" value={filter} onChange={setFilter} /></div>
      <div className="table-wrap"><table>
        <thead><tr><th>评价项目</th><th>测量值 (m)</th><th>PPT 得分</th><th>规程得分</th><th>分值范围</th></tr></thead>
        <tbody id="rows">{Object.entries(globalThis.CNCAPProject.groups).map(([group, name]) => {
          const groupItems = visible.filter(row => row.group === group);
          if (!groupItems.length) return null;
          return <Fragment key={group}>
            <tr className="group"><th colSpan={5}>{name}
              {report?.base_subtotals?.[group] != null &&
                <small>小计 {ppt(report.base_subtotals[group])} / {regulation(report.regulation_base_subtotals[group])}</small>}
            </th></tr>
            {groupItems.map(row => <ScoreRow key={row.id} row={row} assessed={Boolean(report)} onSelect={select} />)}
          </Fragment>;
        })}</tbody>
      </table></div>
      <div id="table-note" className="table-note" role="status">{tableNote(report, visible.length)}</div>
    </div>
    {selected && <ItemDetails row={selected} year={year} report={report} onClose={() => select(null)} />}
  </>;
}

function cellClass(column, metric, unavailable) {
  return [metric === 'value_m' && 'edition-start', column === 'delta' && 'difference', unavailable && 'unavailable']
    .filter(Boolean).join(' ');
}

function ComparisonTable({outcomes, filter}) {
  const {viewSections, metrics, columns, errorMessage} = globalThis.CNCAPComparison;
  const sections = viewSections(outcomes, filter);
  return <>
    {['2024', '2027'].filter(year => outcomes[year]?.error).map(year =>
      <p key={year} className="comparison-error">C-NCAP {year} 计算失败：{errorMessage(outcomes[year])}</p>)}
    {!sections.size ? <p>当前筛选下没有分项。</p> :
      <div className="table-wrap comparison-scroll"><table className="comparison-table" aria-label="C-NCAP 2024 与 2027 评分对照">
        <thead>
          <tr><th scope="col" rowSpan={2}>评价项目</th>
            {['C-NCAP 2024', 'C-NCAP 2027', '差值（2027 − 2024）'].map(name => <th key={name} scope="colgroup" colSpan={3}>{name}</th>)}
          </tr>
          <tr>{columns.flatMap(column => metrics.map(([metric, name]) =>
            <th key={column + metric} scope="col" className={cellClass(column, metric)}>{name}</th>))}</tr>
        </thead>
        {Array.from(sections, ([name, rows]) => <tbody key={name}>
          <tr className="group"><th scope="rowgroup" colSpan={10}>{name}</th></tr>
          {rows.map(row =>
            <tr key={row.id} data-group={row.group} data-item={row.id} data-edition={row.edition}
              className={row.group === 'summary' ? 'summary-row' : undefined}>
              <th scope="row">{row.label}{row.note && <small className="comparison-note">{row.note}</small>}</th>
              {row.cells.map(({column, metric, text, unavailable}) => <td key={column + metric}
                data-edition={column} data-metric={metric} className={cellClass(column, metric, unavailable)}>{text}</td>)}
            </tr>)}
        </tbody>)}
      </table></div>}
  </>;
}

export default function Results({project, preview, outcomes, comparing, busy, onSwitchView, exportMenu}) {
  const {year, hasAdb} = project;
  const report = outcomes[year]?.report;
  const items = report?.items ?? preview?.items ?? [];
  const [filter, setFilter] = useState('all');
  const [comparisonFilter, setComparisonFilter] = useState('all');
  useEffect(() => {
    if (!hasAdb) {
      setFilter(current => current === 'adb' ? 'all' : current);
      setComparisonFilter(current => current === 'adb' ? 'all' : current);
    }
  }, [year, hasAdb]);

  return <section className="results" aria-labelledby="results-heading">
    <div className="result-heading">
      <div className="result-title"><h2 id="results-heading">评分结果</h2>
        <span id="result-version">C-NCAP {comparing ? '2024 / 2027' : year}{hasAdb ? ' · ADB' : ''}</span>
      </div>
      <div className="view-switch" role="group" aria-label="评分视图">
        <button id="show-current" aria-pressed={!comparing} aria-controls="current-view" onClick={() => onSwitchView(false)}>当前版本</button>
        <button id="show-comparison" aria-pressed={comparing} aria-controls="comparison-view" onClick={() => onSwitchView(true)}>两版对照</button>
      </div>
      {exportMenu}
    </div>
    <div id="current-view" hidden={comparing}>
      {!comparing && <CurrentScores report={report} items={items} year={year} filter={filter} setFilter={setFilter} />}
    </div>
    <section id="comparison-view" className="card score-card" aria-labelledby="comparison-heading" hidden={!comparing}>
      <div className="card-head"><h3 id="comparison-heading">两版评分对照</h3>
        <ScoreFilter id="comparison-filter" value={comparisonFilter} onChange={setComparisonFilter} />
      </div>
      <small className="comparison-scroll-hint">左右滚动查看两版数值和差值</small>
      <div id="comparison-content">{comparing && (outcomes['2024'] && outcomes['2027'] ?
        <ComparisonTable outcomes={outcomes} filter={comparisonFilter} /> :
        <p className="table-note">{busy ? '正在按两个版本分别计算…' : '点击「计算评分」，查看当前输入在两个版本下的结果。'}</p>)}</div>
    </section>
  </section>;
}
