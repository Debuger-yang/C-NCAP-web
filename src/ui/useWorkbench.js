import {useEffect, useRef, useState} from 'react';

const Project = globalThis.CNCAPProject;
const editions = ['2024', '2027'];

export function useWorkbench() {
  const [project, setProject] = useState(Project.fresh);
  const [projectKey, setProjectKey] = useState(0);
  const [comparing, setComparing] = useState(false);
  const [outcomes, setOutcomes] = useState({});
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [session] = useState(() => globalThis.createCNCAPCalculationSession());
  const revision = useRef(0);

  useEffect(() => () => {
    ++revision.current;
    session.cancel();
  }, [session]);

  function notify(text, error = false) {
    setNotice(text ? {text, error} : null);
  }

  function inputChanged() {
    ++revision.current;
    session.cancel();
    setBusy(false);
    setOutcomes({});
    setNotice(null);
    // The editable project model owns its File objects, lamp pairs and field values.
    setProject(current => ({...current}));
  }

  async function calculate(nextProject = project, compare = comparing) {
    const request = ++revision.current;
    setOutcomes({});
    setNotice(null);
    setBusy(true);
    try {
      const result = await session.run(nextProject, compare && editions.includes(nextProject.year) ? editions : [nextProject.year]);
      if (result && revision.current === request) {
        setOutcomes(result);
        return result;
      }
    } catch (error) {
      if (revision.current === request) notify(error.message, true);
    } finally {
      if (revision.current === request) setBusy(false);
    }
    return null;
  }

  function selectRules(year, hasAdb) {
    const next = {...project, year};
    Project.setMode(next, hasAdb);
    if (!editions.includes(year)) setComparing(false);
    setProject(next);
    calculate(next);
  }

  function switchView(compare) {
    if (compare === comparing) return;
    setComparing(compare);
    setNotice(null);
    if (compare && !editions.every(year => outcomes[year])) calculate(project, true);
  }

  async function openProject(file) {
    const request = ++revision.current;
    session.cancel();
    setBusy(false);
    try {
      const text = await file.text();
      if (revision.current !== request) return;
      const next = Project.open(JSON.parse(text.replace(/^\uFEFF/, '')), project.year, project.assets);
      setProject(next);
      setProjectKey(key => key + 1);
      if (!editions.includes(next.year)) setComparing(false);
      const result = await calculate(next);
      if (result?.[next.year]?.report) notify('已载入项目 ' + (next.project || file.name) + '，按 ' +
        (next.year === 'oem' ? globalThis.OEMLighting.brands[next.oem.brand].sheet :
          next.year === 'iasi2026' ? 'C-IASI 2026' : 'C-NCAP ' + next.year) + ' 评算。');
    } catch (error) {
      if (revision.current === request) notify('项目导入失败：' + error.message, true);
    }
  }

  const failure = !comparing && outcomes[project.year]?.error;
  return {
    project, projectKey, busy, comparing, outcomes,
    notice: notice ?? (failure ? {text: failure, error: true} : null),
    notify, inputChanged, calculate, selectRules, switchView, openProject
  };
}
