/* C-IASI April 2026 briefing, slide 30. Both illuminances are in lux. */
globalThis.CIASIGlare = (() => {
  // Return the observed excess in percent (25 means 25%). The score applies
  // the 100% cap separately so the report can retain the original observation.
  function fromSamples(pairs, completeCurve = true) {
    if (!Array.isArray(pairs) || typeof completeCurve !== 'boolean') {
      throw new Error('眩光计算需要实测照度与限值的对照表及完整性确认。');
    }
    let complete = completeCurve && pairs.length > 0;
    let maximum = 0;
    for (const [index, pair] of pairs.entries()) {
      const location = '眩光照度表第 ' + (index + 1) + ' 行';
      if (!Array.isArray(pair) || pair.length !== 2) {
        throw new Error(location + '需要一组实测照度与限值照度（lx）。');
      }
      const [measured, limit] = pair;
      if (measured != null && (!Number.isFinite(measured) || measured < 0)) {
        throw new Error(location + '的实测照度必须为非负有限数值。');
      }
      if (limit != null && (!Number.isFinite(limit) || limit <= 0)) {
        throw new Error(location + '的限值照度必须为正的有限数值。');
      }
      if (measured == null || limit == null) {
        complete = false;
        continue;
      }
      const excess = (measured - limit) / limit * 100;
      if (!Number.isFinite(excess)) throw new Error(location + '的照度比值超出可计算范围。');
      maximum = Math.max(maximum, excess);
    }
    return complete ? maximum : null;
  }

  return {fromSamples};
})();

if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.CIASIGlare;
