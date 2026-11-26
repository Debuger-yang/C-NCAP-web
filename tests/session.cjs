'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
require('../src/engine/scoring-common.js');
require('../src/engine/optics.js');
require('../src/engine/version24.js');
require('../src/engine/version27.js');
require('../src/project.js');
require('../src/engine/runtime.js');
require('../src/calculation-session.js');

test('a superseded main-thread read settles promptly and cannot replace a newer result', async t => {
  let didStart, finishFirst;
  const started = new Promise(resolve => { didStart = resolve; });
  const firstBatch = new Promise(resolve => { finishFirst = resolve; });
  const calculate = globalThis.runCNCAPBatch;
  t.mock.method(globalThis, 'runCNCAPBatch', (jobs, sources) => {
    if (jobs[0].year === '2024') {
      didStart();
      return firstBatch;
    }
    return calculate(jobs, sources);
  });
  const session = createCNCAPCalculationSession({workerSource: null});
  const project = CNCAPProject.fresh();
  const first = session.run(project, ['2024']);
  await started;
  project.measurements.low_beam.straight = 100;
  const next = session.run(project, ['2027']);
  project.measurements.low_beam.straight = 120;
  assert.equal(await first, null);
  finishFirst({stale: true});
  await Promise.resolve();
  assert.equal(session.busy, true);
  const results = await next;
  assert.equal(results['2027'].report.known_subtotal, 0.837);
  assert.equal(session.busy, false);
});

function setGlobal(t, key, value) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, key);
  Object.defineProperty(globalThis, key, {value, writable: true, configurable: true});
  t.after(() => {
    if (previous) Object.defineProperty(globalThis, key, previous);
    else delete globalThis[key];
  });
}

function recordWorkers(t) {
  const workers = [];
  class RecordingWorker {
    constructor(url) { this.url = url; workers.push(this); }
    postMessage(batch) { this.batch = batch; }
    terminate() { this.stopped = true; }
  }
  setGlobal(t, 'Worker', RecordingWorker);
  return workers;
}

function projectWithLampPair() {
  const project = CNCAPProject.fresh();
  project.assets.set('beam.ies', new Blob(['fixture']));
  project.lamps.low_beam.left.ies = project.lamps.low_beam.right.ies = 'beam.ies';
  return project;
}

test('cancelling terminates the worker and worker errors allow immediate retry', async t => {
  const workers = recordWorkers(t);
  const revoked = t.mock.method(URL, 'revokeObjectURL');
  const session = createCNCAPCalculationSession({workerSource: '/* test */'});
  const project = projectWithLampPair();
  const pending = session.run(project, ['2024', '2027']);
  assert.equal(workers[0].batch[1].length, 1);
  const stale = workers[0].onmessage;
  session.cancel();
  assert.equal(await pending, null);
  assert.equal(workers[0].stopped, true);
  assert.equal(workers[0].onmessage, null);
  const failure = session.run(project, ['2024']);
  stale({data: {outcomes: {stale: true}}});
  assert.equal(session.busy, true);
  workers[1].onerror({message: 'fixture error'});
  await assert.rejects(failure, /fixture error/);
  assert.equal(session.busy, false);
  assert.equal(workers[1].stopped, true);
  const retry = session.run(project, ['2024']);
  const outcomes = {'2024': {report: {}}};
  workers[2].onmessage({data: {outcomes}});
  assert.equal(await retry, outcomes);
  assert.equal(workers[2].stopped, true);
  assert.equal(revoked.mock.callCount(), 3);
});

test('the deployed page loads its same-origin worker relative to the application subdirectory', async t => {
  const workers = recordWorkers(t);
  setGlobal(t, 'document', {
    baseURI: 'https://host.test/reports/cncap/',
    querySelector: selector => selector === 'meta[name="cncap-worker"]' ? {content: './assets/worker-DEMO.js'} : null
  });
  const revoked = t.mock.method(URL, 'revokeObjectURL');
  const pending = createCNCAPCalculationSession().run(projectWithLampPair());
  assert.equal(workers[0].url, 'https://host.test/reports/cncap/assets/worker-DEMO.js');
  const outcomes = {'2027': {report: {edition: '2027'}}};
  workers[0].onmessage({data: {outcomes}});
  assert.equal(await pending, outcomes);
  assert.equal(revoked.mock.callCount(), 0);
});

test('an offline standalone page selects its inline worker even with an external worker reference', async t => {
  const workers = recordWorkers(t);
  setGlobal(t, 'document', {
    baseURI: 'file:///examples/CNCAP.html',
    querySelectorAll: selector => selector === 'script[data-engine]' ? [{src: '', textContent: '/* inline engine */'}] : []
  });
  const revoked = t.mock.method(URL, 'revokeObjectURL');
  const session = createCNCAPCalculationSession({workerURL: 'https://host.test/assets/worker.js'});
  const pending = session.run(projectWithLampPair());
  assert.match(workers[0].url, /^blob:/);
  assert.deepEqual(revoked.mock.calls[0].arguments, [workers[0].url]);
  session.cancel();
  assert.equal(await pending, null);
});
