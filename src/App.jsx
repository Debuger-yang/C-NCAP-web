import React, {useMemo} from 'react';
import {createRoot} from 'react-dom/client';
import Inputs from './ui/Inputs.jsx';
import Results from './ui/Results.jsx';
import {ExportMenu, ProjectActions} from './ui/FileActions.jsx';
import {useWorkbench} from './ui/useWorkbench.js';

function Workbench() {
  const {project, projectKey, busy, comparing, outcomes, notice, notify, inputChanged,
    calculate, selectRules, switchView, openProject} = useWorkbench();
  const preview = useMemo(() => globalThis.CNCAPProject.engine(project.year).calculate({
    has_adb: project.hasAdb
  }), [project.year, project.hasAdb]);
  return <>
    <header className="mast"><div className="wrap mast-inner">
      <div className="brand"><span className="beam-mark" aria-hidden="true"><i /></span>C-NCAP
        <span className="brand-divider" /><h1 className="brand-sub">整车灯光计算器</h1>
      </div>
      <ProjectActions project={project} openProject={openProject} notify={notify} />
    </div></header>
    <main className="wrap">
      <section className="settings card" aria-label="计算设置">
        <label>评价版本<select id="year" value={project.year} onChange={e => selectRules(e.target.value, project.hasAdb)}>
          <option value="2024">C-NCAP 2024</option><option value="2027">C-NCAP 2027</option>
        </select></label>
        <label>灯光模式<select id="mode" value={project.hasAdb ? 'adb' : 'basic'} onChange={e => selectRules(project.year, e.target.value === 'adb')}>
          <option value="basic">近光 + 远光</option><option value="adb">近光 + 远光 + ADB</option>
        </select></label>
        <label className="project-name">项目名称<input id="project-name" autoComplete="off" placeholder="未命名项目"
          value={project.project} onChange={e => { project.project = e.target.value; inputChanged(); }} /></label>
        <button id="calculate" className="primary" disabled={busy} onClick={() => calculate()}>
          {busy ? '计算中…' : <><span aria-hidden="true">▶</span> 计算评分</>}
        </button>
      </section>
      <nav className="mobile-jump" aria-label="工作区导航"><a href="#inputs-heading">评价输入</a><a href="#results-heading">评分结果</a></nav>
      <div id="notice" role="status" aria-live="polite" className={notice?.error ? 'error' : undefined} hidden={!notice}>{notice?.text}</div>
      <div className="layout">
        <Inputs key={projectKey} project={project} onChange={inputChanged} notify={notify} />
        <Results project={project} preview={preview} outcomes={outcomes} comparing={comparing} busy={busy} onSwitchView={switchView}
          exportMenu={<ExportMenu project={project} outcomes={outcomes} comparing={comparing} notify={notify} />} />
      </div>
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<Workbench />);
