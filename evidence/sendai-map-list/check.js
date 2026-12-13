// 地圖固定＋列表自己捲（sendai-map-list）檢查：node evidence/sendai-map-list/check.js
// 用 headless Chromium 打開分支上的 index.html，截圖、量測、和 main 73af1ae 比對。失敗時 exit 1。
const {chromium} = require('playwright');
const {execSync} = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '../..'), OUT = __dirname, BASE = '73af1aec0743d663b9967ecdffa9e2b5731f4fc4';
const SIZES = [[390, 844], [360, 640], [430, 932]];
const results = [], M = {};
const ok = (name, pass, detail) => { results.push({name, pass: !!pass}); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); };
const r1 = x => Math.round(x * 10) / 10;
const rnd = o => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' ? r1(v) : v));
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const git = a => execSync('git ' + a, {cwd: ROOT, maxBuffer: 1 << 28});
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const THREE_SHA = '7b1c5d75b28d9de15042e2b374f83566d8c7146697af8fdeb4558b0fb528a585';
let DATA, CATS, PROMO;

// ---------- 1. 資料與 main 73af1ae 比對（不開瀏覽器） ----------
function dataCheck() {
  const cur = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), old = git(`show ${BASE}:index.html`).toString('utf8');
  const pick = (s, re) => s.split('\n').filter(l => re.test(l));
  const a = pick(cur, /^const (PLAN|DATA)=/), b = pick(old, /^const (PLAN|DATA)=/);
  ok('data: index.html 的 PLAN／DATA／CATS／MAPS／IMG 兩行（店家資料、座標、分類色、樓層圖）與 main 73af1ae 逐位元組相同', a.length === 2 && b.length === 2 && a[0] === b[0] && a[1] === b[1], {bytes: Buffer.byteLength(a.join('\n')), sha256: sha(a.join('\n')).slice(0, 16), main: sha(b.join('\n')).slice(0, 16)});
  const pa = pick(cur, /^const PROMO=/), pb = pick(old, /^const PROMO=/);
  ok('promo: index.html 的 PROMO 那一行（12/15 促銷內容與分類判斷）與 main 逐位元組相同', pa.length === 1 && pb.length === 1 && pa[0] === pb[0], {bytes: Buffer.byteLength(pa[0]), sha256: sha(pa[0]).slice(0, 16), main: sha(pb[0]).slice(0, 16)});
  const {build} = require(path.join(ROOT, 'tools/build-promo-1215.js'));
  let line = null, err = ''; try { line = build().line; } catch (e) { err = e.message; }
  ok('promo: 用 tools/build-promo-1215.js 從 data/promotions-1215/ 重新產生，結果與頁面上的 PROMO 行逐位元組相同', line === pa[0], err);
  const files = ['shop_locations_v2.csv', 'vendor/three.min.js', 'vendor/three.LICENSE', 'tools/build-promo-1215.js', ...fs.readdirSync(path.join(ROOT, 'data/promotions-1215')).map(n => 'data/promotions-1215/' + n)];
  const diff = files.filter(f => sha(fs.readFileSync(path.join(ROOT, f))) !== sha(git(`show ${BASE}:${f}`)));
  ok(`data: shop_locations_v2.csv、data/promotions-1215/ 四份、tools/、vendor/ 共 ${files.length} 個檔與 main 的 sha256 相同`, diff.length === 0 && files.length === 8, {csv: sha(fs.readFileSync(path.join(ROOT, 'shop_locations_v2.csv'))).slice(0, 16), diff});
  const changed = git(`diff --name-only ${BASE}`).toString().trim().split('\n').filter(Boolean).concat(git('ls-files --others --exclude-standard').toString().trim().split('\n').filter(Boolean));
  const outside = changed.filter(f => f !== 'index.html' && !f.startsWith('evidence/sendai-map-list/'));
  ok('data: 相對 main 只動了 index.html 和 evidence/sendai-map-list/', outside.length === 0, {changed: changed.length, outside});
  const A = vm.runInNewContext(a.concat(pa).join('\n') + ';({PLAN,DATA,CATS,MAPS,IMG,PROMO})');
  DATA = A.DATA; CATS = A.CATS; PROMO = A.PROMO;
  ok('data: DATA 111 家、有座標 110 家', DATA.length === 111 && DATA.filter(d => d.located).length === 110);
  const rows = []; let f = [], cell = '', q = false;
  for (const ch of fs.readFileSync(path.join(ROOT, 'shop_locations_v2.csv'), 'utf8').replace(/^﻿/, '')) {
    if (q) { if (ch === '"') q = false; else cell += ch; } else if (ch === '"') q = true; else if (ch === ',') { f.push(cell); cell = ''; }
    else if (ch === '\n') { f.push(cell.replace(/\r$/, '')); rows.push(f); f = []; cell = ''; } else cell += ch; }
  if (cell || f.length) { f.push(cell); rows.push(f); }
  const body = rows.slice(1).filter(r => r.length > 1); let nameBad = 0, xyBad = 0, located = 0;
  body.forEach((r, i) => { const d = DATA[i]; if (!d || d['日文店名'] !== r[1]) { nameBad++; return; } if (d.located) { located++; if (Math.abs(d.x - +r[6]) >= 0.05 || Math.abs(d.y - +r[7]) >= 0.05) xyBad++; } });
  ok('data: shop_locations_v2.csv 111 列與頁面 DATA 店名不符 0、座標不符 0（對到 110 家）', body.length === 111 && nameBad === 0 && xyBad === 0 && located === 110, {rows: body.length, nameBad, xyBad, located});
  ok('src: 拖曳旋轉仍用 d.rx（無 d.ry）', /d\.rx-\(e\.clientY-d\.y\)/.test(cur) && !/d\.ry/.test(cur));
  ok('src: Three.js 用相對路徑 vendor/three.min.js 載入，頁面沒有 http(s) 的 script／stylesheet', /<script src="vendor\/three\.min\.js"><\/script>/.test(cur) && !/<script[^>]+src=["']?(https?:)?\/\//.test(cur) && !/<link[^>]+href=["']?(https?:)?\/\//.test(cur));
  ok('src: vendor/three.min.js 是 three@0.159.0（sha256 相符）', sha(fs.readFileSync(path.join(ROOT, 'vendor/three.min.js'))) === THREE_SHA);
  ok('src: 列表底部 padding 含 env(safe-area-inset-bottom)、標題列含 env(safe-area-inset-top)', /#list\{[^}]*env\(safe-area-inset-bottom\)/.test(cur) && /header\.top\{[^}]*env\(safe-area-inset-top\)/.test(cur));
  ok('src: 沒有金鑰樣式字串（api key／token／secret）', !/(api[_-]?key|secret|access[_-]?token|bearer )\s*[:=]/i.test(cur.replace(/^const DATA=.*$/m, '')));
}

// ---------- 頁面內量測 ----------
const inPage = {
  // 固定區塊與其中每個控制項的位置（用來比對「點分類／篩選前後有沒有跳」）
  chrome: () => { const o = {}; const add = (k, e) => { const r = e.getBoundingClientRect(); o[k] = [r.left, r.top, r.width, r.height].map(v => Math.round(v * 100) / 100); };
    ['header.top', '.maphead', '#viewSeg', '#infoBtn', '#mapstage', '#legendbar', '#mapinfo', '#legend3d', '#listbar', '#q', '#catEntry', '#promoEntry', '#reset', '#filterRow', '#floorSeg', '#listwrap', '#list', '#rail'].forEach(s => add(s, document.querySelector(s)));
    document.querySelectorAll('#filterRow .chip,#floorSeg button,#viewSeg button').forEach((e, i) => add('ctl' + i + ':' + e.textContent.trim().slice(0, 2), e));
    return o; },
  // 主要觸控：看得到、點得到的 button（地圖標記除外）、select、input、卡片連結、summary。捲動區裡的只算露出來的部分。
  touch: () => {
    const vis = e => { const r = e.getBoundingClientRect(), s = e.closest('#filterRow,#list'), c = s ? s.getBoundingClientRect() : r;
      const left = Math.max(r.left, c.left), right = Math.min(r.right, c.right), top = Math.max(r.top, c.top), bottom = Math.min(r.bottom, c.bottom);
      return {left, right, top, bottom, width: r.width && right - left, height: bottom - top, full: r}; };
    const els = [...document.querySelectorAll('button:not(.mk),select,input,.foot a,.pp a,.fi a,summary')].map(e => ({e, r: vis(e)}))
      .filter(({e, r}) => { if (r.width <= 0 || r.height <= 0) return false; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && (e === t || e.contains(t)); });
    const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className ? '.' + e.className : '')) + ':' + (e.textContent || '').trim().slice(0, 8);
    const small = els.filter(({r}) => r.full.width < 43.99 || r.full.height < 43.99).map(({e, r}) => name(e) + ' ' + Math.round(r.full.width) + '×' + Math.round(r.full.height));
    const close = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i], b = els[j]; if (a.e.parentNode === b.e.parentNode && a.e.parentNode.classList.contains('seg')) continue;
      // 列表裡的東西捲到固定區塊旁邊是捲動造成的，不是版面上的相鄰
      if (!!a.e.closest('#list') !== !!b.e.closest('#list')) continue;
      const dx = Math.max(a.r.full.left - b.r.full.right, b.r.full.left - a.r.full.right), dy = Math.max(a.r.full.top - b.r.full.bottom, b.r.full.top - a.r.full.bottom), g = Math.max(dx, dy);
      if (g < 7.99) close.push(name(a.e) + ' ↔ ' + name(b.e) + ' ' + Math.round(g * 10) / 10);
    }
    return {n: els.length, small, close};
  },
  // 文字裁切／橫向溢出：頁面與列表不可橫向溢出；文字元素不可被自己裁掉；不在橫捲容器裡的不可超出畫面
  clip: () => {
    const bad = [], W = innerWidth, L = document.getElementById('list');
    if (document.documentElement.scrollWidth > W) bad.push('page scrollWidth ' + document.documentElement.scrollWidth);
    if (document.documentElement.scrollHeight > innerHeight) bad.push('page scrollHeight ' + document.documentElement.scrollHeight);
    if (L.scrollWidth > L.clientWidth) bad.push('list scrollWidth ' + L.scrollWidth + '>' + L.clientWidth);
    const fr = document.getElementById('filterRow'); if (fr.scrollWidth > fr.clientWidth) bad.push('filterRow 要橫捲 ' + fr.scrollWidth + '>' + fr.clientWidth);
    document.querySelectorAll('h1,h2,h3,#count,#count span,#mapinfo,button:not(.mk),select,.tag,.pb,.jp,.desc,.pt,.pc,.pw,.phead,.pinhead span,#ctl3d label,#legend3d span,.sheet p,#facBox summary').forEach(e => {
      const r = e.getBoundingClientRect(); if (!r.width) return; const id = (e.id || e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 8);
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) bad.push('clip ' + id);
      if (!e.closest('#legend3d,.scroll') && (r.left < -0.5 || r.right > W + 0.5)) bad.push('off ' + id);
      const lr = L.getBoundingClientRect(), rail = document.getElementById('rail').getBoundingClientRect();
      if (e.closest('#list') && !e.closest('.scroll') && (r.left < lr.left - 0.5 || r.right > rail.left + 0.5)) bad.push('under-rail ' + id);
    });
    return bad;
  },
  // 文字重疊：同一個容器裡的文字方塊兩兩不可相交（>1px）。只看畫面上看得到的。
  overlap: () => {
    const bad = [], H = innerHeight, groups = [['.maphead>*'], ['#legendbar>*'], ['#legend3d>span'], ['#listbar .barrow>*'], ['#filterRow>*'], ['.listhead>*'], ['#ctl3d>label'], ['#v3d .zoomctl>button'], ['#vp .zoomctl>button'], ['.sheet:not(.hidden)>*'], ['.sheet:not(.hidden) .row>*']];
    document.querySelectorAll('#list .card .body,#list .promo,#list .pi,#list .foot,#list .tags,#list .phead,#list .pl,#listin,#cards,#facBox summary').forEach(c => groups.push([null, [...c.children]]));
    for (const [selr, kids] of groups) {
      const els = (kids || [...document.querySelectorAll(selr)]).map(e => ({e, r: e.getBoundingClientRect()})).filter(x => x.r.width > 0 && x.r.height > 0 && x.r.bottom > 0 && x.r.top < H);
      for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i].r, b = els[j].r;
        const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > 1 && oy > 1) bad.push((els[i].e.id || els[i].e.className || els[i].e.tagName) + ' × ' + (els[j].e.id || els[j].e.className || els[j].e.tagName) + ' ' + Math.round(ox) + '×' + Math.round(oy)); } }
    // 固定區塊彼此也不可重疊，且由上到下排滿整個畫面
    const order = ['header.top', '#mappanel', '#listbar', '#listwrap'].map(s => document.querySelector(s).getBoundingClientRect());
    for (let i = 1; i < order.length; i++) if (Math.abs(order[i].top - order[i - 1].bottom) > 0.5) bad.push('block gap/overlap ' + i + ' ' + (order[i].top - order[i - 1].bottom));
    if (Math.abs(order[0].top) > 0.5 || Math.abs(order[3].bottom - H) > 0.5) bad.push('blocks do not fill viewport');
    return bad;
  },
  list: () => { const L = document.getElementById('list'), r = L.getBoundingClientRect(), th = document.getElementById('thumb').getBoundingClientRect(), rail = document.getElementById('rail').getBoundingClientRect(), cs = getComputedStyle(L);
    const cards = [...document.querySelectorAll('#cards .card')].map(c => c.getBoundingClientRect());
    return {top: r.top, bottom: r.bottom, h: r.height, scrollTop: L.scrollTop, scrollH: L.scrollHeight, clientH: L.clientHeight, overflowY: cs.overflowY, pageY: scrollY, innerH: innerHeight,
      thumb: [th.left, th.top, th.width, th.height], rail: [rail.left, rail.top, rail.width, rail.height], thumbBg: getComputedStyle(document.getElementById('thumb')).backgroundColor, railBg: getComputedStyle(document.getElementById('rail')).backgroundColor,
      firstCardTop: cards[0] ? cards[0].top : null, fullCards: cards.filter(c => c.top >= r.top && c.bottom <= r.bottom).length, cardH: cards.slice(0, 3).map(c => Math.round(c.height))}; },
  // 立體視圖量測（沿用 sendai-mobile-3d 的算法）：聯集、.fltag、畫布上實際畫出來的像素範圍
  d3: (withPixels) => {
    const S = document.getElementById('v3d').getBoundingClientRect(), i = window.__3d.info();
    const pad = r => ({left: r.left - S.left, top: r.top - S.top, right: S.right - r.right, bottom: S.bottom - r.bottom});
    const tags = {}; document.querySelectorAll('#v3d .fltag').forEach(t => { const r = t.getBoundingClientRect(); tags[t.textContent] = {rect: [r.left, r.top, r.right, r.bottom], pad: pad(r)}; });
    const tagMin = Math.min(...Object.values(tags).flatMap(t => Object.values(t.pad)));
    const out = {stage: [S.left, S.top, S.right, S.bottom], dist: i.dist, camDist: i.camDist, zoom: i.zoom, pan: i.pan, rx: i.rx, rz: i.rz, gap: i.gap, union: i.pad, tags, tagMin, min: Math.min(tagMin, ...Object.values(i.pad)), sel: i.buildings.filter(b => b.sel).map(b => b.id)};
    if (withPixels) { const c = document.getElementById('scene'); window.__3d.pixel(S.left + 1, S.top + 1);
      const k = c.width / S.width, t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0);
      const d = g.getImageData(0, 0, t.width, t.height).data; let l = 1e9, tt = 1e9, r = -1, b = -1, n = 0;
      for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width; x++) if (d[(y * t.width + x) * 4 + 3] > 8) { n++; if (x < l) l = x; if (x > r) r = x; if (y < tt) tt = y; if (y > b) b = y; }
      out.drawn = {pixels: n, left: l / k, top: tt / k, right: S.width - (r + 1) / k, bottom: S.height - (b + 1) / k}; out.canvas = [c.width, c.height]; }
    return out;
  },
  promo: () => ({cards: [...document.querySelectorAll('#cards .card')].map(c => { const p = c.querySelector('.promo'); return [c.dataset.id, p ? p.outerHTML : '']; }),
    fac: [...document.querySelectorAll('#facBox .fi')].map(e => e.outerHTML), facSummary: document.querySelector('#facBox summary').textContent, facP: [...document.querySelectorAll('#facBox .fb>p')].slice(1).map(e => e.textContent),
    hits: Object.fromEntries(['valid', 'own', 'cond', 'unk'].map(f => [f, DATA.filter(r => pHit(r, f)).map(r => r.id)])),
    chipN: [...document.querySelectorAll('#promoRow .chip')].map(b => b.dataset.p + ':' + b.querySelector('.n').textContent), src: document.getElementById('promoSrc').textContent,
    status: DATA.map(r => [r.id, (pOf(r) || {}).s || ''])}),
};

(async () => {
  dataCheck();
  const browser = await chromium.launch();
  // ---------- 2. 12/15 促銷：main 的頁面和這個分支的頁面實際畫出來的內容比對 ----------
  {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'main-')); fs.mkdirSync(path.join(tmp, 'vendor'));
    fs.writeFileSync(path.join(tmp, 'index.html'), git(`show ${BASE}:index.html`)); fs.writeFileSync(path.join(tmp, 'vendor/three.min.js'), git(`show ${BASE}:vendor/three.min.js`));
    const get = async file => { const ctx = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}); const p = await ctx.newPage(); await p.goto('file://' + file); await p.waitForTimeout(300); const o = await p.evaluate(inPage.promo); await ctx.close(); return o; };
    const a = await get(path.join(ROOT, 'index.html')), b = await get(path.join(tmp, 'index.html'));
    const diff = a.cards.filter((c, i) => !b.cards[i] || b.cards[i][0] !== c[0] || b.cards[i][1] !== c[1]).map(c => c[0]);
    ok('promo: 111 張卡片的促銷區塊（內容、條件、期間、判斷、來源連結、標示）HTML 與 main 的頁面逐字相同', a.cards.length === 111 && b.cards.length === 111 && diff.length === 0, {cards: a.cards.length, withPromo: a.cards.filter(c => c[1]).length, diff});
    ok('promo: 每家店的促銷分類（own／cond／unk／ended／unclear／workshop／無）與 main 相同', JSON.stringify(a.status) === JSON.stringify(b.status), {withStatus: a.status.filter(s => s[1]).length});
    ok('promo: 四個促銷篩選（12/15 有促銷／店家促銷／只有條件式／期間不明）篩出來的店與 main 相同', JSON.stringify(a.hits) === JSON.stringify(b.hits) && JSON.stringify(a.chipN) === JSON.stringify(b.chipN), a.chipN);
    ok('promo: 全館條件式優惠 2 項、12/15 促銷摘要、不計入名單、資料來源說明與 main 逐字相同（沒有翻譯、沒有增加其他全館活動）', a.fac.length === 2 && JSON.stringify(a.fac) === JSON.stringify(b.fac) && a.facSummary === b.facSummary && JSON.stringify(a.facP) === JSON.stringify(b.facP) && a.src === b.src, {fac: a.fac.length, summary: a.facSummary});
    fs.rmSync(tmp, {recursive: true});
  }

  for (const [w, h] of SIZES) {
    const ctx = await browser.newContext({viewport: {width: w, height: h}, deviceScaleFactor: 2, isMobile: true, hasTouch: true});
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    const ext = []; page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) ext.push(r.url()); });
    const cdp = await ctx.newCDPSession(page);
    await page.goto('file://' + path.join(ROOT, 'index.html')); await page.waitForTimeout(400);
    const shot = n => page.screenshot({path: path.join(OUT, `${n}_${w}.png`)});
    const T = `${w}×${h} `, m = M[w] = {};
    const wait = ms => page.waitForTimeout(ms);
    const scene = async (name, doShot) => {
      const t = await page.evaluate(inPage.touch), c = await page.evaluate(inPage.clip), o = await page.evaluate(inPage.overlap);
      m[name] = {touchN: t.n, small: t.small, close: t.close, clip: c, overlap: o};
      ok(T + name + ': 主要觸控全部 ≥44×44', t.small.length === 0, {controls: t.n, under44: t.small});
      ok(T + name + ': 相鄰觸控間距 ≥8', t.close.length === 0, {under8: t.close});
      ok(T + name + ': 文字裁切／橫向溢出 0', c.length === 0, c);
      ok(T + name + ': 文字或區塊重疊 0', o.length === 0, o.slice(0, 6));
      if (doShot) await shot(name);
    };
    const count = () => page.$eval('#count b', e => +e.textContent);
    const chrome = () => page.evaluate(inPage.chrome);
    const sameChrome = (a, b) => Object.keys(a).filter(k => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    const touch = async (type, pts) => cdp.send('Input.dispatchTouchEvent', {type, touchPoints: pts.map((p, i) => ({x: p[0], y: p[1], id: i}))});
    // 雙指：兩指從相距 d0 變成相距 d1（水平張開／併攏），中點可同時移動
    const pinch = async (cx, cy, d0, d1, mv = [0, 0], steps = 8) => {
      await touch('touchStart', [[cx - d0 / 2, cy], [cx + d0 / 2, cy]]);
      for (let i = 1; i <= steps; i++) { const d = d0 + (d1 - d0) * i / steps, x = cx + mv[0] * i / steps, y = cy + mv[1] * i / steps; await touch('touchMove', [[x - d / 2, y], [x + d / 2, y]]); }
      await touch('touchEnd', []); await wait(120); };
    const swipe = async (x, y0, y1, steps = 10) => { await touch('touchStart', [[x, y0]]); for (let i = 1; i <= steps; i++) await touch('touchMove', [[x, y0 + (y1 - y0) * i / steps]]); await touch('touchEnd', []); await wait(700); };

    // ---------- 3. 同一畫面：上面地圖、下面列表 ----------
    const c0 = await chrome(), L0 = await page.evaluate(inPage.list); m.chrome = c0; m.list = rnd(L0);
    const one = await page.evaluate(() => ({mapVisible: document.getElementById('mapstage').getBoundingClientRect().height, listVisible: document.getElementById('list').getBoundingClientRect().height, mobilebar: !!document.querySelector('.mobilebar,#mbMap,#mbList'), bodyClass: document.body.className, markers: document.querySelectorAll('#markers .mk').length, cards: document.querySelectorAll('#cards .card').length}));
    ok(T + '合併: 地圖和店家列表在同一畫面（沒有「店家列表／樓層圖」切換列），地圖在上、列表在下', one.mapVisible > 150 && one.listVisible > 150 && !one.mobilebar && one.markers > 40 && one.cards === 111 && c0['#mapstage'][1] + c0['#mapstage'][3] <= c0['#listbar'][1] && c0['#listbar'][1] + c0['#listbar'][3] <= c0['#list'][1] + 0.5, {mapH: one.mapVisible, listH: one.listVisible, markers: one.markers, cards: one.cards});
    ok(T + '合併: 整頁不捲動（scrollHeight ≤ 視窗高、scrollWidth ≤ 視窗寬），列表底邊＝視窗底', L0.pageY === 0 && Math.abs(L0.bottom - h) <= 0.5 && await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth), {listBottom: L0.bottom});
    ok(T + '列表: 預設 111 家', await count() === 111);
    ok(T + '列表: 內容比可視區長、overflow-y 是 scroll（自己捲）', L0.scrollH > L0.clientH + 200 && L0.overflowY === 'scroll', {scrollH: L0.scrollH, clientH: L0.clientH});
    ok(T + '卷軸: 沒捲動時就看得到（軌道 16px、捲動塊 ≥6px 寬 ≥36px 高、在列表右緣內、顏色和軌道不同）', L0.rail[2] >= 12 && L0.thumb[2] >= 6 && L0.thumb[3] >= 36 && L0.thumb[0] >= L0.rail[0] && L0.thumb[0] + L0.thumb[2] <= w + 0.5 && L0.thumb[1] >= L0.top - 0.5 && L0.thumbBg !== L0.railBg && L0.thumbBg !== 'rgba(0, 0, 0, 0)', {rail: rnd(L0.rail), thumb: rnd(L0.thumb), thumbBg: L0.thumbBg, railBg: L0.railBg});
    await scene('default', true);

    // ---------- 4. 地圖固定、列表獨立捲動 ----------
    await swipe(w / 2 - 20, L0.top + L0.h - 30, L0.top + 20);
    const L1 = await page.evaluate(inPage.list), c1 = await chrome();
    ok(T + '捲動: 手指在列表上往上滑 → 列表 scrollTop 變大、卡片往上移', L1.scrollTop > 60 && L1.firstCardTop < L0.firstCardTop - 60, {scrollTop: r1(L1.scrollTop), firstCardTop: [r1(L0.firstCardTop), r1(L1.firstCardTop)]});
    ok(T + '固定: 列表捲動後，標題／地圖／圖例／篩選列每個元素位置完全沒變、window.scrollY 仍為 0', sameChrome(c0, c1).length === 0 && L1.pageY === 0, {moved: sameChrome(c0, c1), elements: Object.keys(c0).length});
    ok(T + '卷軸: 捲動後捲動塊跟著往下移', L1.thumb[1] > L0.thumb[1] + 0.5, {thumbTop: [r1(L0.thumb[1]), r1(L1.thumb[1])]});
    await page.evaluate(() => { const L = document.getElementById('list'); L.scrollTop = L.scrollHeight; }); await wait(150);
    const L2 = await page.evaluate(inPage.list), c2 = await chrome();
    ok(T + '捲動: 可以捲到最底（scrollTop＝scrollHeight−clientHeight），捲動塊到軌道底，地圖仍然沒動', Math.abs(L2.scrollTop - (L2.scrollH - L2.clientH)) <= 1 && Math.abs(L2.thumb[1] + L2.thumb[3] - (L2.rail[1] + L2.rail[3])) <= 1 && sameChrome(c0, c2).length === 0 && L2.pageY === 0, {scrollTop: r1(L2.scrollTop), max: L2.scrollH - L2.clientH});
    // 拖卷軸
    await page.evaluate(() => document.getElementById('list').scrollTop = 0); await wait(100);
    const La = await page.evaluate(inPage.list), tx0 = La.thumb[0] + La.thumb[2] / 2, ty0 = La.thumb[1] + La.thumb[3] / 2;
    await touch('touchStart', [[tx0, ty0]]); for (let i = 1; i <= 6; i++) await touch('touchMove', [[tx0, ty0 + 10 * i]]); await touch('touchEnd', []); await wait(150);
    const Lb = await page.evaluate(inPage.list), expect = 60 / (La.rail[3] - La.thumb[3]) * (La.scrollH - La.clientH);
    ok(T + '卷軸: 手指拖捲動塊 60px → 列表照比例捲動（誤差 ≤3%）', Math.abs(Lb.scrollTop - expect) <= expect * 0.03 + 2, {scrollTop: r1(Lb.scrollTop), expect: r1(expect)});
    await page.evaluate(() => document.getElementById('list').scrollTop = 500); await wait(150);
    await scene('list_scrolled', true);
    // 在地圖上滑不會捲動頁面或列表
    const before = (await page.evaluate(inPage.list)).scrollTop;
    await swipe(w / 2, c0['#mapstage'][1] + c0['#mapstage'][3] - 30, c0['#mapstage'][1] + 30);
    const Lc = await page.evaluate(inPage.list);
    ok(T + '固定: 手指在地圖上滑只移動地圖內容，頁面與列表都不捲', Lc.pageY === 0 && Lc.scrollTop === before && sameChrome(c0, await chrome()).length === 0, {listScrollTop: Lc.scrollTop});
    await page.tap('#zfit'); await page.evaluate(() => document.getElementById('list').scrollTop = 0);

    // ---------- 5. 點分類不跑版 ----------
    await page.evaluate(() => document.getElementById('list').scrollTop = 400);
    await page.tap('#catEntry'); await wait(120);
    ok(T + '分類面板: 打開、11 個分類 chip', await page.$eval('#catSheet', e => !e.classList.contains('hidden')) && await page.$$eval('#catGrid .chip', a => a.length) === 11);
    const sheetRects = () => page.$$eval('#catGrid .chip,#catDone', a => a.map(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(v => Math.round(v * 100) / 100); }));
    const s0 = await sheetRects(); await scene('cat_sheet', false);
    const catN = jp => DATA.filter(r => r['官網分類（日文）'].split('、').includes(jp)).length;
    await page.tap('#catGrid .chip[data-c="グルメ＆フード"]'); await wait(80);
    const food = await count(), cF = await chrome(), sF = await sheetRects();
    ok(T + '分類: 美食&食品 → ' + catN('グルメ＆フード') + ' 家', food === catN('グルメ＆フード') && food === 18, food);
    ok(T + '分類: 選 1 個後，面板裡 11 個 chip 與「完成」位置大小完全沒變（選取不換字重、不換行）', JSON.stringify(s0) === JSON.stringify(sF), {chips: s0.length});
    ok(T + '分類: 選 1 個後，標題／地圖／圖例／篩選列每個元素位置大小完全沒變', sameChrome(c0, cF).length === 0, {moved: sameChrome(c0, cF)});
    const three = ['レディス', 'スポーツ＆アウトドア', 'シューズ＆バッグ'];
    await page.tap('#catGrid .chip[data-c="グルメ＆フード"]'); for (const c of three) await page.tap(`#catGrid .chip[data-c="${c}"]`); await wait(80);
    const s3 = await sheetRects(); await scene('cat_sheet_selected', true);
    await page.tap('#catDone'); await wait(150);
    const c3 = await chrome(), n3 = await count(), exp3 = DATA.filter(r => r['官網分類（日文）'].split('、').some(c => three.includes(c))).length, L3 = await page.evaluate(inPage.list);
    const ce = await page.$eval('#catEntry', e => ({text: e.textContent, has: e.classList.contains('has'), sw: e.scrollWidth, cw: e.clientWidth}));
    ok(T + '分類: 選 3 個（女裝、運動用品、鞋子&包包）→ ' + exp3 + ' 家，入口顯示「分類 3」且文字沒被裁', n3 === exp3 && ce.text === '分類 3' && ce.has && ce.sw <= ce.cw, {count: n3, entry: ce});
    ok(T + '分類: 選 3 個後面板 chip 位置大小沒變；關面板後固定區塊每個元素位置大小完全沒變（版面跳動 0 個元素）', JSON.stringify(s0) === JSON.stringify(s3) && sameChrome(c0, c3).length === 0, {moved: sameChrome(c0, c3), elements: Object.keys(c0).length});
    ok(T + '分類: 篩選後列表回到最上面（不會停在舊的捲動位置）、頁面沒被捲動', L3.scrollTop === 0 && L3.pageY === 0, {scrollTop: L3.scrollTop});
    await scene('cat_selected', true);
    // 11 個全選（最長的入口文字）
    await page.tap('#catEntry'); await wait(80); await page.$$eval('#catGrid .chip:not(.on)', a => a.forEach(b => b.click())); await page.tap('#catDone'); await wait(100);
    const c11 = await chrome(), ce11 = await page.$eval('#catEntry', e => ({text: e.textContent, sw: e.scrollWidth, cw: e.clientWidth}));
    ok(T + '分類: 11 個全選 → 入口「分類 11」沒被裁、固定區塊沒變、回到 111 家', ce11.text === '分類 11' && ce11.sw <= ce11.cw && sameChrome(c0, c11).length === 0 && await count() === 111, ce11);
    await scene('cat_all', false);
    await page.tap('#reset'); await wait(80);
    ok(T + '清除: 回到 111、入口回到「分類」', await count() === 111 && await page.$eval('#catEntry', e => e.textContent === '分類' && !e.classList.contains('has')));

    // ---------- 6. 其他篩選：家數正確、版面不跳 ----------
    const total = k => DATA.filter(r => r[k] === '是').length, jumps = [];
    for (const g of ['男裝', '女裝', '童裝']) { await page.tap(`#filterRow .chip[data-g="${g}"]`); await wait(60); const n = await count(), mv = sameChrome(c0, await chrome()); if (n !== total(g) || mv.length) jumps.push([g, n, mv]); if (g === '女裝') await scene('filter_women', false); await page.tap(`#filterRow .chip[data-g="${g}"]`); }
    ok(T + `對象: 男裝 ${total('男裝')}／女裝 ${total('女裝')}／童裝 ${total('童裝')} 家數正確（女裝 47），點選前後固定區塊沒變`, jumps.length === 0 && total('女裝') === 47, jumps);
    await page.tap('#floorSeg button[data-f="2F"]'); await wait(80);
    const f2 = await count(), cFl = await chrome();
    ok(T + '樓層: 2F 只剩 2F 店、平面圖切到 2F、固定區塊沒變', f2 === DATA.filter(r => r['樓層'] === '2F').length && await page.$$eval('#cards .card .tag.fl', a => a.every(e => e.textContent === '2F')) && await page.$eval('#mapFloorSeg button.on', e => e.dataset.f) === '2F' && sameChrome(c0, cFl).filter(k => k !== '#mapinfo' && k !== '#legend3d').length === 0, {f2, moved: sameChrome(c0, cFl)});
    await page.tap('#floorSeg button[data-f=""]'); await page.tap('#mapFloorSeg button[data-f="1F"]');
    const pj = [], pexp = {valid: 31, own: 14, cond: 17, unk: 11};
    for (const f of ['valid', 'own', 'cond', 'unk']) { await page.tap('#promoEntry'); await wait(60); await page.tap(`#promoRow [data-p="${f}"]`); if (f === 'own' && w === 390) await scene('promo_sheet', false); await page.tap('#promoSheet [data-close]'); await wait(60);
      const n = await count(), mv = sameChrome(c0, await chrome()), pe = await page.$eval('#promoEntry', e => ({t: e.textContent, sw: e.scrollWidth, cw: e.clientWidth}));
      if (n !== pexp[f] || mv.length || pe.sw > pe.cw) pj.push([f, n, mv, pe]); if (f === 'own') await scene('filter_promo_own', w === 390);
      await page.tap('#promoEntry'); await page.tap(`#promoRow [data-p="${f}"]`); await page.tap('#promoSheet [data-close]'); }
    ok(T + '促銷篩選: 12/15 有促銷 31／店家促銷 14／只有條件式 17／期間不明 11，按鈕文字沒被裁、固定區塊沒變', pj.length === 0, pj);
    await page.fill('#q', 'coach'); await wait(80);
    ok(T + '搜尋: coach → 2，固定區塊沒變', await count() === 2 && sameChrome(c0, await chrome()).length === 0, await count());
    await scene('search', false);
    await page.fill('#q', 'TWINS DAY'); await wait(80);
    ok(T + '搜尋: 用促銷內容「TWINS DAY」可找到 ZWILLING', await page.$$eval('#cards .card .jp', a => a.length === 1 && a[0].textContent.includes('ZWILLING')));
    await page.fill('#q', 'zzzz'); await wait(80);
    ok(T + '搜尋: 沒有結果時顯示「沒有符合的店家」、固定區塊沒變', await count() === 0 && await page.$eval('#empty', e => !e.classList.contains('hidden')) && sameChrome(c0, await chrome()).length === 0);
    await scene('empty', false);
    await page.tap('#reset'); ok(T + '清除: 回到 111、搜尋框清空', await count() === 111 && await page.$eval('#q', e => e.value) === '');
    await page.selectOption('#sort', 'name'); const n1 = await page.$eval('#cards .card .jp', e => e.textContent); await page.selectOption('#sort', 'unit'); const n2 = await page.$eval('#cards .card .jp', e => e.textContent);
    ok(T + '排序: 切換後第一張卡不同', n1 !== n2, [n1, n2]);
    await page.tap('#infoBtn'); await wait(100);
    ok(T + 'ⓘ: 說明面板打開，有圖例、操作說明、促銷資料來源（2026-12-15 與四份檔名）', await page.$eval('#infoSheet', e => !e.classList.contains('hidden') && e.querySelectorAll('#legend span').length === 13 && e.textContent.includes('雙指縮放') && e.textContent.includes('2026-12-15') && ['promotions_report_1215.md', 'promotions_status_by_shop_1215.csv', 'promotions_detail_1215.csv', 'facility_campaigns_1215.csv'].every(n => e.textContent.includes(n))));
    await scene('info_sheet', w === 390); await page.tap('#infoSheet [data-close]');

    // ---------- 7. 平面圖：標記、點店家、定位、雙指縮放 ----------
    const map = await page.evaluate(() => ({markers: document.querySelectorAll('#markers .mk').length, info: document.getElementById('mapinfo').textContent}));
    ok(T + '平面圖: 1F 標記 52 個，計數「1F 符合 53/53」', map.markers === 52 && map.info === '1F 符合 53/53', map);
    await page.tap('#mapFloorSeg button[data-f="2F"]'); await wait(100);
    ok(T + '平面圖: 2F 標記 58 個（1F＋2F＝110）', await page.$$eval('#markers .mk', a => a.length) === 58);
    await page.tap('#mapFloorSeg button[data-f="1F"]'); await wait(100);
    // 挑一個中心點沒被隔壁標記蓋住的標記來點（小畫面上相鄰標記會互相疊到）
    const [mkId, mkPt] = await page.evaluate(() => { for (const e of document.querySelectorAll('#markers .mk')) { const r = e.getBoundingClientRect(), p = [r.left + r.width / 2, r.top + r.height / 2]; if (+e.dataset.id >= 30 && document.elementFromPoint(p[0], p[1]) === e) return [+e.dataset.id, p]; } });
    await page.touchscreen.tap(mkPt[0], mkPt[1]); await wait(200);
    const sc = await page.evaluate(id => { const c = document.getElementById('card-' + id), r = c.getBoundingClientRect(), l = document.getElementById('list').getBoundingClientRect(), d = DATA.find(x => x.id === id);
      return {sel: c.classList.contains('sel'), top: r.top - l.top, inView: r.top >= l.top - 1 && r.top < l.bottom - 60, name: c.querySelector('h3').textContent === d['中文店名'], desc: c.querySelector('.desc').textContent === d['中文簡介'], mk: document.querySelectorAll('.mk.sel').length, lbl: !!document.querySelector('.mk.sel .lbl')}; }, mkId);
    ok(T + '點店家（平面圖）: 點標記 → 列表捲到那家店的卡片（店名、簡介與資料相同、黃框），標記變選取並出現店名標籤', sc.sel && sc.inView && sc.name && sc.desc && sc.mk === 1 && sc.lbl && sameChrome(c0, await chrome()).length === 0, rnd(sc));
    await scene('map_2d_marker', true);
    // 選取的店被篩選排除時，放在列表最上面
    await page.tap('#filterRow .chip[data-g="童裝"]'); await wait(100);
    const pin = await page.evaluate(id => { const p = document.getElementById('selpin'); return {shown: !p.classList.contains('hidden'), id: p.querySelector('.card') && +p.querySelector('.card').dataset.id, inCards: !!document.querySelector('#cards #card-' + id), text: p.querySelector('.pinhead span') && p.querySelector('.pinhead span').textContent}; }, mkId);
    ok(T + '點店家: 選取的店不符合篩選時，列表最上面另外顯示那張卡並註明', pin.shown && pin.id === mkId && !pin.inCards && pin.text.includes('不符合目前篩選'), pin);
    await scene('selected_filtered_out', false);
    await page.tap('#selClose'); ok(T + '點店家: ✕ 取消選取', await page.evaluate(() => document.getElementById('selpin').classList.contains('hidden') && !document.querySelector('.mk.sel')));
    await page.tap('#reset');
    // 定位
    await page.fill('#q', 'PUMA'); await wait(80); await page.tap('#cards [data-loc]'); await wait(250);
    const lc = await page.evaluate(() => { const R = e => e.getBoundingClientRect(), mk = R(document.querySelector('#markers .mk.sel')), v = R(document.getElementById('vp')); const id = +document.querySelector('#markers .mk.sel').dataset.id;
      return {floor: document.querySelector('#mapFloorSeg button.on').dataset.f, name: DATA.find(r => r.id === id)['日文店名'], mkIn: mk.left >= v.left && mk.right <= v.right && mk.top >= v.top && mk.bottom <= v.bottom, cardSel: document.querySelector('#cards .card').classList.contains('sel')}; });
    ok(T + '定位: 卡片「在地圖定位」→ 平面圖切到 2F、PUMA 的選取標記在地圖可視區內、卡片有促銷標示', lc.floor === '2F' && lc.name === 'PUMA OUTLET' && lc.mkIn && lc.cardSel && await page.$eval('#cards .card .promo', e => e.dataset.ps === 'own'), lc);
    await scene('locate', true);
    await page.tap('#reset'); await page.tap('#mapFloorSeg button[data-f="1F"]'); await wait(100);
    const st2 = () => page.evaluate(() => ({scale, tx, ty, vv: visualViewport.scale, sel}));
    const z0 = await st2(), vpC = [w / 2 - 30, c0['#mapstage'][1] + c0['#mapstage'][3] / 2];
    await pinch(vpC[0], vpC[1], 60, 180); const z1 = await st2();
    ok(T + '平面圖: 雙指張開 60→180px → 地圖放大約 3 倍，頁面本身沒有被放大、沒有誤選店家', Math.abs(z1.scale / z0.scale - 3) < 0.1 && z1.vv === 1 && z1.sel === null, {scale: [r1(z0.scale * 100) / 100, r1(z1.scale * 100) / 100]});
    await pinch(vpC[0], vpC[1], 180, 90); const z2 = await st2();
    ok(T + '平面圖: 雙指併攏 180→90px → 縮小一半；＋／－／全圖按鈕仍可用', Math.abs(z2.scale / z1.scale - 0.5) < 0.02 && await (async () => { await page.tap('#zin'); const a = await st2(); await page.tap('#zout'); const b = await st2(); await page.tap('#zfit'); const c = await st2(); return Math.abs(a.scale / z2.scale - 1.4) < 0.01 && Math.abs(b.scale / z2.scale - 1) < 0.01 && Math.abs(c.scale - z0.scale) < 1e-6; })(), {scale: r1(z2.scale * 100) / 100});

    // ---------- 8. 立體視圖 ----------
    await page.tap('#viewSeg button[data-v="3d"]'); await wait(500);
    const d = await page.evaluate(inPage.d3, true); m.d3 = rnd(d);
    const cfg = await page.evaluate(() => ({rz: +document.getElementById('rz').value, rx: +document.getElementById('rx').value, gap: +document.getElementById('gap').value, floorSegHidden: document.getElementById('mapFloorSeg').classList.contains('hidden'), info: document.getElementById('mapinfo').textContent,
      three: window.THREE && THREE.REVISION, src: [...document.scripts].map(s => s.getAttribute('src')).filter(Boolean), legend: [...document.querySelectorAll('#legend3d span')].map(s => [s.textContent, getComputedStyle(s.querySelector('.dot')).backgroundColor]),
      legendRect: (r => [r.left, r.top, r.right, r.bottom])(document.getElementById('legendbar').getBoundingClientRect()), ctlHidden: document.getElementById('ctl3d').classList.contains('hidden')}));
    const c3d = await chrome();
    ok(T + '立體: 切到立體視圖後固定區塊位置大小不變（只有計數文字與圖例內容換成立體用的）', sameChrome(c0, c3d).filter(k => !/^(#mapinfo|#legend3d|ctl)/.test(k)).length === 0 && c3d['#mapstage'].join() === c0['#mapstage'].join(), {moved: sameChrome(c0, c3d)});
    ok(T + '立體: 預設 rx 50／rz −18／gap 140', cfg.rx === 50 && cfg.rz === -18 && cfg.gap === 140, {rx: cfg.rx, rz: cfg.rz, gap: cfg.gap});
    ok(T + '立體: 1F/2F 切換隱藏、計數「符合 1F a、2F b」、滑桿預設收起', cfg.floorSegHidden && cfg.info === '符合 1F 53、2F 58' && cfg.ctlHidden, cfg.info);
    ok(T + '立體: Three.js r159 由 vendor/three.min.js 載入，頁面沒有對外連線', cfg.three === '159' && cfg.src.join() === 'vendor/three.min.js' && ext.length === 0, {revision: cfg.three, externalRequests: ext});
    ok(T + '立體: 畫布有畫出內容（WebGL）', d.drawn.pixels > 20000, {canvas: d.canvas, drawnPixels: d.drawn.pixels});
    ok(T + '立體: 兩層樓板（含建築高度）＋兩個 .fltag 聯集四周 ≥12', Math.min(...Object.values(d.union)) >= 12, {stage: d.stage.map(r1), union: rnd(d.union)});
    ok(T + '立體: 畫布上實際畫出的像素範圍四周 ≥12', Math.min(d.drawn.left, d.drawn.top, d.drawn.right, d.drawn.bottom) >= 12, rnd(d.drawn));
    ok(T + '立體: 兩個 .fltag 各自四邊 ≥12', d.tagMin >= 12, rnd(d.tags));
    ok(T + '立體: 已放到最大（聯集寬或高用滿舞台 −25＝兩邊各留 12.5，誤差 ≤1）', Math.min(d.union.left + d.union.right, d.union.top + d.union.bottom) <= 26, rnd(d.union));
    const catZh = CATS.filter(c => c.n > 0), rgb = hex => 'rgb(' + [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ') + ')';
    ok(T + '圖例: 11 個分類、顏色＝CATS[].color，另有「不符合篩選」「選取的店」', cfg.legend.length === 13 && catZh.every((c, i) => cfg.legend[i][0] === c.zh && cfg.legend[i][1] === rgb(c.color)) && cfg.legend[11][0].includes('不符合篩選') && cfg.legend[12][0].includes('選取的店'), cfg.legend.map(l => l[0]));
    ok(T + '圖例: 在地圖正下方、篩選列上方、左右不超出畫面；可以左右滑到最後一項', Math.abs(cfg.legendRect[1] - d.stage[3]) <= 1.5 && cfg.legendRect[3] <= c0['#listbar'][1] + 0.5 && cfg.legendRect[0] >= 0 && cfg.legendRect[2] <= w && await page.evaluate(() => { const l = document.getElementById('legend3d'); l.scrollLeft = 1e5; const last = l.lastElementChild.getBoundingClientRect(), r = l.getBoundingClientRect(); const okk = last.right <= r.right + 0.5 && last.left >= r.left; l.scrollLeft = 0; return okk; }), {legend: cfg.legendRect.map(r1)});
    const info = await page.evaluate(() => window.__3d.info());
    const located = DATA.filter(r => r.located), byId = Object.fromEntries(DATA.map(r => [r.id, r])), color = Object.fromEntries(CATS.map(c => [c.jp, c.color]));
    ok(T + '立體: 建築 110 個＝有座標的 110 家（id 一一對應、不重複），1F 52／2F 58', info.buildings.length === 110 && same(info.buildings.map(b => b.id), located.map(r => r.id)) && info.buildings.filter(b => b.floor === '1F').length === 52, {buildings: info.buildings.length});
    ok(T + '立體: 每個建築的位置＝該店 DATA 座標（x,y 誤差 ≤0.01）、樓層相同', info.buildings.every(b => Math.abs(b.img[0] - byId[b.id].x) <= 0.01 && Math.abs(b.img[1] - byId[b.id].y) <= 0.01 && b.floor === byId[b.id]['樓層']));
    ok(T + '立體: 未篩選時每個建築的頂面顏色＝該店主分類色（CATS[].color）', info.buildings.every(b => b.top === color[byId[b.id]['官網分類（日文）'].split('、')[0]].toLowerCase() && !b.dim));
    const covered = await page.evaluate(() => { const boxes = [...document.querySelectorAll('#v3d .fltag,#v3d .zoomctl button')].map(e => e.getBoundingClientRect()); return window.__3d.info().buildings.filter(b => { const p = window.__3d.screen(b.id); return boxes.some(r => p[0] >= r.left && p[0] <= r.right && p[1] >= r.top && p[1] <= r.bottom); }).map(b => b.id); });
    ok(T + '立體: 預設角度下沒有建築（頂面中心）被樓層標籤或右上按鈕蓋住', covered.length === 0, covered);
    await scene('map_3d', true);

    // 雙指縮放
    // 兩指中點對準某一家店的建築頂面：縮放時那家店應該留在兩指中點底下
    const S = d.stage, mid0 = [(S[0] + S[2]) / 2 - 30, (S[1] + S[3]) / 2];
    const anchorId = await page.evaluate(([x, y]) => { let best = null, bd = 1e9; window.__3d.info().buildings.forEach(b => { const p = window.__3d.screen(b.id), dd = Math.hypot(p[0] - x, p[1] - y); if (dd < bd) { bd = dd; best = b.id; } }); return best; }, mid0);
    const scr = id => page.evaluate(i => window.__3d.screen(i), id), a0 = await scr(anchorId), cx = a0[0], cy = a0[1];
    const two = (i, j) => page.evaluate(([i, j]) => { const a = window.__3d.screen(i), b = window.__3d.screen(j); return Math.hypot(a[0] - b[0], a[1] - b[1]); }, [i, j]);
    const far = info.buildings.filter(b => b.floor === byId[anchorId]['樓層']).sort((p, q) => Math.hypot(q.img[0] - byId[anchorId].x, q.img[1] - byId[anchorId].y) - Math.hypot(p.img[0] - byId[anchorId].x, p.img[1] - byId[anchorId].y))[0].id;
    const sep0 = await two(anchorId, far);
    await pinch(cx, cy, 70, 175); const p1 = await page.evaluate(inPage.d3, true), a1 = await scr(anchorId), sep1 = await two(anchorId, far);
    ok(T + '雙指縮放: 兩指張開 70→175px（2.5 倍）→ 立體視圖 zoom 1→2.5、相機距離變 1/2.5', Math.abs(p1.zoom - 2.5) < 0.02 && Math.abs(p1.camDist / d.camDist - 1 / 2.5) < 0.01, {zoom: [d.zoom, r1(p1.zoom * 100) / 100], camDist: [r1(d.camDist), r1(p1.camDist)]});
    ok(T + '雙指縮放: 畫面真的變大（同層兩家店在畫面上的距離變成 >2 倍、畫出的像素變多）', sep1 / sep0 > 2 && p1.drawn.pixels > d.drawn.pixels * 1.5, {sepPx: [r1(sep0), r1(sep1)], pixels: [d.drawn.pixels, p1.drawn.pixels]});
    ok(T + '雙指縮放: 兩指中點底下的那家店留在原地（位移 ≤4px）、角度沒變、沒有誤選店家、頁面本身沒被放大', Math.hypot(a1[0] - a0[0], a1[1] - a0[1]) <= 4 && p1.rx === 50 && p1.rz === -18 && p1.sel.length === 0 && await page.evaluate(() => visualViewport.scale === 1 && scrollY === 0), {anchorMoved: r1(Math.hypot(a1[0] - a0[0], a1[1] - a0[1]))});
    await shot('map_3d_pinch_zoomed');
    await scene('map_3d_pinch_zoomed', false);
    await pinch(a1[0], a1[1], 120, 120, [40, 25]); const a2 = await scr(anchorId), p2 = await page.evaluate(inPage.d3);
    ok(T + '雙指平移: 放大後兩指一起移動 (40,25)px → 手指底下的店跟著移動（誤差 ≤4px）、倍率不變', Math.abs(a2[0] - a1[0] - 40) <= 4 && Math.abs(a2[1] - a1[1] - 25) <= 4 && Math.abs(p2.zoom - p1.zoom) < 0.01, {moved: [r1(a2[0] - a1[0]), r1(a2[1] - a1[1])]});
    await pinch(cx, cy, 200, 100); const p3 = await page.evaluate(inPage.d3);
    ok(T + '雙指縮放: 兩指併攏 200→100px → zoom 2.5→1.25', Math.abs(p3.zoom - 1.25) < 0.02, r1(p3.zoom * 100) / 100);
    await pinch(cx, cy, 200, 40); const p4 = await page.evaluate(inPage.d3);
    ok(T + '雙指縮放: 繼續併攏不會小於 1 倍，回到 1 倍時自動置中放到最大（邊距 ≥12、相機距離回到初始 ±0.5%）', p4.zoom === 1 && p4.min >= 12 && Math.abs(p4.camDist / d.camDist - 1) < 0.005 && p4.pan.every(v => v === 0), {zoom: p4.zoom, min: r1(p4.min)});
    await pinch(cx, cy, 30, 300); const p5 = await page.evaluate(inPage.d3);
    ok(T + '雙指縮放: 上限 6 倍', p5.zoom === 6, p5.zoom);
    await page.tap('#r3reset'); await wait(150);
    await page.tap('#z3in'); const zi = await page.evaluate(() => window.__3d.info().zoom); await page.tap('#z3in'); const zi2 = await page.evaluate(() => window.__3d.info().zoom);
    await page.tap('#z3out'); await page.tap('#z3out'); await wait(150); const zo = await page.evaluate(inPage.d3);
    ok(T + '＋／－: ＋ 放大 1.5 倍、再按 2.25 倍，－ 兩次回到 1 倍後邊距仍 ≥12', zi === 1.5 && zi2 === 2.25 && Math.abs(zo.zoom - 1) < 1e-9 && zo.min >= 12, {zoomIn: [zi, zi2], zoomOut: zo.zoom, min: r1(zo.min)});
    await pinch(cx, cy, 70, 140); await page.tap('#z3in'); const mix = await page.evaluate(() => window.__3d.info().zoom); await page.tap('#r3reset'); await wait(150); const rs = await page.evaluate(inPage.d3);
    ok(T + '＋／－: 雙指放大 2 倍後按 ＋ → 3 倍；「重設」回到 1 倍、預設角度、放到最大', Math.abs(mix - 3) < 0.03 && rs.zoom === 1 && rs.rx === 50 && rs.rz === -18 && Math.abs(rs.camDist / d.camDist - 1) < 0.005 && rs.min >= 12, {mix: r1(mix * 100) / 100, zoom: rs.zoom});
    // 單指拖曳＝旋轉
    const dx0 = Math.round(cx), dy0 = Math.round(cy); await touch('touchStart', [[dx0, dy0]]); let minDuring = 1e9;
    for (let i = 1; i <= 10; i++) { await touch('touchMove', [[dx0 + 10 * i, dy0 - 6 * i]]); minDuring = Math.min(minDuring, (await page.evaluate(inPage.d3)).min); }
    await touch('touchEnd', []); await wait(100); const dr = await page.evaluate(inPage.d3);
    ok(T + '立體: 單指拖曳旋轉（rx 50→68、rz −18→22），拖曳中與放開後邊距 ≥12，不會誤選店家', dr.rx === 68 && dr.rz === 22 && minDuring >= 12 && dr.min >= 12 && dr.sel.length === 0, {rx: dr.rx, rz: dr.rz, minDuring: r1(minDuring), minAfter: r1(dr.min)});
    await page.tap('#r3reset'); await wait(150);
    // 調整面板（滑桿）
    await page.tap('#ctlBtn'); await wait(100);
    const ctl = await page.evaluate(() => { const c = document.getElementById('ctl3d').getBoundingClientRect(), s = document.getElementById('v3d').getBoundingClientRect(); return {open: !document.getElementById('ctl3d').classList.contains('hidden'), inside: c.bottom <= s.bottom + 0.5 && c.top >= s.top && c.left >= 0 && c.right <= innerWidth}; });
    ok(T + '調整: 按「調整」打開滑桿，疊在立體視圖底部，固定區塊位置大小不變', ctl.open && ctl.inside && sameChrome(c3d, await chrome()).length === 0, ctl);
    await scene('map_3d_adjust', w === 390);
    const sweep = await page.evaluate(() => { let n = 0, bad = 0, min = 1e9; const S = document.getElementById('v3d').getBoundingClientRect(); const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); };
      for (let rz = -180; rz <= 180; rz += 30) for (let rx = 0; rx <= 80; rx += 16) for (const gap of [40, 140, 240, 320]) { set('rz', rz); set('rx', rx); set('gap', gap); n++;
        const i = window.__3d.info(), tags = [...document.querySelectorAll('#v3d .fltag')].flatMap(t => { const r = t.getBoundingClientRect(); return [r.left - S.left, r.top - S.top, S.right - r.right, S.bottom - r.bottom]; }), mm = Math.min(...Object.values(i.pad), ...tags); min = Math.min(min, mm); if (mm < 12) bad++; }
      return {n, bad, min}; });
    ok(T + '調整: 滑桿 312 組（樓板含建築＋.fltag）最小邊距 ≥12', sweep.n === 312 && sweep.bad === 0, sweep);
    await page.tap('#r3reset'); await page.tap('#ctlBtn'); await wait(150);
    // 點建築
    const tapIds = [1, 30, 60, 75, 90, 110].filter(id => byId[id] && byId[id].located); let okTap = 0; const miss = [];
    for (const id of tapIds) { const p = await scr(id); await page.touchscreen.tap(p[0], p[1]); await wait(200);
      const r = await page.evaluate(id => { const i = window.__3d.info(), c = document.getElementById('card-' + id), cr = c.getBoundingClientRect(), l = document.getElementById('list').getBoundingClientRect(), dd = DATA.find(x => x.id === id), lb = document.getElementById('lbl3d');
        return {sel: i.buildings.filter(b => b.sel).map(b => b.id), pad: i.padVisible, card: c.classList.contains('sel') && cr.top >= l.top - 1 && cr.top < l.bottom - 60 && c.querySelector('h3').textContent === dd['中文店名'] && c.querySelector('.desc').textContent === dd['中文簡介'], lbl: !lb.classList.contains('hidden') && lb.textContent.includes(dd['中文店名'])}; }, id);
      if (r.sel.length === 1 && r.sel[0] === id && r.pad && r.card && r.lbl) okTap++; else miss.push([id, r]); }
    ok(T + '點店家（立體）: 觸控點建築 → 列表捲到那家店的卡片（店名、簡介、黃框）、該建築加黃色底座與店名標籤（試 ' + tapIds.length + ' 家，至少 90% 點得到）', okTap >= tapIds.length * 0.9, {tried: tapIds.length, ok: okTap, miss});
    await scene('map_3d_building', true);
    // 從列表點卡片 → 立體視圖標出那家店；再點一次取消
    await page.evaluate(() => { const L = document.getElementById('list'); L.scrollTop = 0; }); await wait(80);
    const before3 = await page.evaluate(() => document.getElementById('list').scrollTop);
    await page.tap('#cards .card h3'); await wait(200);
    const cs = await page.evaluate(() => { const i = window.__3d.info(), id = +document.querySelector('#cards .card').dataset.id; return {id, sel: i.buildings.filter(b => b.sel).map(b => b.id), scrollTop: document.getElementById('list').scrollTop}; });
    ok(T + '點卡片: 列表的卡片點一下 → 立體視圖標出那家店，列表不會自己捲走', cs.sel.join() === String(cs.id) && cs.scrollTop === before3, cs);
    await page.tap('#cards .card h3'); await wait(150);
    ok(T + '點卡片: 再點一次取消選取，黃色底座消失', await page.evaluate(() => { const i = window.__3d.info(); return !i.padVisible && !i.buildings.some(b => b.sel) && !document.querySelector('.card.sel'); }));
    // 詳細
    await page.tap('#cards .card [data-more]'); await wait(80);
    ok(T + '卡片: 「詳細」展開判定依據／官方原文／電話／位置依據', await page.$eval('#cards .card .morebox', e => !e.classList.contains('hidden') && e.children.length === 5 && e.textContent.includes('官方介紹：') && e.textContent.includes('位置依據：')));
    await scene('card_more', false); await page.tap('#cards .card [data-more]');
    // 立體＋分類篩選
    await page.tap('#catEntry'); await wait(80); for (const c of three) await page.tap(`#catGrid .chip[data-c="${c}"]`); await page.tap('#catDone'); await wait(250);
    const f3 = await page.evaluate(() => { const i = window.__3d.info(); return {lit: i.buildings.filter(b => !b.dim).map(b => b.id), info: document.getElementById('mapinfo').textContent}; });
    const expLit = located.filter(r => r['官網分類（日文）'].split('、').some(c => three.includes(c))).map(r => r.id), cc = await chrome();
    ok(T + '立體＋分類: 選 3 個分類後，亮著的建築＝符合且有座標的 ' + expLit.length + ' 家，其餘變灰色矮塊；固定區塊位置大小和篩選前相同', same(f3.lit, expLit) && sameChrome(c3d, cc).length === 0, {lit: f3.lit.length, info: f3.info, moved: sameChrome(c3d, cc)});
    await scene('map_3d_cat_selected', true);
    await page.tap('#promoEntry'); await page.tap('#promoRow [data-p="valid"]'); await page.tap('#promoSheet [data-close]'); await page.tap('#catEntry'); for (const c of three) await page.tap(`#catGrid .chip[data-c="${c}"]`); await page.tap('#catDone'); await wait(200);
    const validLit = DATA.filter(r => r.located && ['own', 'cond'].includes((PROMO.shops[r['編號']] || {}).s)).map(r => r.id);
    ok(T + '立體＋促銷: 「12/15 有促銷」亮著的是有座標的當天有效 30 家', same(await page.evaluate(() => window.__3d.info().buildings.filter(b => !b.dim).map(b => b.id)), validLit) && validLit.length === 30, validLit.length);
    await page.tap('#reset'); await wait(100);
    ok(T + '沒有對外連線（除 file:）、JS 錯誤 0', ext.length === 0 && errs.length === 0, {ext, errs});
    await ctx.close();
  }

  // ---------- 9. 退路：Three.js 載不到 ----------
  {
    const ctx = await browser.newContext({viewport: {width: 390, height: 844}, isMobile: true, hasTouch: true}); const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.route('**/vendor/three.min.js', r => r.abort()); await page.goto('file://' + path.join(ROOT, 'index.html')); await page.waitForTimeout(300);
    const list = await page.$$eval('#cards .card', a => a.length), mk = await page.$$eval('#markers .mk', a => a.length);
    await page.tap('#viewSeg button[data-v="3d"]'); await page.waitForTimeout(200);
    ok('退路: 擋掉 vendor/three.min.js 時列表 111 家、平面圖標記照常、立體視圖顯示說明文字、JS 錯誤 0', list === 111 && mk === 52 && await page.$eval('#no3d', e => !e.classList.contains('hidden')) && errs.length === 0, {list, markers2d: mk, errs});
    await ctx.close();
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'measure.json'), JSON.stringify(M, null, 1));
  const pass = results.filter(r => r.pass).length, fail = results.length - pass;
  console.log(`\n結果：${pass} 通過／${fail} 失敗（共 ${results.length} 項）`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
