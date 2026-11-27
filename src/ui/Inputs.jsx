import React, {useRef, useState} from 'react';
import GeometryDialog from './GeometryDialog.jsx';

const tabs = [['lamps', '灯具配光'], ['measurements', '实测值'], ['evidence', '加扣分']];
const projections = [['radial', '径向 I/r²'], ['vertical', '垂直接收面'], ['horizontal', '水平接收面']];
const optionFields = [
  ['projection', '基础接收面'], ['projection_1_5m', 'ADB 1.5 m 接收面'],
  ['step_m', '扫描步长 (m)'], ['max_distance_m', '前向上限 (m)'], ['half_width_m', '横向半宽 (m)']
];
const specialLabels = {no_activation: '未激发', no_response: '无响应', not_masked: '未遮蔽'};

function optionalNumber(input) {
  return input.value === '' && !input.validity.badInput ? undefined : input.valueAsNumber;
}

function setOptionalValue(target, key, value) {
  if (value === undefined) delete target[key];
  else target[key] = value;
}

function resolvedLamp(assets, path, references) {
  if (!path) return null;
  try {
    return globalThis.CNCAPProject.resolve(assets, path, references);
  } catch {
    // A project can be opened before its referenced file is available.
    return null;
  }
}

function LampGroup({project, beam, references, pickFile, editGeometry, onChange}) {
  const P = globalThis.CNCAPProject;
  const pair = project.lamps[beam];
  const resolved = P.sides.map(side => resolvedLamp(project.assets, pair[side].ies, references));
  const assigned = resolved.filter(Boolean).length;
  const heights = pair.left.z_m === pair.right.z_m ? pair.left.z_m : pair.left.z_m + ' / ' + pair.right.z_m;
  return <details open={!P.scenes.includes(beam)}>
    <summary>{P.beamName(beam)}<small>{assigned} / 2</small></summary>
    {P.sides.map((side, i) => {
      const id = 'ies-' + beam + '-' + side;
      const label = side === 'left' ? '左灯' : '右灯';
      const path = pair[side].ies;
      return <div className="lamp-row" key={side}>
        <label htmlFor={id}>{label}</label>
        <select id={id} title={path || P.beamName(beam) + label} value={resolved[i] || path || ''}
          onChange={event => { pair[side].ies = event.target.value; onChange(); }}>
          <option value="">未选择 IES</option>
          {path && !resolved[i] && <option value={path}>待导入 · {path}</option>}
          {Array.from(project.assets.keys(), file => <option key={file} value={file}>{file}</option>)}
        </select>
        <button className="mini" aria-label={P.beamName(beam) + label + '选择 IES'}
          onClick={() => pickFile({beam, side})}>选择</button>
      </div>;
    })}
    <div className="positions">
      <small>x 左 / 右 {pair.left.x_m} / {pair.right.x_m} m · 高 {heights} m</small>
      <button className="mini" data-geometry={beam} onClick={() => editGeometry(beam)}>安装坐标</button>
    </div>
  </details>;
}

function OpticsOptions({project, onChange}) {
  const options = project.options;
  return <details id="optics-options" hidden={project.year === '2024'}>
    <summary>路照计算设置</summary>
    <div className="form-grid" id="optics-form">{optionFields.map(([key, label]) => {
      if (key === 'projection_1_5m' && !project.hasAdb) return null;
      const isProjection = key.startsWith('projection');
      return <label key={key}>{label}{isProjection
        ? <select id={'opt-' + key} value={options[key]} onChange={event => {
          options[key] = event.target.value;
          onChange();
        }}>{projections.filter(([value]) => key === 'projection' || value !== 'horizontal')
          .map(([value, text]) => <option key={value} value={value}>{text}</option>)}</select>
        : <input type="number" step="any" id={'opt-' + key} defaultValue={options[key]}
          placeholder="单位 m" onChange={event => { options[key] = event.target.valueAsNumber; onChange(); }} />}
      </label>;
    })}</div>
  </details>;
}

function Measurements({project, onChange}) {
  const P = globalThis.CNCAPProject;
  return <>
    <p id="measurement-note" className="field-note">输入已确认的实测距离或宽度，单位为米。已分配 IES 时，路口和弯道宽度可用实测值覆盖。</p>
    <div id="measurement-fields">{P.active(project).map(beam => <details key={beam} open={beam === 'low_beam'}>
      <summary>{P.beamName(beam)}</summary>
      {Object.entries(P.metricFields(project.year, beam)).map(([key, label]) =>
        <div className="field-row" key={key}><label>{label} (m)
          <input type="number" step="any" min="0" placeholder="单位 m" id={'value-' + beam + '-' + key}
            defaultValue={project.measurements[beam][key] ?? ''} onChange={event => {
              setOptionalValue(project.measurements[beam], key, optionalNumber(event.target));
              onChange();
            }} />
        </label></div>)}
    </details>)}</div>
  </>;
}

function EvidenceField({field, value, save}) {
  const id = 'evidence-' + field.key;
  const caption = field.label + (field.unit ? ' (' + field.unit + ')' : '');
  if (field.type === 'select') {
    const selected = value === undefined ? '' : value === null ? 'pending' : String(value);
    const glare = field.key === 'basic_glare' || field.key === 'adb_glare';
    return <label>{caption}<select id={id} value={selected} onChange={event => {
      const choice = event.target.value;
      save(choice === '' ? undefined : choice === 'pending' ? null : Number(choice));
    }}>
      <option value="">{glare ? '自动（IES 估算，无配光时模板默认 0 分）' : '模板默认 0 分'}</option>
      <option value="pending">待评定</option>
      {field.choices.map(n => <option value={String(n)} key={n}>{n.toFixed(3)} 分</option>)}
    </select></label>;
  }
  if (field.type === 'boolean') {
    return <label>{caption}<select id={id} value={value == null ? '' : String(value)} onChange={event => {
      const choice = event.target.value;
      save(choice === '' ? undefined : choice === 'true');
    }}>
      <option value="">待补资料</option><option value="true">是 / 通过</option><option value="false">否 / 未通过</option>
    </select></label>;
  }
  const special = Boolean(field.special && value === field.special);
  return <>
    {field.special && <select aria-label={field.label + '记录方式'} value={special ? field.special : 'numeric'}
      onChange={event => save(event.target.value === 'numeric' ? undefined : field.special)}>
      <option value="numeric">填写测量值</option><option value={field.special}>{specialLabels[field.special]}</option>
    </select>}
    <label>{caption}<input type="number" key={special ? 'unavailable' : 'numeric'} id={id}
      step={field.type === 'integer' ? '1' : 'any'} disabled={special}
      defaultValue={typeof value === 'number' ? value : ''}
      placeholder={field.unit ? '单位 ' + field.unit : '待补'}
      onChange={event => save(optionalNumber(event.target))} /></label>
  </>;
}

function Evidence({project, onChange}) {
  const P = globalThis.CNCAPProject;
  const evidence = project.evidence[project.year];
  return <>
    <p id="evidence-note" className="field-note">{project.year === '2024'
      ? '基础近光眩光使用左右近光 IES' + (project.hasAdb ? '，ADB 眩光使用对向 50 m 工况的左右灯 IES' : '') +
        '。选择分数或「待评定」可覆盖自动结果，选回「自动」可恢复估算。其他加扣分项默认 0 分。'
      : '按功能审核和实车试验记录填写。留空的必需项计为未评定。'}</p>
    <div id="evidence-fields">{P.fields(project).map(field => <div className="field-row" key={field.key}>
      <EvidenceField field={field} value={evidence[field.key]} save={value => {
        setOptionalValue(evidence, field.key, value);
        onChange();
      }} />
    </div>)}</div>
  </>;
}

export default function Inputs({project, onChange, notify}) {
  const P = globalThis.CNCAPProject;
  const [tab, setTab] = useState('lamps');
  const [geometryBeam, setGeometryBeam] = useState(null);
  const [dragging, setDragging] = useState(false);
  const iesPicker = useRef(null);
  const folderPicker = useRef(null);
  const target = useRef(null);
  const references = P.lampReferences(project);

  function pickFile(slot = null) {
    target.current = slot;
    iesPicker.current.multiple = slot === null;
    iesPicker.current.value = '';
    iesPicker.current.click();
  }

  function receive(files, slot) {
    const added = P.addFiles(project, files, slot);
    if (!added.length) {
      notify('所选内容中没有 .ies 配光文件。', true);
      return;
    }
    onChange();
    const notices = ['已载入 ' + added.length + ' 份 IES。请核对灯位和安装坐标。'];
    const names = Array.from(project.assets.keys(), file => P.basename(file).toLowerCase());
    if (new Set(names).size < names.length) notices.push('存在同名 IES，请按完整路径分别选择左右灯。');
    if (added.some(file => /line[1-6]/i.test(file))) notices.push('请按采集记录核对 ADB 工况对应的配光。');
    notify(notices.join(' '));
  }

  return <aside className="card inputs" aria-labelledby="inputs-heading">
    <div className="card-head"><h2 id="inputs-heading">评价输入</h2><small id="input-edition">{project.year} 版输入</small></div>
    <div className="input-tabs" role="group" aria-label="输入类别">{tabs.map(([key, label]) =>
      <button key={key} data-tab={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
    <section id="lamp-panel" hidden={tab !== 'lamps'}>
      <div className={'import-box' + (dragging ? ' drag' : '')} id="drop-zone"
        onDragOver={event => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => { event.preventDefault(); setDragging(false); receive(event.dataTransfer.files, null); }}>
        <strong>拖入 IES 配光文件</strong>
        <div className="actions">
          <button id="add-files" onClick={() => pickFile()}>选择文件</button>
          <button id="add-folder" onClick={() => { folderPicker.current.value = ''; folderPicker.current.click(); }}>选择文件夹</button>
        </div>
      </div>
      <div id="file-status" className="muted small">{project.assets.size
        ? '已载入 ' + project.assets.size + ' 份 IES。可在下方调整灯位分配。'
        : '距离单位为米，横向坐标左负右正。'}</div>
      <div id="lamp-groups">{P.active(project).map(beam => <LampGroup key={beam} project={project}
        beam={beam} references={references} pickFile={pickFile} editGeometry={setGeometryBeam} onChange={onChange} />)}</div>
      <OpticsOptions project={project} onChange={onChange} />
    </section>
    <section id="measurement-panel" hidden={tab !== 'measurements'}>
      <Measurements project={project} onChange={onChange} />
    </section>
    <section id="evidence-panel" hidden={tab !== 'evidence'}>
      <Evidence key={project.year} project={project} onChange={onChange} />
    </section>
    {geometryBeam && <GeometryDialog project={project} beam={geometryBeam} onClose={() => setGeometryBeam(null)}
      onApply={() => {
        setGeometryBeam(null);
        onChange();
        notify(P.beamName(geometryBeam) + '安装坐标已更新。');
      }} />}
    <input id="ies-picker" type="file" ref={iesPicker} accept=".ies" multiple hidden onChange={event => {
      receive(event.target.files, target.current);
      target.current = null;
    }} />
    <input id="folder-picker" type="file" ref={folderPicker} webkitdirectory="" multiple hidden
      onChange={event => receive(event.target.files, null)} />
  </aside>;
}
