// CSS の点検（計画 v3 §1）。配信物には入らない
//   node tools/css_unused.mjs           一覧を出す（使われていないらしいクラス・定義の無い変数）
//   node tools/css_unused.mjs --check   定義の無い変数があれば失敗（終了コード 1）
// 「使われていないらしいクラス」は js/・index.html に名前の文字列が無いもの。文字列を組み立てて作るクラス
// （`lv${k}` など）は見つけられないので、消す前に必ず目で確かめる（この一覧だけで消さない）。
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const css = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const src = ['index.html', ...fs.readdirSync(path.join(root, 'js')).filter(f => f.endsWith('.js')).map(f => 'js/' + f)]
  .map(f => fs.readFileSync(path.join(root, f), 'utf8')).join('\n');

// 変数：使っているのに、どこにも定義が無いもの（既定値つきの var(--x, 値) は除く）
const defined = new Set([...css.matchAll(/(--[\w-]+)\s*:/g)].map(m => m[1]));
for (const m of src.matchAll(/setProperty\(['"](--[\w-]+)/g)) defined.add(m[1]);
const used = new Map();
for (const m of (css + '\n' + src).matchAll(/var\((--[\w-]+)\s*(,)?/g)) if (!m[2]) used.set(m[1], (used.get(m[1]) || 0) + 1);
const undefinedVars = [...used.keys()].filter(v => !defined.has(v)).sort();

// クラス：CSS のセレクタに出てくる .名前 のうち、js/・index.html に文字列として無いもの
const classes = new Set();
for (const rule of css.matchAll(/([^{}]+)\{/g)) {
  if (/^\s*@/.test(rule[1])) continue;
  for (const m of rule[1].matchAll(/\.([a-zA-Z_][\w-]*)/g)) classes.add(m[1]);
}
const ignore = /^(katex|c-)/;   // KaTeX が作るクラスと、これから使う部品（Phase 4〜）
const unused = [...classes].filter(c => !ignore.test(c) && !new RegExp(`(^|[^\\w-])${c.replace(/[-]/g, '\\-')}([^\\w-]|$)`).test(src)).sort();

console.log(`定義の無い変数 ${undefinedVars.length}${undefinedVars.length ? '：' + undefinedVars.join(' ') : ''}`);
console.log(`使われていないらしいクラス ${unused.length}（消す前に目で確かめる）${unused.length ? '：\n  ' + unused.join(' ') : ''}`);
if (process.argv.includes('--check') && undefinedVars.length) process.exitCode = 1;
