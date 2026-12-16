(function () {
  'use strict';

  var LANGS = {
    w:   { label: '繁體書面語', keys: ['w'] },
    c:   { label: '廣東話口語', keys: ['c'] },
    e:   { label: 'English', keys: ['e'] },
    we:  { label: '雙語（書面＋英文）', keys: ['w', 'e'] },
    ew:  { label: '雙語（英文＋書面）', keys: ['e', 'w'] },
    wce: { label: '三語（書面＋廣東話＋English）', keys: ['w', 'c', 'e'], promptOnly: true }
  };
  var FORMATS = {
    a4:  { label: 'A4 橫版 PDF', w: 1528, h: 1080, kind: 'pdf', landscape: true },
    sq:  { label: '正方形 PDF', w: 1080, kind: 'pdf', square: true },
    img: { label: '只要圖檔', w: 1080, kind: 'img' }
  };
  var BASE = 900;
  var MAX_IMG_W = 1080;
  var data = null;
  var scenesByTheme = {};

  var EXT_ZOOM = 1.6;

  // 900px 基準 px：內文中／英（舊值 37/35、35/32、32/31、29/29 的兩倍左右）、每行中文字數上限
  var AGE_TYPE = {
    '0–2 歲': { zh: 72, en: 68, cpl: 11 },
    '2–3 歲': { zh: 68, en: 62, cpl: 12 },
    '3–4 歲': { zh: 64, en: 62, cpl: 13 },
    '5–6 歲': { zh: 58, en: 58, cpl: 14 }
  };
  var COVER_PX = { zh: 80, en: 60, num: 17 };

  function init(d) { data = d; }

  function setScenes(arr) {
    scenesByTheme = {};
    (arr || []).forEach(function (sc) { if (sc && sc.theme) scenesByTheme[sc.theme] = sc; });
  }

  function sizesFor(age) {
    var a = AGE_TYPE[age] || AGE_TYPE['3–4 歲'];
    return { zh: a.zh, en: a.en, cpl: a.cpl, czh: COVER_PX.zh, cen: COVER_PX.en, num: COVER_PX.num, ccpl: Math.floor((BASE - 56) / COVER_PX.zh) };
  }

  var OPEN_P = '，。！？、；：」』）”’';
  function wrapZh(text, n) {
    var clauses = String(text).match(/[^，。！？、；：]+[，。！？、；：]?|[，。！？、；：]/g) || [String(text)];
    var lines = [], cur = '';
    clauses.forEach(function (c) {
      while (c.length > n) {
        var cut = n;
        if (OPEN_P.indexOf(c.charAt(cut)) >= 0) cut -= 1;
        if (cur) { lines.push(cur); cur = ''; }
        lines.push(c.slice(0, cut));
        c = c.slice(cut);
      }
      if (!c) return;
      if ((cur + c).length <= n) cur += c;
      else { if (cur) lines.push(cur); cur = c; }
    });
    if (cur) lines.push(cur);
    return lines;
  }

  function fill(t, name, theme) { var r = String(t == null ? '' : t).replace(/\{N\}/g, name); return theme == null ? r : r.replace(/\{T\}/g, theme); }
  function isEn(k) { return k === 'e'; }

  function titleParts(pack, lang, name) {
    var T = pack.title;
    var map = { w: T.zh, c: T.canto, e: T.en };
    return LANGS[lang].keys.slice(0, 2).map(function (k) {
      return { cls: isEn(k) ? 'en' : 'zh', text: fill(map[k], name) };
    });
  }

  function bookTitle(pack, lang, name) { return titleParts(pack, lang, name)[0].text; }

  function pageLines(pg, lang, name) {
    return LANGS[lang].keys.map(function (k) {
      return { cls: isEn(k) ? 'en' : 'zh', text: fill(pg[k], name) };
    });
  }

  function specLines(spec, lang, name) {
    if (spec.type === 'cover') return titleParts(spec.pack, lang, name);
    return spec.pg ? pageLines(spec.pg, lang, name) : [];
  }

  function pagesFor(pack) {
    var list = [{ type: 'cover', img: pack.cover }];
    pack.pages.forEach(function (pg) { list.push({ type: 'img', pg: pg, img: pg.img }); });
    var sc = scenesByTheme[pack.theme];
    if (sc) list.push({ type: 'scene', img: sc.img, pg: sc });
    if (sc && sc.ext && pack.pages.length) list.push({ type: 'ext', img: pack.pages[pack.pages.length - 1].img, pg: sc.ext });
    return list;
  }

  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  var CHEV_L = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 5.5-6.5 6.5 6.5 6.5"/></svg>';
  var CHEV_R = '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 5.5 6.5 6.5-6.5 6.5"/></svg>';

  // 網上翻書：每頁用 PDF 同一套 canvas 畫法（PDFExport.drawPage），睇到嘅版面＝下載到嘅版面
  function mount(container, pack, o) {
    var X = window.PDFExport;
    var fmt = FORMATS[o.fmt] || FORMATS.a4;
    var G = X.geometry(fmt);
    var specs = pagesFor(pack);
    var total = specs.length;
    var idx = 0, alive = true, token = 0;
    var cache = {};
    function img(f) {
      if (!cache[f]) cache[f] = X.loadImage(f).catch(function (e) { delete cache[f]; throw e; });
      return cache[f];
    }

    container.innerHTML = '';
    var stage = el('div', 'bk-stage');
    var sheet = el('div', 'bk-sheet is-busy');
    sheet.style.aspectRatio = G.W + ' / ' + G.H;
    var canvas = document.createElement('canvas');
    canvas.width = G.W;
    canvas.height = G.H;
    canvas.className = 'bk-canvas';
    canvas.setAttribute('role', 'img');
    var veil = el('div', 'bk-veil');
    veil.appendChild(el('span', 'bk-spin'));
    var err = el('div', 'bk-err', '插圖載入唔到，請檢查網絡再試');
    sheet.appendChild(canvas); sheet.appendChild(veil); sheet.appendChild(err);
    stage.appendChild(sheet);

    var nav = el('div', 'viewer-nav');
    var prev = el('button', 'roundbtn');
    var next = el('button', 'roundbtn');
    prev.type = next.type = 'button';
    prev.innerHTML = CHEV_L;
    next.innerHTML = CHEV_R;
    prev.setAttribute('aria-label', '上一頁');
    next.setAttribute('aria-label', '下一頁');
    var pager = el('div', 'pager');
    pager.setAttribute('aria-live', 'polite');
    nav.appendChild(prev); nav.appendChild(pager); nav.appendChild(next);
    var dots = el('div', 'dots');
    var dotEls = specs.map(function (_, i) {
      var d = el('button');
      d.type = 'button';
      d.setAttribute('aria-label', '去第 ' + (i + 1) + ' 頁');
      d.addEventListener('click', function () { go(i); });
      dots.appendChild(d);
      return d;
    });
    container.appendChild(stage); container.appendChild(nav); container.appendChild(dots);

    var ctx = canvas.getContext('2d');
    var fonts = X.loadFonts(X.textSample(specs, pack, o), 2500);

    function pageLabel(i) {
      var spec = specs[i];
      var lines = specLines(spec.type === 'cover' ? { type: 'cover', pack: pack } : spec, o.lang, o.name);
      return (i === 0 ? '封面：' : '第 ' + (i + 1) + ' 頁：') + lines.map(function (l) { return l.text; }).join(' ');
    }

    function paint(i, dir) {
      var my = ++token, spec = specs[i];
      sheet.classList.add('is-busy');
      var pic = spec.img ? img(spec.img) : Promise.resolve(null);
      Promise.all([fonts, pic.catch(function () { return false; })]).then(function (r) {
        if (!alive || my !== token) return;
        var map = {};
        if (spec.img && r[1]) map[spec.img] = r[1];
        X.drawPage(ctx, spec, pack, o, map, G, i + 1);
        canvas.setAttribute('aria-label', pageLabel(i));
        sheet.classList.remove('is-busy');
        sheet.classList.toggle('is-err', r[1] === false);
        if (dir) {
          sheet.classList.remove('turn-l', 'turn-r');
          void sheet.offsetWidth;
          sheet.classList.add(dir > 0 ? 'turn-r' : 'turn-l');
        }
      });
      [i + 1, i - 1, i + 2].forEach(function (k) {
        var s = specs[k];
        if (s && s.img) img(s.img).catch(function () {});
      });
    }

    function update() {
      pager.textContent = '第 ' + (idx + 1) + ' 頁 / 共 ' + total + ' 頁';
      prev.disabled = idx === 0;
      next.disabled = idx === total - 1;
      dotEls.forEach(function (d, i) {
        d.classList.toggle('on', i === idx);
        if (i === idx) d.setAttribute('aria-current', 'true'); else d.removeAttribute('aria-current');
      });
    }
    function go(i) {
      i = Math.max(0, Math.min(total - 1, i));
      if (i === idx) return;
      var dir = i - idx;
      idx = i;
      update();
      paint(idx, dir);
    }
    function onKey(e) {
      if (e.target && /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) return;
      if (e.key === 'ArrowLeft') go(idx - 1);
      else if (e.key === 'ArrowRight') go(idx + 1);
    }
    function onFonts() { if (alive) paint(idx, 0); }
    prev.addEventListener('click', function () { go(idx - 1); });
    next.addEventListener('click', function () { go(idx + 1); });
    document.addEventListener('keydown', onKey);
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', onFonts);

    // 撳書頁左右兩邊都可以翻頁；手機打橫掃都得
    var sx = null, swiped = false;
    sheet.addEventListener('click', function (e) {
      if (swiped) { swiped = false; return; }
      var b = sheet.getBoundingClientRect(), x = (e.clientX - b.left) / b.width;
      if (x > 0.6) go(idx + 1);
      else if (x < 0.4) go(idx - 1);
    });
    sheet.addEventListener('touchstart', function (e) { sx = e.touches[0].clientX; swiped = false; }, { passive: true });
    sheet.addEventListener('touchend', function (e) {
      if (sx == null) return;
      var dx = e.changedTouches[0].clientX - sx;
      sx = null;
      if (Math.abs(dx) > 48) { swiped = true; go(idx + (dx < 0 ? 1 : -1)); }
    });

    update();
    paint(0, 0);

    return {
      go: go,
      destroy: function () {
        alive = false;
        document.removeEventListener('keydown', onKey);
        if (document.fonts && document.fonts.removeEventListener) document.fonts.removeEventListener('loadingdone', onFonts);
      }
    };
  }

  window.Book = {
    LANGS: LANGS, FORMATS: FORMATS, EXT_ZOOM: EXT_ZOOM, BASE: BASE, MAX_IMG_W: MAX_IMG_W, AGE_TYPE: AGE_TYPE, wrapZh: wrapZh,
    init: init, setScenes: setScenes, specLines: specLines, sizesFor: sizesFor, fill: fill, titleParts: titleParts, bookTitle: bookTitle,
    pageLines: pageLines, pagesFor: pagesFor, mount: mount
  };
})();
