import React, {useRef, useState} from 'react';
import GeometryDialog from './GeometryDialog.jsx';
import {OemControls, OemLampPresets, OemMeasurements} from './Oem.jsx';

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
  const sidePositions = P.sides.map(side => {
    const {side_m} = P.vehicleMount(pair[side]);
    return side_m > 0 ? '+' + side_m : String(side_m);
  });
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
    {project.year === 'iasi2026' && P.sides.filter(side => pair[side].ies).length === 1 &&
      <p className="field-note">请补选另一侧 IES 以计算该灯组。其他完整灯组和已录入的实测值可单独评分。</p>}
    <div className="positions">
      <small>Y 左 / 右 {sidePositions.join(' / ')} m · 高 {heights} m</small>
      <button className="mini" data-geometry={beam} onClick={() => editGeometry(beam)}>安装坐标</button>
    </div>
  </details>;
}

function OpticsOptions({project, onChange}) {
  const options = project.options;
  return <details id="optics-options" hidden={project.year === '2024'}>
    <summary>路照计算设置</summary>
    <div className="form-grid" id="optics-form">{optionFields.map(([key, label]) => {
      if (key === 'projection_1_5m' && (!project.hasAdb || project.year === 'oem')) return null;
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
    <p id="measurement-note" className="field-note">输入已确认的实测距离或宽度，单位为米。已分配 IES 时，路口和弯道宽度可用实测值覆盖。
      {project.year === '2027' && project.hasAdb &&
        'ADB 请按工况补录分项实测距离，留空的分项继续使用该工况的 IES。系统按六个工况的平均值评分。'}
    </p>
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

function NumericEvidenceField({field, value, save}) {
  const [enteringNumber, setEnteringNumber] = useState(typeof value === 'number');
  const id = 'evidence-' + field.key;
  const choices = field.bands ?? [];
  const hasSelector = choices.length > 0 || Boolean(field.special);
  const numeric = !hasSelector || typeof value === 'number' || (value == null && enteringNumber);
  const area = field.key === 'position_lamp_area_cm2';
  const glareFlux = field.key === 'basic_glare_lm' || field.key === 'adb_glare_lm';
  const caption = field.label + (field.unit ? ' (' + field.unit + ')' : '');
  return <>
    {hasSelector && <label>{caption}<select id={id} value={numeric ? 'numeric' : value ?? ''}
      aria-describedby={area ? id + '-hint' : undefined} onChange={event => {
        const choice = event.target.value;
        setEnteringNumber(choice === 'numeric');
        save(choice === '' || choice === 'numeric' ? undefined : choice);
      }}>
      <option value="">{glareFlux ? '自动（使用对应工况 IES）' : area ? '未填写（按两档核对）' : '待补资料'}</option>
      {choices.map(band => <option key={band.value} value={band.value}>{band.label}</option>)}
      {field.special && !choices.some(band => band.value === field.special) &&
        <option value={field.special}>{specialLabels[field.special]}</option>}
      <option value="numeric">录入实测值</option>
    </select></label>}
    {numeric && <label>{hasSelector ? '实测值' + (field.unit ? ' (' + field.unit + ')' : '') : caption}
      <input type="number" id={hasSelector ? id + '-number' : id} step={field.type === 'integer' ? '1' : 'any'}
        aria-label={hasSelector ? field.label + '实测值' : undefined}
        defaultValue={typeof value === 'number' ? value : ''}
        placeholder={field.unit ? '单位 ' + field.unit : '待补'}
        onChange={event => save(optionalNumber(event.target))} />
    </label>}
    {area && <p className="field-note" id={id + '-hint'}>两档眩光判定相同时，面积可留空。点击眩光分项可查看判分原因。</p>}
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
    const reflector = field.key === 'reflector_masked';
    return <label>{caption}<select id={id} value={value == null ? '' : String(value)} onChange={event => {
      const choice = event.target.value;
      save(choice === '' ? undefined : choice === 'true');
    }}>
      <option value="">待补资料</option>
      <option value="true">{reflector ? '检测到遮蔽' : '是 / 通过'}</option>
      <option value="false">{reflector ? '未检测到遮蔽' : '否 / 未通过'}</option>
    </select></label>;
  }
  return <NumericEvidenceField field={field} value={value} save={save} />;
}

function Evidence({project, onChange}) {
  const P = globalThis.CNCAPProject;
  const evidence = project.evidence[project.year];
  return <>
    <p id="evidence-note" className="field-note">{project.year === '2024'
      ? '基础近光眩光使用左右近光 IES' + (project.hasAdb ? '，ADB 眩光使用对向 50 m 工况的左右灯 IES' : '') +
        '。选择分数或「待评定」可覆盖自动结果，选回「自动」可恢复估算。其他加扣分项默认 0 分。'
      : '按审核或试验记录选择对应档位，也可录入实测值。眩光通量留空时使用对应工况的 IES 估算。'}</p>
    <div id="evidence-fields">{P.fields(project).map(field => <div className="field-row" key={field.key}>
      <EvidenceField field={field} value={evidence[field.key]} save={value => {
        setOptionalValue(evidence, field.key, value);
        onChange();
      }} />
    </div>)}</div>
  </>;
}

export function LampPanel({project, onChange, notify, children}) {
  const P = globalThis.CNCAPProject;
  const isOem = project.year === 'oem';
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
    if (['2024', '2027'].includes(project.year) && added.some(file => /line[1-6]/i.test(file))) notices.push('请按采集记录核对 ADB 工况对应的配光。');
    notify(notices.join(' '));
  }

  return <>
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
        : '车辆安装坐标（m）：X 向前，Y 向左，Z 向上。'}</div>
      {isOem && <OemLampPresets key={project.oem.brand} project={project} onChange={onChange} />}
      <div id="lamp-groups">{P.active(project).map(beam => <LampGroup key={beam} project={project}
        beam={beam} references={references} pickFile={pickFile} editGeometry={setGeometryBeam} onChange={onChange} />)}</div>
      {children}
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
  </>;
}

export default function Inputs({project, onChange, notify}) {
  const isOem = project.year === 'oem';
  const inputTabs = isOem ? [['lamps', '灯具配光'], ['conditions', '测量条件'], ['measurements', '实测值']] : tabs;
  const [selectedTab, setTab] = useState('lamps');
  const tab = inputTabs.some(([key]) => key === selectedTab) ? selectedTab : 'lamps';
  return <aside className="card inputs" aria-labelledby="inputs-heading">
    <div className="card-head"><h2 id="inputs-heading">评价输入</h2><small id="input-edition">{isOem ? '企业标准' : project.year + ' 版输入'}</small></div>
    <div className="input-tabs" role="group" aria-label="输入类别">{inputTabs.map(([key, label]) =>
      <button key={key} data-tab={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label}</button>)}</div>
    <section id="lamp-panel" hidden={tab !== 'lamps'}>
      <LampPanel project={project} onChange={onChange} notify={notify}>
        <OpticsOptions project={project} onChange={onChange} />
      </LampPanel>
    </section>
    <section id="measurement-panel" hidden={tab !== 'measurements'}>
      {isOem ? <OemMeasurements key={project.oem.brand} project={project} onChange={onChange} /> :
        <Measurements project={project} onChange={onChange} />}
    </section>
    {isOem ? <section id="oem-conditions" hidden={tab !== 'conditions'}>
      <OemControls key={project.oem.brand} project={project} onChange={onChange} />
    </section> : <section id="evidence-panel" hidden={tab !== 'evidence'}>
      <Evidence key={project.year} project={project} onChange={onChange} />
    </section>}
  </aside>;
}
