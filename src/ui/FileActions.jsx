import React, {useEffect, useRef, useState} from 'react';

function filePrefix(project, edition = project.year) {
  if (edition === 'oem') return [project.project.trim(),globalThis.OEMLighting.brands[project.oem.brand].sheet]
    .filter(Boolean).join('-').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_');
  if (edition === 'iasi2026') edition = 'C-IASI-2026';
  if (edition === 'C-IASI-2026' && !project.project.trim()) return edition;
  return (project.project.trim() || 'C-NCAP').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_') + '-' + edition;
}
function download(name, blob) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function json(value) {
  return new Blob([JSON.stringify(value, null, 2)], {type: 'application/json;charset=utf-8'});
}

export function ProjectActions({project, openProject, notify}) {
  const picker = useRef(null);
  async function save() {
    try {
      const name = filePrefix(project);
      download(name + '-项目.json', json(await globalThis.CNCAPProject.portable(project)));
      notify('项目已导出，包含各评价版本的输入和已导入的 IES。');
    } catch (error) {
      notify('项目保存失败：' + error.message, true);
    }
  }
  return <div className="actions">
    <button id="open-project" onClick={() => picker.current.click()}>导入项目</button>
    <button id="save-project" onClick={save}>保存项目</button>
    <input id="project-picker" type="file" accept=".json,application/json" ref={picker} hidden
      onChange={event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (file) openProject(file);
      }} />
  </div>;
}

export function ExportMenu({project, outcomes, comparing, notify}) {
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  const report = outcomes[project.year]?.report;
  const enabled = comparing ? Object.values(outcomes).some(entry => entry.report) : Boolean(report);
  useEffect(() => { setOpen(false); }, [outcomes, comparing]);
  useEffect(() => {
    if (!open) return undefined;
    const dismiss = event => {
      if (!wrapper.current?.contains(event.target)) setOpen(false);
    };
    const escape = event => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('click', dismiss);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('click', dismiss);
      document.removeEventListener('keydown', escape);
    };
  }, [open]);
  function save(format) {
    const name = comparing ? filePrefix(project, '2024-2027') + '-对照' : filePrefix(project) + '-评分';
    try {
      if (format === 'xlsx') {
        const excel = globalThis.CNCAPExport;
        const bytes = comparing ? excel.comparisonXlsx(outcomes) : excel.xlsx(report);
        download(name + '.xlsx', new Blob([bytes], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
        }));
      } else {
        const data = comparing ? {project: project.project, has_adb: project.hasAdb, editions: outcomes} : report;
        download(name + '.json', json({...data, lamp_coordinates: globalThis.CNCAPExport.lampCoordinates}));
      }
    } catch (error) {
      notify('导出失败：' + error.message, true);
    } finally {
      setOpen(false);
    }
  }
  return <div className="export-wrap" ref={wrapper}>
    <button id="export" disabled={!enabled} aria-expanded={open} aria-controls="export-menu" onClick={() => setOpen(!open)}>
      {comparing ? '导出对照' : '导出结果'} <span aria-hidden="true">⌄</span>
    </button>
    <div id="export-menu" hidden={!enabled || !open}>
      <button id="export-xlsx" onClick={() => save('xlsx')}>Excel 工作簿 (.xlsx)</button>
      <button id="export-json" onClick={() => save('json')}>评分明细 (.json)</button>
    </div>
  </div>;
}
