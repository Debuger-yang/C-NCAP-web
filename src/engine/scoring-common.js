/* Numerical functions shared by the 2024 and 2027 scoring rules. */
(() => {
  'use strict';
  function normalCDF(z) {
    const x = Math.abs(z);
    let tail;
    if (x >= 2) {
      // Laplace's continued fraction for the normal tail avoids cancellation at large x.
      let ratio = 0;
      for (let n = 140; n > 0; --n) ratio = n / (x + ratio);
      tail = Math.exp(-0.5 * x * x) / (Math.sqrt(2 * Math.PI) * (x + ratio));
    } else {
      let term = x, integral = term;
      for (let n = 1; n < 40; ++n) {
        term *= -x * x / (2 * n);
        integral += term / (2 * n + 1);
      }
      tail = 0.5 - integral / Math.sqrt(2 * Math.PI);
    }
    return z < 0 ? tail : 1 - tail;
  }
  function roundHalfUp(value, places) {
    // Decimal(str(raw)) in the desktop program; perform the shift on its decimal text.
    const [mantissa, exp = 0] = Math.abs(value).toString().split('e');
    return Math.sign(value) * Math.round(Number(mantissa + 'e' + (Number(exp) + places))) / 10 ** places;
  }
  globalThis.CNCAPScoring = {normalCDF, roundHalfUp};
})();
