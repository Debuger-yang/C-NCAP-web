// Shared by the browser and the standalone HTML's background worker.
globalThis.runCNCAPBatch = async function(jobs, sources) {
  const outcomes = {};
  const parsed = new Map();
  const references = new Map();
  const hashes = new Map();
  let inputError;

  if (jobs.some(job => job.config)) {
    try {
      for (const {reference, path, file} of sources) {
        references.set(reference, path);
        if (parsed.has(path)) continue;
        const bytes = await file.arrayBuffer();
        if (globalThis.crypto?.subtle) {
          const digest = await crypto.subtle.digest('SHA-256', bytes);
          const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
          hashes.set(path, hex);
        }
        parsed.set(path, CNCAPOptics.parseIES(new TextDecoder().decode(bytes), path));
      }
    } catch (error) {
      inputError = error.message;
    }
  }
  for (const {year, config, error} of jobs) {
    if (error || inputError) {
      outcomes[year] = {error: error || inputError};
      continue;
    }
    try {
      const engine = {2024: globalThis.CNCAP2024, 2027: globalThis.CNCAP2027, iasi2026: globalThis.CIASI2026, oem: globalThis.OEMLighting}[year];
      if (!engine) throw Error('未知的评价版本 ' + year);
      const report = engine.calculate(config, ref => parsed.get(references.get(ref)));
      for (const group of Object.values(report.inputs)) {
        for (const lamp of Object.values(group)) {
          const path = references.get(lamp.ies);
          if (lamp.file && hashes.has(path)) lamp.file.sha256 = hashes.get(path);
        }
      }
      report.edition = year;
      outcomes[year] = {report};
    } catch (err) {
      outcomes[year] = {error: err.message};
    }
  }
  return outcomes;
};

globalThis.runCNCAP = async function(year, config, sources) {
  const result = (await runCNCAPBatch([{year, config}], sources))[year];
  if (result.error) throw Error(result.error);
  return result.report;
};

globalThis.handleCNCAPWorkerMessage = async function({data}) {
  try {
    self.postMessage({outcomes: await globalThis.runCNCAPBatch(...data)});
  } catch (error) {
    self.postMessage({error: error.message});
  }
};
