// 最終レビュー（2026-12-18）：代数的重複度と幾何的重複度が一致しない具体例と、実数・複素数の範囲での対角化
//   期待値はジョルダン標準形の作り方から決まる（行列はジョルダン標準形そのもの、またはブロックを並べたもの）。
//   SymPy・mpmath による別の確かめは tests/differential_sympy.py（同じ構造を P J P⁻¹ にしたもの）
import { parseMatrix as pm, eigen } from '../js/linalg.js';

let n = 0, bad = 0;
const ok = (c, m) => { n++; if (!c) { bad++; console.log('NG', m); } };
const show = (E) => E.values.map(v => `${v.exact ? v.exact.toTeX() : v.approx.re.toFixed(4) + (v.approx.im ? '±' + Math.abs(v.approx.im).toFixed(4) + 'i' : '')}:alg${v.mult}/geom${v.geom ?? (v.geomSum ? `Σ${v.geomSum.sum}` : '?')}`).join(' ');
const C2 = (a, b, c, d) => [[a, b], [c, d]];
const blocks = (...bs) => {   // ブロック上三角：bs = [[B, 右上に I を置くか]]
  const N = bs.reduce((s, [B]) => s + B.length, 0);
  const M = Array.from({ length: N }, () => Array(N).fill(0));
  let o = 0;
  bs.forEach(([B, link], k) => { const d = B.length; for (let i = 0; i < d; i++) for (let j = 0; j < d; j++) M[o + i][o + j] = B[i][j]; if (link) for (let i = 0; i < d; i++) M[o + i][o + d + i] = 1; o += d; });
  return M.map(r => r.join(' ')).join(';');
};

// 有理固有値：λ=3 のジョルダン細胞 J₂(3) と J₁(3) → 代数的重複度 3、幾何的重複度 2（細胞の数）
{ const E = eigen(pm('3 1 0;0 3 0;0 0 3')); const v = E.values[0];
  ok(v.mult === 3 && v.geom === 2 && E.diag.ok === false, `J₂(3)⊕J₁(3)：alg 3・geom 2・対角化できない（${show(E)}）`); }
// べき零：J₂(0)⊕J₂(0) → 固有値 0、alg 4、geom 2
{ const E = eigen(pm('0 1 0 0;0 0 0 0;0 0 0 1;0 0 0 0')); ok(E.values[0].mult === 4 && E.values[0].geom === 2 && !E.diag.ok, `J₂(0)⊕J₂(0)：alg 4・geom 2（${show(E)}）`); }
// 無理数：C = [[0,2],[1,0]]（±√2）を [[C, I],[O, C]] → ±√2 それぞれ alg 2・geom 1
{ const E = eigen(pm(blocks([C2(0, 2, 1, 0), true], [C2(0, 2, 1, 0)])));
  ok(E.values.length === 2 && E.values.every(v => v.mult === 2 && v.geom === 1) && E.diag.ok === false, `[[C,I],[O,C]]（±√2）：alg 2・geom 1（${show(E)}）`); }
// 3 次の無理数：λ³ − 2 の同伴行列 D を [[D, I],[O, D]] → 3 つの根それぞれ alg 2・geom 1（和 3 = 次数 → 各 1）
{ const D = [[0, 0, 2], [1, 0, 0], [0, 1, 0]];
  const E = eigen(pm(blocks([D, true], [D])));
  ok(E.values.length === 3 && E.values.every(v => v.mult === 2 && v.geom === 1) && !E.diag.ok, `[[D,I],[O,D]]（λ³=2）：alg 2・geom 1（${show(E)}）`); }
// 複素数：R = [[1,−2],[1,1]]（固有値 1 ± √2 i）を [[R, I],[O, R]] → alg 2・geom 1。対角化できない
{ const E = eigen(pm(blocks([C2(1, -2, 1, 1), true], [C2(1, -2, 1, 1)])));
  ok(E.values.length === 2 && E.values.every(v => !v.real && v.mult === 2 && v.geom === 1) && E.diag.ok === false, `[[R,I],[O,R]]（1±√2 i）：alg 2・geom 1（${show(E)}）`); }
// 有理数と無理数が同じ重複度：J₂(1) ⊕ C ⊕ C → λ=1：alg 2・geom 1、±√2：alg 2・geom 2。全体は対角化できない
{ const E = eigen(pm(blocks([[[1]], true], [[[1]]], [C2(0, 2, 1, 0)], [C2(0, 2, 1, 0)])));
  const one = E.values.find(v => v.exact && v.exact.isRational()), irr = E.values.filter(v => !(v.exact && v.exact.isRational()));
  ok(one && one.mult === 2 && one.geom === 1 && irr.length === 2 && irr.every(v => v.mult === 2 && v.geom === 2) && !E.diag.ok, `J₂(1)⊕C⊕C：λ=1 は geom 1、±√2 は geom 2（${show(E)}）`); }
// 根ごとに決められない場合：重複度 2 の因子 (λ²−2)(λ²−3) で、√2 側だけジョルダン細胞 → 幾何的重複度は ±√2 が 1、±√3 が 2。
//   因子の根の幾何的重複度の和は 1+1+2+2 = 6。エンジンは和だけを返し、根ごとの値を（推測で）出さないこと
{ const E = eigen(pm(blocks([C2(0, 2, 1, 0), true], [C2(0, 2, 1, 0)], [C2(0, 3, 1, 0)], [C2(0, 3, 1, 0)])));
  const four = E.values.filter(v => v.mult === 2);
  ok(four.length === 4 && four.every(v => v.geom == null && v.geomSum && v.geomSum.sum === 6 && v.geomSum.of === 4) && E.diag.ok === false,
    `[[C,I],[O,C]]⊕C₃⊕C₃：根ごとには決めず、和 6 を返す（${show(E)}）`); }
// 実数・複素数の範囲での対角化
{ const E = eigen(pm('0 -1 0;1 0 0;0 0 2')); ok(E.diag.ok === true && E.diag.field === 'C', '回転⊕[2]：複素数の範囲でだけ対角化できる'); }
{ const E = eigen(pm('2 1;1 2')); ok(E.diag.ok === true && E.diag.field === 'R', '対称行列：実数の範囲で対角化できる'); }
{ const E = eigen(pm(blocks([C2(0, 2, 1, 0)], [C2(0, 2, 1, 0)]))); ok(E.diag.ok === true && E.diag.field === 'R' && E.values.every(v => v.geom === 2), 'C⊕C（±√2、重根）：実数の範囲で対角化できる・geom 2'); }
{ const E = eigen(pm(blocks([C2(1, -2, 1, 1)], [C2(1, -2, 1, 1)]))); ok(E.diag.ok === true && E.diag.field === 'C' && E.values.every(v => v.geom === 2), 'R⊕R（1±√2 i、重根）：複素数の範囲で対角化できる・geom 2'); }

console.log(`${n - bad}/${n} 件 OK`);
process.exit(bad ? 1 : 0);
