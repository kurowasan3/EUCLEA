// data/*.json のすべての数式を KaTeX で描画できるか確かめる
//   node tools/check_katex.cjs [フォルダ（省略時は data）]
const fs = require('fs');
const path = require('path');
const katex = require(path.join(__dirname, '..', 'vendor', 'katex.min.js'));

const dir = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, '..', 'data');
const unesc = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
let total = 0, bad = [];
// KaTeX は字形の無い文字（数式の中の ①② など）を console.warn で知らせる。描画はできるので数だけ数える
const metricWarn = new Map();
console.warn = (m) => { const c = String(m).match(/No character metrics for '(.+?)'/); if (c) metricWarn.set(c[1], (metricWarn.get(c[1]) || 0) + 1); else process.stderr.write(String(m) + '\n'); };
// 問題の本文（塊 b/*.json、前の形なら f-*.json）と、解法カード（techniques.json）の文章
const readBodies = (d, pred) => fs.existsSync(d) ? fs.readdirSync(d).filter(pred).map((f) => JSON.parse(fs.readFileSync(path.join(d, f), 'utf8'))) : [];
const sources = [...readBodies(dir, (f) => f.startsWith('f-')), ...readBodies(path.join(dir, 'b'), (f) => f.endsWith('.json'))];
for (const s of sources) delete s._meta;
const nBodies = sources.reduce((n, s) => n + Object.keys(s).length, 0);
if (!nBodies) { console.error('問題の本文が見つからない（data/b/ も data/f-*.json も無い）'); process.exit(1); }
if (fs.existsSync(path.join(dir, 'techniques.json'))) {
  const td = JSON.parse(fs.readFileSync(path.join(dir, 'techniques.json'), 'utf8'));
  sources.push(Object.fromEntries(td.techniques.map((t) => ['解法:' + t.id, { name: t.name, summary: t.summary, essence: t.essence, when: t.when, cue: t.cue }])));
}
for (const data of sources) {
  for (const [id, b] of Object.entries(data)) {
    // 選択式の選択肢（ch）：1つ1つが TeX の数式そのもの
    for (const opts of Array.isArray(b.ch) ? b.ch : []) {
      for (const t of opts || []) {
        total++;
        try { katex.renderToString(t, { throwOnError: true, displayMode: true, strict: false }); }
        catch (e) { bad.push([id, 'ch', e.message.replace(/^KaTeX parse error: /, '').slice(0, 120), t.slice(0, 100)]); }
      }
    }
    for (const [k, html] of Object.entries(b)) {
      if (k === 'ch' || k === 'fg' || typeof html !== 'string') continue;   // 選択肢・問題の図（式の文字列）は別
      // 表示数式 \[...\] と 行内 $...$ を取り出す（\text{} の中の $ を考慮）
      const segs = [];
      let s = html.replace(/\\\[([\s\S]*?)\\\]/g, (_, m) => { segs.push([m, true]); return ' '; });
      let i = 0;
      while (i < s.length) {
        if (s[i] === '$') {
          let j = i + 1, depth = 0;
          while (j < s.length) {
            if (s[j] === '\\') { j += 2; continue; }
            if (s[j] === '{') depth++;
            else if (s[j] === '}') depth--;
            else if (s[j] === '$' && depth === 0) break;
            j++;
          }
          if (j >= s.length) { bad.push([id, k, '閉じていない $', s.slice(i, i + 60)]); break; }
          segs.push([s.slice(i + 1, j), false]);
          i = j + 1;
        } else i++;
      }
      for (const [m, disp] of segs) {
        total++;
        try { katex.renderToString(unesc(m), { throwOnError: true, displayMode: disp, strict: false }); }
        catch (e) { bad.push([id, k, e.message.replace(/^KaTeX parse error: /, '').slice(0, 120), unesc(m).slice(0, 100)]); }
      }
    }
  }
}
console.log(`問題 ${nBodies}問と解法カードの数式 ${total}個を検査、描画できないもの ${bad.length}個`);
if (metricWarn.size) console.log(`（参考）数式の中の字形の無い文字：${[...metricWarn].map(([c, n]) => `${c} ${n}回`).join('・')}。描画はできるが字体がそろわない`);
for (const b of bad.slice(0, 80)) console.log(b.join(' | '));
process.exitCode = bad.length ? 1 : 0;
