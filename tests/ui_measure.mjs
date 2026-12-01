// 画面の測定（計画 v3 §7.5）。ページの中で動かす関数と、画素での2段目
//   1段目：文字色と、祖先の背景を外側から順に重ねた色（アルファ合成・opacity）で WCAG のコントラスト比を出す
//   2段目：計算で決められない要素（背景画像・backdrop-filter・半透明の固定の帯など）と抜き取りを、画面の画素で測る
// 0件でもアクセシビリティが完了したとは扱わない（自動で分かるのはコントラストの一部だけ）。

// 自動の数に入れないもの。理由と一緒にしか足さない（§7.5.3）
export const EXCEPTIONS = [
  { sel: 'canvas', why: 'canvas に描いた図・グラフは DOM に文字が無い。写真で目視する' },
  { sel: '.katex svg, .katex .frac-line, .katex .sqrt > .root', why: 'KaTeX の線・根号は文字ではない（文字以外の 3:1 として画素で見る）' },
  { sel: '[aria-hidden="true"]:not(.katex-html)', why: '飾り（意味を持たない）。意味を持つ物が混ざっていないかは目視。KaTeX の見える数式（.katex-html）は読み上げ用に aria-hidden だが、見える文字なので測る' },
  { sel: '.sr-only, .visually-hidden', why: '画面に見えない読み上げ用の文字' },
];

// ページの中で動く。opts.exceptions は EXCEPTIONS の sel。測った要素には data-ui-m を付ける（2段目で使う）
export function pass1(opts) {
  const parse = (s) => {
    if (!s || s === 'transparent') return [0, 0, 0, 0];
    const m = s.match(/rgba?\(([^)]+)\)/); if (!m) {
      const c = s.match(/color\(srgb ([^)]+)\)/); if (!c) return null;
      const v = c[1].split(/[\s/]+/).filter(Boolean).map(Number); return [v[0] * 255, v[1] * 255, v[2] * 255, v.length > 3 ? v[3] : 1];
    }
    const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0], v[1], v[2], v.length > 3 ? v[3] : 1];
  };
  const over = (top, bot) => { const a = top[3]; return [top[0] * a + bot[0] * (1 - a), top[1] * a + bot[1] * (1 - a), top[2] * a + bot[2] * (1 - a), 1]; };
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const exSel = opts.exceptions.join(',');
  const htmlBg = parse(getComputedStyle(document.documentElement).backgroundColor);
  const bodyBg = parse(getComputedStyle(document.body).backgroundColor);
  const canvas = htmlBg[3] > 0 ? over(htmlBg, [255, 255, 255, 1]) : bodyBg[3] > 0 ? over(bodyBg, [255, 255, 255, 1]) : [255, 255, 255, 1];
  // 閉じた <details> の中身なども見えないものとして除く（checkVisibility）
  const visible = (e) => { const r = e.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; if (e.checkVisibility && !e.checkVisibility({ contentVisibilityAuto: true, opacityProperty: true, visibilityProperty: true })) return false; for (let x = e; x; x = x.parentElement) { const s = getComputedStyle(x); if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity === 0) return false; } return true; };
  const ownText = (e) => [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
  const out = [];
  let id = 0;
  const targets = [...document.querySelectorAll('body *')].filter(e => ownText(e) || ((e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') && e.placeholder && !e.value));
  for (const e of targets) {
    if (!visible(e)) continue;
    if (exSel && e.closest(exSel)) { out.push({ kind: 'exception', sel: exSel, text: (e.textContent || '').trim().slice(0, 20) }); continue; }
    const chain = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) chain.unshift(x);
    let bg = canvas, op = 1, flag = '';
    for (const x of chain) {
      const s = getComputedStyle(x);
      op *= +s.opacity;
      if (s.backgroundImage !== 'none') flag ||= 'background-image';
      if (s.backdropFilter && s.backdropFilter !== 'none') flag ||= 'backdrop-filter';
      if (s.mixBlendMode !== 'normal') flag ||= 'mix-blend-mode';
      if (s.filter !== 'none') flag ||= 'filter';
      const c = parse(s.backgroundColor) || [0, 0, 0, 0];
      if ((s.position === 'fixed' || s.position === 'sticky') && c[3] * op < 0.98) flag ||= 'sticky-translucent';
      if (c[3] > 0) bg = over([c[0], c[1], c[2], c[3] * op], bg);
    }
    const s = getComputedStyle(e);
    const placeholder = (e.tagName === 'INPUT' || e.tagName === 'TEXTAREA') && e.placeholder && !e.value;
    const isSvgText = e instanceof SVGElement;
    let fgS = placeholder ? getComputedStyle(e, '::placeholder').color : isSvgText ? s.fill : s.color;
    if (isSvgText && !/rgb|color\(/.test(fgS)) fgS = s.color;
    const f0 = parse(fgS) || [0, 0, 0, 1];
    const fillOp = isSvgText ? +(s.fillOpacity || 1) : 1;
    const fg = over([f0[0], f0[1], f0[2], f0[3] * op * fillOp], bg);
    const size = parseFloat(s.fontSize), weight = +s.fontWeight || 400;
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    const disabled = !!e.closest(':disabled, [aria-disabled="true"]');
    const need = disabled ? 3 : large ? 3 : 4.5;
    const cr = ratio(fg, bg);
    const key = 'm' + (id++);
    e.setAttribute('data-ui-m', key);
    const r = e.getBoundingClientRect();
    out.push({ kind: 'text', key, text: (placeholder ? '[placeholder] ' + e.placeholder : (e.textContent || '')).trim().replace(/\s+/g, ' ').slice(0, 24),
      tag: e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).slice(0, 2).join('.') : ''),
      ratio: +cr.toFixed(2), need, inKatex: !!e.closest('.katex'), size, weight, disabled, placeholder: !!placeholder, flag, fg: fg.slice(0, 3).map(Math.round), bg: bg.slice(0, 3).map(Math.round), fgRaw: f0,
      y: Math.round(r.top + scrollY) });
  }
  return out;
}

// ページの中で動く：PNG（data URL）の画素を読み、文字色 fg との比の 5% 点（いちばん悪い側）を返す
export async function pixelRatio({ png, fg }) {
  const img = await createImageBitmap(await (await fetch(png)).blob());
  const c = new OffscreenCanvas(img.width, img.height); const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, img.width, img.height).data;
  const lum = (r, gg, b) => { const f = v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(gg) + 0.0722 * f(b); };
  const rs = [];
  for (let i = 0; i < d.length; i += 4) {
    const a = fg[3];
    const fr = fg[0] * a + d[i] * (1 - a), fgg = fg[1] * a + d[i + 1] * (1 - a), fb = fg[2] * a + d[i + 2] * (1 - a);
    const x = lum(fr, fgg, fb), y = lum(d[i], d[i + 1], d[i + 2]);
    rs.push((Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05));
  }
  rs.sort((a, b) => a - b);
  return rs.length ? +rs[Math.floor(rs.length * 0.05)].toFixed(2) : null;
}

// 2段目：要素の文字だけ透明にして撮り、背景の画素で比を出す。固定の帯は下地を変えて2回撮る
export async function pass2(page, items) {
  const res = {};
  await page.addStyleTag({ content: '[data-ui-hide], [data-ui-hide] * { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; fill-opacity: 0 !important; caret-color: transparent !important; } [data-ui-hide]::placeholder { color: transparent !important; } [data-ui-hide] * { visibility: hidden !important; } [data-ui-hide]::before, [data-ui-hide]::after, [data-ui-hide]::marker { opacity: 0 !important; color: transparent !important; }' });
  for (const it of items) {
    const loc = page.locator(`[data-ui-m="${it.key}"]`);
    if (!await loc.count()) continue;
    const vals = [];
    // 下が透ける固定の帯の中の要素は、下地を変えるため2か所のスクロールで撮る（真ん中に出した位置と、そこから 300px 下）
    const scrolls = it.flag === 'sticky-translucent' || it.flag === 'backdrop-filter' ? [null, 300] : [null];
    for (const dy of scrolls) {
      // 上の帯・下のタブバー（固定）に隠れないよう、画面の真ん中に出す
      if (dy !== null) await page.evaluate((d) => scrollBy(0, d), dy); else await loc.evaluate(e => e.scrollIntoView({ block: 'center', inline: 'nearest' }));
      // ほかの要素（固定の帯・キーパッドなど）が上に重なっているときは撮らない。重なった物を背景と取り違えるため
      const top = await loc.evaluate(e => {
        const r = e.getBoundingClientRect();
        const pts = [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]].map(([fx, fy]) => [r.left + r.width * fx, r.top + r.height * fy]);
        return pts.every(([x, y]) => { const h = document.elementFromPoint(x, y); return h && (h === e || e.contains(h)); });
      });
      if (!top) continue;
      await loc.evaluate(e => e.setAttribute('data-ui-hide', ''));
      await page.waitForTimeout(30);
      // 枠線・内側の余白を除いた中身の箱（文字が描かれる所）。枠の色を背景と取り違えないため
      const b0 = await loc.evaluate(e => {
        const s = getComputedStyle(e), n = (k) => parseFloat(s[k]) || 0;
        const inline = s.display === 'inline';
        // 折り返した inline の要素は、外接の箱に親の別の文字が入るので、いちばん大きい1行の箱を使う
        const rs = inline ? [...e.getClientRects()] : [];
        const r = rs.length > 1 ? rs.sort((a, b) => b.width * b.height - a.width * a.height)[0] : e.getBoundingClientRect();
        const l = inline ? 0 : n('borderLeftWidth') + n('paddingLeft'), t = inline ? 0 : n('borderTopWidth') + n('paddingTop');
        const w = r.width - l - (inline ? 0 : n('borderRightWidth') + n('paddingRight')), h = r.height - t - (inline ? 0 : n('borderBottomWidth') + n('paddingBottom'));
        return { x: r.x + l, y: r.y + t, width: w, height: h };
      });
      const vp = page.viewportSize();
      // 画面の中に見えている部分だけを撮る
      const box = b0 && { x: Math.max(0, b0.x), y: Math.max(0, b0.y) };
      if (box) { box.width = Math.min(b0.x + b0.width, vp.width) - box.x; box.height = Math.min(b0.y + b0.height, vp.height, box.y + 400) - box.y; }
      if (box && box.width >= 2 && box.height >= 2) {
        const buf = await page.screenshot({ clip: box });
        vals.push(await page.evaluate(pixelRatio, { png: 'data:image/png;base64,' + buf.toString('base64'), fg: [it.fgRaw[0], it.fgRaw[1], it.fgRaw[2], it.fgRaw[3]] }));
      }
      await loc.evaluate(e => e.removeAttribute('data-ui-hide'));
    }
    const v = vals.filter(x => x != null);
    if (v.length) res[it.key] = Math.min(...v);
  }
  return res;
}

// 押せる物の大きさ（44px 未満を数える）
export function tapTargets() {
  const els = [...document.querySelectorAll('button, a[href], input:not([type=hidden]), select, textarea, [role=button], summary')]
    .filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; });
  return els.map(e => { const r = e.getBoundingClientRect(); return { t: (e.innerText || e.getAttribute('aria-label') || e.placeholder || e.tagName).trim().replace(/\s+/g, ' ').slice(0, 16), w: Math.round(r.width), h: Math.round(r.height) }; })
    .filter(x => x.w < 44 || x.h < 44);
}

// 入力欄の枠（文字以外の 3:1。WCAG 1.4.11）
export function inputBorders() {
  const parse = (s) => (s.match(/[\d.]+/g) || [0, 0, 0, 0]).map(Number);
  const lum = (c) => { const [r, g, b] = c.slice(0, 3).map(v => { v /= 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const bgOf = (e) => { for (let x = e; x; x = x.parentElement) { const c = parse(getComputedStyle(x).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0.9)) return c; } return [255, 255, 255]; };
  return [...document.querySelectorAll('input:not([type=hidden]):not([type=range]), textarea, select')].filter(e => e.getBoundingClientRect().width > 0).map(e => {
    const s = getComputedStyle(e); const out = bgOf(e.parentElement);
    return { t: e.placeholder || e.id || e.className, ratio: +ratio(parse(s.borderTopColor), out).toFixed(2) };
  });
}
