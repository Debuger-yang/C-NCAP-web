import React, {useState} from 'react';
import {Dialog} from './Dialog.jsx';

const coordinates = [
  ['front_m', '纵向 X · 向前为正 (m)'],
  ['side_m', '横向 Y · 向左为正 (m)'],
  ['height_m', '高度 Z · 向上为正 (m)'],
  ['yaw_deg', '右偏角 (°)'],
  ['pitch_deg', '上仰角 (°)']
];

export default function GeometryDialog({project, beam, onApply, onClose}) {
  const P = globalThis.CNCAPProject;
  const pair = project.lamps[beam];
  const [draft, setDraft] = useState(() => Object.fromEntries(P.sides.map(side => {
    const lamp = pair[side];
    return [side, {...P.vehicleMount(lamp), yaw_deg: lamp.yaw_deg, pitch_deg: lamp.pitch_deg}];
  })));
  const [width, setWidth] = useState(() => String(Math.abs(draft.left.side_m - draft.right.side_m)));
  const [height, setHeight] = useState(() => String(draft.left.height_m));
  const [symmetricError, setSymmetricError] = useState('');

  function fillPair(event) {
    const spacing = Number(width), z = Number(height);
    if (width.trim() === '' || !Number.isFinite(spacing) || spacing < 0 || height.trim() === '' || !Number.isFinite(z) || z <= 0) {
      setSymmetricError('请填写非负的两灯间距和大于零的高度。');
      return;
    }
    setSymmetricError('');
    setDraft(previous => ({
      left: {...previous.left, side_m: spacing / 2, height_m: z},
      right: {...previous.right, side_m: -spacing / 2, height_m: z}
    }));
    event.currentTarget.closest('details').open = false;
  }

  function apply(event) {
    event.preventDefault();
    for (const side of P.sides) {
      const input = event.currentTarget.elements['pos-' + side + '-height_m'];
      if (input.valueAsNumber <= 0) {
        input.setCustomValidity('安装高度必须大于零');
        input.reportValidity();
        input.setCustomValidity('');
        return;
      }
    }
    for (const side of P.sides) {
      const position = Object.fromEntries(coordinates.map(([field]) => [field, Number(draft[side][field])]));
      Object.assign(pair[side], P.roadMount(position), {yaw_deg: position.yaw_deg, pitch_deg: position.pitch_deg});
    }
    onApply();
  }

  return <Dialog title={P.beamName(beam) + ' · 安装坐标'} onClose={onClose}>
    <p>{project.year === 'iasi2026'
      ? '采用 LucidShape 车辆 ISO 坐标。原点为前保险杠中心的地面投影，灯位在保险杠后方时 X 填负数。'
      : '采用 LucidShape 车辆 ISO 坐标。横向以车身中心线为零，左灯 Y 通常为正，右灯 Y 通常为负。'}</p>
    <details>
      <summary>按对称布置填写</summary>
      <div className="form-grid">
        <label>两灯总间距 (m)<input id="sym-width" type="number" step="any" min="0" value={width}
          onChange={event => setWidth(event.target.value)} /></label>
        <label>安装高度 (m)<input id="sym-height" type="number" step="any" value={height}
          onChange={event => setHeight(event.target.value)} /></label>
      </div>
      <button type="button" onClick={fillPair}>填入两侧灯位</button>
      {symmetricError && <span className="small" role="alert"> {symmetricError}</span>}
    </details>
    <form onSubmit={apply}>
      {P.sides.map(side => <React.Fragment key={side}>
        <h3>{side === 'left' ? '左灯' : '右灯'}</h3>
        <div className="form-grid">{coordinates.map(([field, label]) => {
          const id = 'pos-' + side + '-' + field;
          return <label key={field}>{label}
            <input id={id} name={id} type="number" step="any" required value={draft[side][field]}
              onChange={event => {
                event.target.setCustomValidity('');
                const value = event.target.value;
                setDraft(previous => ({...previous, [side]: {...previous[side], [field]: value}}));
              }} />
          </label>;
        })}</div>
      </React.Fragment>)}
      <button type="submit" className="primary">应用灯位</button>
    </form>
  </Dialog>;
}
