// tests/differential_interval.py から呼ぶ：区間演算（js/interval.js）の結果を JSON にする
import fs from 'fs';
import { parse } from '../js/parser.js';
import * as I from '../js/interval.js';
import { analyzeFunction } from '../js/cas.js';
const tasks = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const out = tasks.map(t => {
  try {
    if (t.kind === 'const') return { r: { PI: I.PI_I, HALFPI: I.HALFPI_I, LN2: I.LN2_I, E: I.E_I }[t.name] };
    if (t.kind === 'eval') return { r: I.evalInterval(parse(t.f), t.X) };
    if (t.kind === 'evalD') return { r: I.evalIntervalD(parse(t.f), t.X).d };
    if (t.kind === 'integral') { const I2 = analyzeFunction(t.f, { interval: t.ab }).integral; return { r: I2 && I2.bound ? [I2.bound.lo, I2.bound.hi] : null, status: I2 && I2.status, value: I2 && I2.value }; }
  } catch (e) { return { error: e.message }; }
  return { error: 'kind' };
});
fs.writeFileSync(process.argv[3], JSON.stringify(out));
