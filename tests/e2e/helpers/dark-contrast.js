// @ts-check
// 다크 모드 대비 스캐너 (SLS-1-323)
//
// 화면에 보이는 글자·아이콘마다 **실제 계산된 색**으로 글자/배경 대비를 잰다.
//   - 배경은 부모를 타고 올라가며 반투명을 합성하고, 그라데이션은 가장 나쁜 정지점을 쓴다.
//   - 맨 위에 보이지 않는 것(모달에 가린 것)·투명 글자(그라데이션 클립)·이모지는 뺀다.
//   - 기준: 글자 4.5, 큰 글자 3, 아이콘 3, 비활성 2.
//   - `symbolsOnly: true`는 기호만 있는 글자(✓ ✕)를 따로 잰다 — 일반 검사는 이모지와 같이 건너뛴다.
//   - `light: true`는 반대편을 본다 — 다크인데 **밝은 면**(휘도 0.45 초과)이 남아 있는 곳.
//
// ⚠️ `page.evaluate`로 직렬화되므로 이 함수는 **바깥 변수를 쓸 수 없다**.
// ⚠️ 못 보는 것: 배경 이미지(url)·`<option>` 팝업·캔버스·인쇄물. 거기는 사람이 본다.

// 다크 모드 대비 스캐너 — 페이지 안에서 실행. 반환: 대비 미달 항목 목록
function scanFn(opts) {
  const MIN_TEXT = 4.5, MIN_LARGE = 3, MIN_ICON = 3;
  const parse = (s) => {
    const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null;
    const p = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number);
    return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 };
  };
  const over = (top, bot) => {
    const a = top.a + bot.a * (1 - top.a);
    if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: (top.r * top.a + bot.r * bot.a * (1 - top.a)) / a, g: (top.g * top.a + bot.g * bot.a * (1 - top.a)) / a, b: (top.b * top.a + bot.b * bot.a * (1 - top.a)) / a, a };
  };
  const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const gradColors = (bi) => { const out = []; const re = /rgba?\([^)]+\)/g; let m; while ((m = re.exec(bi))) out.push(parse(m[0])); return out; };
  const hex = (c) => '#' + [c.r, c.g, c.b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  // 배경 후보 목록(그라데이션이면 여러 개) — 불투명해질 때까지 위로 합성
  const backdrops = (el) => {
    let layers = []; // 위→아래
    let cur = el; let hasImage = false;
    while (cur && cur.nodeType === 1) {
      const cs = getComputedStyle(cur);
      const bc = parse(cs.backgroundColor);
      const bi = cs.backgroundImage;
      if (bi && bi !== 'none') {
        if (/gradient/.test(bi)) { const gc = gradColors(bi); if (gc.length) { layers.push({ multi: gc }); if (gc.every((c) => c.a >= 1)) break; } else hasImage = true; }
        else hasImage = true; // url() 이미지는 판정 불가
      }
      if (bc && bc.a > 0) { layers.push({ one: bc }); if (bc.a >= 1) break; }
      cur = cur.parentElement;
    }
    // 기본 바탕은 canvas(흰색) — 다크에서 body가 불투명이면 거기서 끝난다
    let cands = [{ r: 255, g: 255, b: 255, a: 1 }];
    for (let i = layers.length - 1; i >= 0; i--) {
      const L = layers[i];
      if (L.one) cands = cands.map((b) => over(L.one, b));
      else cands = L.multi.flatMap((g) => cands.map((b) => over(g, b)));
    }
    return { cands, hasImage };
  };
  const visible = (el) => {
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const cs = getComputedStyle(n);
      if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
      if (parseFloat(cs.opacity) === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const effOpacity = (el) => { let o = 1; for (let n = el; n && n.nodeType === 1; n = n.parentElement) o *= parseFloat(getComputedStyle(n).opacity); return o; };
  const sel = (el) => {
    const parts = []; let n = el;
    for (let i = 0; i < 4 && n && n.nodeType === 1; i++, n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id) { s += '#' + n.id; parts.unshift(s); break; }
      if (n.classList.length) s += '.' + [...n.classList].slice(0, 3).join('.');
      parts.unshift(s);
    }
    return parts.join(' > ');
  };
  const root = opts.root ? document.querySelector(opts.root) : document.body;
  const out = [];
  const seen = new Set();
  const check = (el, kind, text, fgStr, size, weight) => {
    const fg0 = parse(fgStr); if (!fg0) return;
    const { cands, hasImage } = backdrops(el);
    const op = effOpacity(el);
    let worst = 99, worstBg = null;
    for (const bg of cands) {
      const fg = over({ ...fg0, a: fg0.a * op }, bg);
      const r = ratio(fg, bg);
      if (r < worst) { worst = r; worstBg = { fg, bg }; }
    }
    const large = size >= 24 || (size >= 18.66 && weight >= 700);
    let min = kind === 'icon' ? MIN_ICON : (large ? MIN_LARGE : MIN_TEXT);
    if (el.disabled || el.closest('button:disabled')) min = 2.0;
    const r = el.getBoundingClientRect();
    // 맨 위에 보이는지(모달에 가려진 것 제외) — 뷰포트 안일 때만
    let covered = false;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    if (cx >= 0 && cy >= 0 && cx < innerWidth && cy < innerHeight) {
      const top = document.elementFromPoint(cx, cy);
      if (top && !(el.contains(top) || top.contains(el))) covered = true;
    }
    if (covered && !opts.includeCovered) return;
    if (worst < min) {
      const key = sel(el) + '|' + kind + '|' + (text || '').slice(0, 30);
      if (seen.has(key)) return; seen.add(key);
      out.push({ sel: sel(el), kind, text: (text || '').trim().slice(0, 40), ratio: +worst.toFixed(2), min, fg: hex(worstBg.fg), bg: hex(worstBg.bg), hasImage, rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] });
    }
  };
  // 기호만 있는 글자(✓ ✕ ▼ 등)는 아래 일반 검사가 건너뛴다(이모지 그림은 color를 안 따르므로).
  // 글자 모양 기호는 color를 따르므로 따로 잰다 — **모두** 돌려주고(통과한 것 포함) 기준은 호출한 쪽이 단언한다.
  // 기준: 기호는 아이콘과 같이 3:1. 이모지(그림)는 뺀다.
  if (opts.symbolsOnly) {
    const res = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!visible(el)) continue;
      let own = '';
      for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) own += n.textContent.trim();
      if (!own || !/^[\s\p{Extended_Pictographic}\p{S}\u25BC\u2715\u2716\uFE0F]+$/u.test(own)) continue;
      if (/\p{Emoji_Presentation}|\uFE0F/u.test(own)) continue;
      const fg0 = parse(getComputedStyle(el).color); if (!fg0) continue;
      const { cands } = backdrops(el);
      const op = effOpacity(el);
      let worst = 99;
      for (const bg of cands) worst = Math.min(worst, ratio(over({ ...fg0, a: fg0.a * op }, bg), bg));
      res.push({ sel: sel(el), kind: 'symbol', text: own.slice(0, 10), ratio: +worst.toFixed(2), min: MIN_ICON });
    }
    return res;
  }
  if (opts.light) {
    const res = [];
    for (const el of [root, ...root.querySelectorAll('*')]) {
      if (!visible(el)) continue;
      const cs = getComputedStyle(el); const bc = parse(cs.backgroundColor);
      if (!bc || bc.a < 0.9) continue;
      const r = el.getBoundingClientRect(); if (r.width * r.height < 400) continue;
      if (lum(bc) > 0.45) res.push({ sel: sel(el), kind: 'light-surface', text: (el.textContent || '').trim().slice(0, 30), ratio: +lum(bc).toFixed(2), min: 0, fg: hex(parse(cs.color)), bg: hex(bc), rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)] });
    }
    return res;
  }
  const all = [root, ...root.querySelectorAll('*')];
  for (const el of all) {
    const tag = el.tagName;
    if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'OPTION', 'OPTGROUP', 'HEAD', 'META', 'LINK', 'TEMPLATE', 'path', 'g', 'defs'].includes(tag)) continue;
    if (!visible(el)) continue;
    const cs = getComputedStyle(el);
    const size = parseFloat(cs.fontSize), weight = parseInt(cs.fontWeight, 10) || 400;
    if (tag === 'INPUT' || tag === 'TEXTAREA') {
      const t = el.type;
      if (['checkbox', 'radio', 'hidden', 'file', 'range', 'color'].includes(t)) continue;
      if (el.value) check(el, 'text', el.value, cs.color, size, weight);
      else if (el.placeholder) { const pc = getComputedStyle(el, '::placeholder').color; check(el, 'placeholder', el.placeholder, pc, size, weight); }
      continue;
    }
    if (tag === 'SELECT') { const o = el.selectedOptions[0]; check(el, 'text', o ? o.textContent : '', cs.color, size, weight); continue; }
    // 직접 텍스트 노드가 있는 요소
    let own = '';
    for (const n of el.childNodes) if (n.nodeType === 3 && n.textContent.trim()) own += n.textContent.trim() + ' ';
    if (own && !/^[\s\p{Extended_Pictographic}\p{S}\u25BC\u2715\u2716\uFE0F]+$/u.test(own)) {
      if (cs.webkitTextFillColor && cs.webkitTextFillColor !== cs.color) { if (!/rgba\(0, 0, 0, 0\)|transparent/.test(cs.webkitTextFillColor)) check(el, 'text', own, cs.webkitTextFillColor, size, weight); }
      else check(el, 'text', own, cs.color, size, weight);
    }
    if (tag === 'svg' || tag === 'SVG' || el instanceof SVGSVGElement) {
      const stroke = cs.stroke, fill = cs.fill;
      const cands = [stroke, fill].filter((v) => v && v !== 'none' && v.startsWith('rgb'));
      // svg 안쪽 도형이 stroke/fill을 직접 가질 수 있어 자식 하나만 표본
      const child = el.querySelector('path,circle,rect,line,polyline,polygon');
      const ccs = child ? getComputedStyle(child) : null;
      const pick = [ccs && ccs.stroke, ccs && ccs.fill, ...cands].find((v) => v && v !== 'none' && v.startsWith('rgb'));
      if (pick) check(el, 'icon', 'svg', pick, size, weight);
    }
  }
  return out;
}

/** 전환·애니메이션을 끈다 — 전환 중간 색이 잡히면 같은 화면이 실행마다 다르게 나온다 */
async function freezeMotion(page) {
    await page.addStyleTag({ content: '*,*::before,*::after{transition:none!important;animation-duration:0s!important;animation-delay:0s!important}' });
}

/** @param {import('@playwright/test').Page} page */
async function scanDark(page, opts = {}) {
    return page.evaluate(scanFn, opts);
}

/** 사람이 읽을 수 있는 한 줄 목록 — 실패 메시지에 그대로 붙는다 */
function describe(list) {
    return list.map((x) => `${x.ratio} ${x.kind} ${x.fg} on ${x.bg} ${x.sel.slice(-70)} "${x.text}"`).join('\n');
}

/** 다크 테마로 열기 위한 초기화 스크립트 */
function darkInit(page) {
    return page.addInitScript(() => { try { localStorage.setItem('theme-preference', 'dark'); } catch (e) { /* noop */ } });
}

module.exports = { scanDark, freezeMotion, describe, darkInit };
