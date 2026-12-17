// 数学ワークベンチの線形代数を別のスレッドで計算する（大きな成分の 8×8 で数秒かかることがあるため。画面を止めない）
//   受け取る：{ id, A: 行列の文字列, b: 右辺の文字列 }。返す：{ id, html } か { id, error }
import { linResultsHTML } from './workbench.js';

export const FILE_VERSION = '0.34.0';

self.onmessage = (e) => {
  const { id, A, b } = e.data || {};
  try { self.postMessage({ id, html: linResultsHTML(A, b) }); }
  catch (err) { self.postMessage({ id, error: err && err.message ? err.message : String(err) }); }
};
