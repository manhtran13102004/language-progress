// Google Tìm kiếm + Google Dịch + Google Trang tính: quy màu gốc của trang sang Rosé Pine Dawn / Everforest Dark.
// Tên class của Google bị mã hoá và hay đổi, nên không viết CSS cố định được: đọc các luật CSS
// của trang, đổi màu rồi chèn bản ghi đè. Không sửa CSS gốc.
(() => {
  const mq = matchMedia('(prefers-color-scheme: dark)');
  const isSheets = location.hostname === 'docs.google.com';
  const canInvert = isSheets || location.hostname.startsWith('translate.'); // trang luôn sáng: tự đổi sang nền tối
  const DAWN = { ramp: [[1, 'faf4ed'], [.955, 'f4ede8'], [.92, 'ebe2da'], [.85, 'dfdad9'], [.78, 'cecacd'], [.6, '9893a5'], [.42, '6e6a86'], [.25, '575279'], [0, '575279']], accent: '286983', soft: 'd9e6e4' };
  // trang sáng -> nền tối (Google Dịch, Trang tính: khi trang vẫn để nền sáng)
  const INVERT = { ramp: [[1, '2d353b'], [.955, '343f44'], [.92, '3d484d'], [.85, '475258'], [.78, '56635f'], [.6, '859289'], [.42, 'a5ae9e'], [.25, 'd3c6aa'], [0, 'd3c6aa']], accent: 'a7c080', soft: '425047' };
  // trang vốn đã tối -> Everforest
  const NIGHT = { ramp: [[1, 'd3c6aa'], [.85, 'd3c6aa'], [.7, 'b0b59f'], [.6, '9da9a0'], [.4, '56635f'], [.3, '475258'], [.235, '3d484d'], [.19, '343f44'], [.15, '2d353b'], [0, '2d353b']] };
  const rgb = (h) => [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  const mix = (ramp, l) => {
    for (let i = 1; i < ramp.length; i++) if (l >= ramp[i][0]) {
      const [a, ca] = ramp[i - 1], [b, cb] = ramp[i], t = (l - b) / (a - b), x = rgb(ca), y = rgb(cb);
      return y.map((v, k) => Math.round(v + (x[k] - v) * t));
    }
    return rgb(ramp[ramp.length - 1][1]);
  };

  let pageDark = null; // nền gốc của trang
  function convert(r, g, b, a, prop) {
    if (a === 0) return null;
    const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min, l = (max + min) / 510;
    if (a < 1 && l < .2 && prop.startsWith('background') &&
      !(isSheets && mq.matches && a < .3)) return null; // lớp phủ mờ (Trang tính tối: lớp rê chuột phải sáng lên)
    let h = 0;
    if (c) h = 60 * (max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4);
    const blue = h >= 190 && h <= 250;
    const neutral = c < 24 || (blue && (l < .13 || (c < 50 && l > .3 && l < .85)));
    let out;
    if (pageDark) {
      if (neutral || (blue && c < 40)) out = mix(NIGHT.ramp, l);
      else if (blue) out = rgb(l > .66 ? '7fbbb3' : l > .45 ? '48654f' : '425047');
      else return null;
    } else {
      const P = canInvert && mq.matches ? INVERT : DAWN;
      if (neutral) out = mix(P.ramp, l);
      else if (blue) out = rgb(l > .82 ? P.soft : P.accent);
      else if (P === INVERT && l < .55) out = rgb(h < 20 || h > 330 ? 'e67e80' : h < 70 ? 'dbbc7f' : h < 190 ? 'a7c080' : 'd699b6');
      else return null;
    }
    return `rgb(${out.join(' ')} / ${a})`;
  }
  // dạng rgba(var(--x-rgb,68,71,70),.38) của Google Docs: lấy bộ số dự phòng
  const COLOR = /rgba?\(var\([^()]*\)[^()]*\)|#[0-9a-f]{3,8}\b|rgba?\([^()]*\)|\b(?:white|black)\b/gi;
  function parse(s) {
    s = s.toLowerCase();
    if (s === 'white') return [255, 255, 255, 1];
    if (s === 'black') return [0, 0, 0, 1];
    if (s[0] === '#') {
      let h = s.slice(1);
      if (h.length < 5) h = [...h].map((x) => x + x).join('');
      if (h.length !== 6 && h.length !== 8) return null;
      return [...rgb(h), h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1];
    }
    const nested = s.match(/^rgba?\(var\(--[\w-]+,\s*(\d+,\s*\d+,\s*\d+)\)(.*)\)$/);
    if (nested) s = nested[1] + nested[2];
    else if (s.includes('var(')) return null;
    const n = s.match(/[\d.]+%?/g);
    if (!n || n.length < 3 || n.slice(0, 3).some((x) => x.endsWith('%'))) return null;
    return [+n[0], +n[1], +n[2], n[3] === undefined ? 1 : n[3].endsWith('%') ? parseFloat(n[3]) / 100 : +n[3]];
  }
  function recolor(value, prop) {
    if (value.includes('url(')) return null;
    let hit = false;
    const v = value.replace(COLOR, (m) => {
      const p = parse(m), o = p && convert(...p, prop);
      if (!o) return m;
      hit = true;
      return o;
    });
    return hit ? v : null;
  }

  const PROPS = ['color', 'background-color', 'background-image', 'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color', 'fill', 'stroke', 'caret-color'];
  const SHORT = ['background', 'border', 'border-top', 'border-right', 'border-bottom', 'border-left', 'border-color'];
  function walk(rules) {
    let out = '';
    for (const r of rules) {
      if (r.selectorText && r.style) {
        let d = '';
        const add = (p, v) => {
          const n = v && recolor(v, p);
          if (n) d += `${p}:${n}${r.style.getPropertyPriority(p) ? '!important' : ''};`;
        };
        for (const p of r.style) if (p.startsWith('--') && !p.includes('shadow')) add(p, r.style.getPropertyValue(p));
        for (const p of PROPS) add(p, r.style.getPropertyValue(p));
        // dạng rút gọn có var(): các thuộc tính lẻ đọc ra rỗng
        for (const p of SHORT) { const v = r.style.getPropertyValue(p); if (v.includes('var(')) add(p, v); }
        if (d) out += `${r.selectorText}{${d}}\n`;
      } else if (r.cssRules && r.cssRules.length && !(r instanceof CSSKeyframesRule)) {
        const inner = walk(r.cssRules);
        if (inner && (r instanceof CSSMediaRule || r instanceof CSSSupportsRule)) {
          out += `@${r instanceof CSSMediaRule ? 'media' : 'supports'} ${r.conditionText}{${inner}}\n`;
        }
      }
    }
    return out;
  }

  const cache = new Map(); // sheet gốc -> { n: số luật, own }
  const page = new CSSStyleSheet();
  let pageCss = '';

  // Trang tính: lưới ô vẽ bằng canvas nên CSS không với tới. Lọc màu lúc hiển thị, KHÔNG đổi màu ô hay
  // dữ liệu trong bảng (người khác mở cùng bảng không thấy gì khác).
  // Ô đang sửa (.input-box) mang màu gốc của ô: trả lại màu gốc của Google rồi lọc y như lưới.
  const SHEET_CSS = `[id$="-grid-table-container"] > canvas, .input-box{filter:url(#nen-windows-luoi)}
      .input-box{--gm3-sys-color-surface:#fff;--gm3-sys-color-on-surface:#1f1f1f;--gm3-sys-color-primary:#0b57d0;--gm3-sys-color-inverse-primary:#a8c7fa;color:#1f1f1f}
      #docs-branding-container{background-color:transparent!important}
      #t-name-box{background-color:transparent!important;color:inherit!important}`;
  // Icon là ảnh xám đậm, chìm trên nền tối.
  const SHEET_DARK_CSS = '.docs-icon-img:not(.docs-icon-masked-image){filter:brightness(0) invert(.78) sepia(.2)}';
  function sheetFilter(dark) {
    const NS = 'http://www.w3.org/2000/svg';
    let m = document.querySelector('#nen-windows-luoi feColorMatrix');
    if (!m) {
      const svg = document.createElementNS(NS, 'svg'), f = document.createElementNS(NS, 'filter');
      svg.setAttribute('aria-hidden', 'true');
      svg.style.cssText = 'position:absolute;width:0;height:0;pointer-events:none';
      f.id = 'nen-windows-luoi';
      f.setAttribute('color-interpolation-filters', 'sRGB');
      for (const [k, v] of [['x', 0], ['y', 0], ['width', 1], ['height', 1]]) f.setAttribute(k, v);
      m = document.createElementNS(NS, 'feColorMatrix');
      f.append(m); svg.append(f); document.body.append(svg);
    }
    // sáng: trắng -> faf4ed, đen -> 575279. tối: đảo độ sáng, giữ sắc độ, rồi trắng -> 2d353b, đen -> d3c6aa
    const lo = rgb(dark ? '2d353b' : '575279'), hi = rgb(dark ? 'd3c6aa' : 'faf4ed'), Y = [.25, .6, .15];
    const values = [0, 1, 2].map((i) => {
      const k = (hi[i] - lo[i]) / 255, b = lo[i] / 255;
      const row = [0, 1, 2].map((j) => ((i === j ? 1 : 0) - (dark ? 2 * Y[j] : 0)) * k);
      return [...row, 0, dark ? k + b : b].map((v) => v.toFixed(4)).join(' ');
    }).join(' ') + ' 0 0 0 1 0';
    if (m.getAttribute('values') !== values) m.setAttribute('values', values);
  }
  function refresh() {
    if (!document.body) return;
    if (pageDark === null) {
      const p = parse(getComputedStyle(document.body).backgroundColor);
      pageDark = !!p && p[3] > 0 && p[0] + p[1] + p[2] < 300;
    }
    const own = [];
    for (const s of document.styleSheets) {
      let rules;
      try { rules = s.cssRules; } catch { continue; } // CSS từ tên miền khác: không đọc được
      let e = cache.get(s);
      if (!e || e.n !== rules.length) {
        if (!e) cache.set(s, e = { own: new CSSStyleSheet() });
        e.n = rules.length;
        e.own.replaceSync(walk(rules));
      }
      if (s.media.mediaText) e.own.media.mediaText = s.media.mediaText;
      own.push(e.own);
    }
    const dark = pageDark || (canInvert && mq.matches);
    const css = `html,body{background-color:${dark ? '#2d353b' : '#faf4ed'};color-scheme:${dark ? 'dark' : 'light'}}
      ${dark && !pageDark ? '.ita-kd-img{filter:invert(.8)}' : ''}
      ::selection{background:${dark ? '#a7c08055' : '#d7827e4d'}}
      ${isSheets ? SHEET_CSS + (dark ? SHEET_DARK_CSS : '') : ''}`;
    if (css !== pageCss) page.replaceSync(pageCss = css);
    if (isSheets) sheetFilter(dark);
    const next = [page, ...own], cur = document.adoptedStyleSheets;
    if (next.length !== cur.length || next.some((s, i) => s !== cur[i])) document.adoptedStyleSheets = next;
    paintHeader();
  }
  // Thanh tài khoản (#gb) lấy CSS từ gstatic nên phải tô theo màu đang hiển thị.
  const painted = new Map();
  function paintHeader() {
    for (const el of document.querySelectorAll('#gb, #gb *, header, header *')) {
      if (painted.has(el)) continue;
      const cs = getComputedStyle(el), todo = [];
      for (const p of ['color', 'background-color', 'fill']) {
        if (p === 'fill' && !(el instanceof SVGElement)) continue;
        const v = cs.getPropertyValue(p);
        if (OURS.has(v)) continue; // đã được luật ghi đè đổi rồi
        const n = recolor(v, p);
        if (n) todo.push([p, n]);
      }
      painted.set(el, todo);
    }
    for (const [el, todo] of painted) for (const [p, n] of todo) el.style.setProperty(p, n, 'important');
  }
  const OURS = new Set();
  const collect = (P) => { for (const [, h] of P.ramp) OURS.add(`rgb(${rgb(h).join(', ')})`); for (const k of ['accent', 'soft']) if (P[k]) OURS.add(`rgb(${rgb(P[k]).join(', ')})`); };
  [DAWN, INVERT, NIGHT].forEach(collect);
  ['7fbbb3', '48654f'].forEach((h) => OURS.add(`rgb(${rgb(h).join(', ')})`));

  let timer = 0;
  const later = () => { if (!timer) timer = setTimeout(() => { timer = 0; refresh(); }, 150); };
  function start() {
    refresh();
    new MutationObserver(later).observe(document.documentElement, { childList: true, subtree: true });
    addEventListener('load', later);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true }); else start();
  mq.addEventListener('change', () => {
    if (!canInvert) return; // Google Tìm kiếm tự đổi nền khi trang tải lại
    for (const [el, todo] of painted) for (const [p] of todo) el.style.removeProperty(p);
    painted.clear(); cache.clear(); refresh();
  });
})();
