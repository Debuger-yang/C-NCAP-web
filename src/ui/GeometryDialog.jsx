import React, {useState} from 'react';
import {Dialog} from './Dialog.jsx';

const coordinates = [
  ['x_m', '横向 x (m)'],
  ['y_m', '纵向 y (m)'],
  ['z_m', '安装高度 z (m)'],
  ['yaw_deg', '右偏角 (°)'],
  ['pitch_deg', '上仰角 (°)']
];

export default function GeometryDialog({project, beam, onApply, onClose}) {
  const P = globalThis.CNCAPProject;
  const pair = project.lamps[beam];
  const [draft, setDraft] = useState(() => ({left: {...pair.left}, right: {...pair.right}}));
  const [halfWidth, setHalfWidth] = useState(String(Math.abs(pair.left.x_m)));
  const [height, setHeight] = useState(String(pair.left.z_m));
  const [symmetricError, setSymmetricError] = useState('');

  function fillPair(event) {
    const x = Number(halfWidth), z = Number(height);
    if (halfWidth.trim() === '' || !Number.isFinite(x) || x < 0 || !Number.isFinite(z) || z <= 0) {
      setSymmetricError('请填写非负半距和大于零的高度。');
      return;
    }
    setSymmetricError('');
    setDraft(previous => ({
      left: {...previous.left, x_m: -x, z_m: z},
      right: {...previous.right, x_m: x, z_m: z}
    }));
    event.currentTarget.closest('details').open = false;
  }

  function apply(event) {
    event.preventDefault();
    for (const side of P.sides) {
      const input = event.currentTarget.elements['pos-' + side + '-z_m'];
      if (input.valueAsNumber <= 0) {
        input.setCustomValidity('安装高度必须大于零');
        input.reportValidity();
        input.setCustomValidity('');
        return;
      }
    }
    for (const side of P.sides) {
      for (const [field] of coordinates) pair[side][field] = Number(draft[side][field]);
    }
    onApply();
  }

  return <Dialog title={P.beamName(beam) + ' · 安装坐标'} onClose={onClose}>
    <p>以车身中心线为基准，x 向右、y 向前、z 向上。</p>
    <details>
      <summary>按对称布置填写</summary>
      <div className="form-grid">
        <label>距中心线 (m)<input id="sym-half" type="number" step="any" value={halfWidth}
          onChange={event => setHalfWidth(event.target.value)} /></label>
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
