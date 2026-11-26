/* Schedule one or both editions against a single snapshot of the project. */
(() => {
  'use strict';

  function prepareBatch(project, years) {
    const model = globalThis.CNCAPProject;
    const jobs = years.map(year => {
      try {
        return {year, config: model.config({...project, year})};
      } catch (error) {
        return {year, error: error.message};
      }
    });
    if (!jobs.some(job => job.config)) return [jobs, []];

    try {
      const references = [...new Set(model.lampReferences(project))];
      const sources = references.map(reference => {
        const path = model.resolve(project.assets, reference, references);
        return {reference, path, file: project.assets.get(path)};
      });
      return [jobs, sources];
    } catch (error) {
      // A missing shared lamp affects both editions; retain earlier edition-specific errors.
      for (const job of jobs) job.error ??= error.message;
      return [jobs, []];
    }
  }

  function bundledWorkerSource() {
    const scripts = Array.from(globalThis.document?.querySelectorAll?.('script[data-engine]') ?? []);
    if (!scripts.length || scripts.some(script => script.src)) return null;
    return scripts.map(script => script.textContent).join('\n') +
      '\nself.onmessage = globalThis.handleCNCAPWorkerMessage;';
  }

  function deploymentWorkerURL(reference) {
    const page = globalThis.document;
    const value = reference ?? page?.querySelector?.('meta[name="cncap-worker"]')?.content;
    if (!value || !page?.baseURI) return null;
    const origin = new URL(page.location?.href ?? page.baseURI);
    const url = new URL(value, page.baseURI);
    return /^https?:$/.test(origin.protocol) && url.origin === origin.origin ? url.href : null;
  }

  function createWorker(url, source) {
    if (url) return new Worker(url);
    const blobURL = URL.createObjectURL(new Blob([source], {type: 'text/javascript'}));
    try {
      return new Worker(blobURL);
    } finally {
      URL.revokeObjectURL(blobURL);
    }
  }

  globalThis.createCNCAPCalculationSession = function({workerURL, workerSource = bundledWorkerSource()} = {}) {
    const externalURL = deploymentWorkerURL(workerURL);
    let active = null;

    function cancel() {
      active?.cancel();
    }

    function run(project, years = [project.year]) {
      cancel();
      return new Promise((resolve, reject) => {
        const task = {worker: null, timer: null, cancel: () => settle(null)};
        active = task;

        function settle(outcomes, error) {
          // A late fallback or worker completion must never clear a newer task.
          if (active !== task) return;
          active = null;
          clearTimeout(task.timer);
          if (task.worker) {
            task.worker.onmessage = null;
            task.worker.onerror = null;
            task.worker.onmessageerror = null;
            task.worker.terminate();
          }
          if (error) reject(error);
          else resolve(outcomes);
        }

        try {
          const batch = prepareBatch(project, years);
          if ((externalURL || workerSource) && batch[1].length && typeof Worker !== 'undefined') {
            task.worker = createWorker(externalURL, workerSource);
            task.worker.onmessage = ({data}) => settle(data.outcomes, data.error && Error(data.error));
            task.worker.onerror = event => settle(null, Error(event.message || '后台计算出错'));
            task.worker.onmessageerror = () => settle(null, Error('无法读取后台计算结果'));
            task.worker.postMessage(batch);
          } else {
            // Yield once so the busy state can paint before measuring on the main thread.
            task.timer = setTimeout(async () => {
              try {
                settle(await globalThis.runCNCAPBatch(...batch));
              } catch (error) {
                settle(null, error);
              }
            }, 0);
          }
        } catch (error) {
          settle(null, error);
        }
      });
    }

    return {run, cancel, get busy() { return active !== null; }};
  };
})();
