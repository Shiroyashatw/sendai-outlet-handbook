// 手機直向版＋Three.js 立體視圖檢查：node evidence/sendai-mobile-3d/check.js
// 用 headless Chromium 打開分支上的 index.html，截圖、量測、比對資料。失敗時 exit 1。
const {chromium} = require('playwright');
const {execSync} = require('child_process');
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '../..'), OUT = __dirname, BASE = '0e25724b5fabd8ce8da06d08b68280a2bc6a6aca';
const SIZES = [[390, 844], [360, 640], [430, 932]];
const results = [], M = {};
let DATA0, CATS0;
// npm registry 的 three@0.159.0 build/three.min.js
const THREE_SHA = '7b1c5d75b28d9de15042e2b374f83566d8c7146697af8fdeb4558b0fb528a585';
const ok = (name, pass, detail) => { results.push({name, pass: !!pass, detail}); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); };
const r1 = x => Math.round(x * 10) / 10;

// ---------- 資料比對（對 main 0e25724） ----------
function dataCheck() {
  const sha = b => crypto.createHash('sha256').update(b).digest('hex');
  const git = f => execSync(`git show ${BASE}:${f}`, {cwd: ROOT, maxBuffer: 1 << 28});
  const cur = fs.readFileSync(path.join(ROOT, 'index.html')), old = git('index.html');
  const dataLines = b => b.toString('utf8').split('\n').filter(l => /^const (PLAN|DATA)=/.test(l));
  const a = dataLines(cur), b = dataLines(old);
  ok('data: PLAN／DATA／CATS／MAPS／IMG 原始碼兩行與 main 逐位元組相同', a.length === 2 && b.length === 2 && a[0] === b[0] && a[1] === b[1],
    {lines: a.length, bytes: Buffer.byteLength(a.join('\n')), sha256: sha(a.join('\n')).slice(0, 16), mainSha256: sha(b.join('\n')).slice(0, 16)});
  const load = ls => vm.runInNewContext(ls.join('\n') + ';({PLAN,DATA,CATS,MAPS,IMG})');
  const A = load(a), B = load(b);
  ok('data: 解析後 PLAN/DATA/CATS/MAPS/IMG 深度相等', JSON.stringify(A) === JSON.stringify(B), {shops: A.DATA.length});
  ok('data: DATA 共 111 家', A.DATA.length === 111, A.DATA.length);
  const csvCur = fs.readFileSync(path.join(ROOT, 'shop_locations_v2.csv')), csvOld = git('shop_locations_v2.csv');
  ok('data: shop_locations_v2.csv sha256 與 main 相同', sha(csvCur) === sha(csvOld), sha(csvCur));
  // CSV ↔ DATA 座標
  const rows = []; let f = [], cell = '', q = false;
  for (const ch of csvCur.toString('utf8').replace(/^﻿/, '')) {
    if (q) { if (ch === '"') q = false; else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { f.push(cell); cell = ''; }
    else if (ch === '\n') { f.push(cell.replace(/\r$/, '')); rows.push(f); f = []; cell = ''; }
    else cell += ch;
  }
  if (cell || f.length) { f.push(cell); rows.push(f); }
  const body = rows.slice(1).filter(r => r.length > 1);
  let nameBad = 0, xyBad = 0, located = 0;
  body.forEach((r, i) => { const d = A.DATA[i]; if (!d || d['日文店名'] !== r[1]) { nameBad++; return; }
    if (d.located) { located++; if (Math.abs(d.x - +r[6]) >= 0.05 || Math.abs(d.y - +r[7]) >= 0.05) xyBad++; } });
  ok('data: CSV 111 列，店名不符 0、座標不符 0（對到 110 家）', body.length === 111 && nameBad === 0 && xyBad === 0 && located === 110, {csvRows: body.length, nameBad, xyBad, located});
  const nol = A.DATA.filter(d => !d.located).map(d => d['日文店名']);
  ok('data: 位置對不到只有 観覧車・アミューズメントパーク', nol.length === 1 && nol[0] === '観覧車・アミューズメントパーク', nol);
  const src = cur.toString('utf8');
  ok('src: 拖曳旋轉使用 d.rx（無 d.ry）', /d\.rx-\(e\.clientY-d\.y\)/.test(src) && !/d\.ry/.test(src));
  ok('src: .mobilebar padding 含 env(safe-area-inset-bottom)', /\.mobilebar\{[^}]*padding:6px 10px calc\(6px \+ env\(safe-area-inset-bottom\)\)/.test(src));
ok('src: Three.js 用相對路徑 vendor/three.min.js 載入，頁面沒有 http(s) 的 script／stylesheet', /<script src="vendor\/three\.min\.js"><\/script>/.test(src) && !/<script[^>]+src=["']?(https?:)?\/\//.test(src) && !/<link[^>]+href=["']?(https?:)?\/\//.test(src));
  const three = fs.readFileSync(path.join(ROOT, 'vendor/three.min.js'));
  ok('src: vendor/three.min.js 是 three@0.159.0 的 build/three.min.js（sha256 相符）、附 MIT 授權檔', sha(three) === THREE_SHA && /="159"/.test(three.toString('utf8').slice(0, 4000)) && fs.existsSync(path.join(ROOT, 'vendor/three.LICENSE')), {bytes: three.length, sha256: sha(three)});
  ok('src: 沒有金鑰樣式字串（api key／token／secret）', !/(api[_-]?key|secret|access[_-]?token|bearer )\s*[:=]/i.test(src.replace(/^const DATA=.*$/m, '')));
  DATA0 = A.DATA; CATS0 = A.CATS;
}

// ---------- 頁面內量測 ----------
const inPage = {
  // 主要觸控：所有看得到、點得到的 button（地圖標記除外）、select、input、卡片連結、summary
  touch: () => {
    // 橫捲容器裡的控制項只算容器內看得到的部分
    const vis = e => { const r = e.getBoundingClientRect(), s = e.closest('#filterRow,#activeCats'), c = s ? s.getBoundingClientRect() : r; const left = Math.max(r.left, c.left), right = Math.min(r.right, c.right);
      return {left, right, top: r.top, bottom: r.bottom, width: r.width && right - left, height: r.height, full: r}; };
    const els = [...document.querySelectorAll('button:not(.mk),select,input,.foot a,summary')].map(e => ({e, r: vis(e)}))
      .filter(({e, r}) => { if (!r.width) return false; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && (e === t || e.contains(t)); });
    const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className ? '.' + e.className : '')) + ':' + (e.textContent || '').trim().slice(0, 8);
    const small = els.filter(({r}) => r.full.width < 43.99 || r.full.height < 43.99).map(({e, r}) => name(e) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
    const close = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) {
      const a = els[i], b = els[j]; if (a.e.parentNode === b.e.parentNode && a.e.parentNode.classList.contains('seg')) continue;
      // 捲動中的卡片從固定底欄後面經過，不是版面上的相鄰
      if (!!a.e.closest('.mobilebar') !== !!b.e.closest('.mobilebar') && (a.e.closest('#cards') || b.e.closest('#cards'))) continue;
      const dx = Math.max(a.r.left - b.r.right, b.r.left - a.r.right), dy = Math.max(a.r.top - b.r.bottom, b.r.top - a.r.bottom), g = Math.max(dx, dy);
      if (g < 7.99) close.push(name(a.e) + ' ↔ ' + name(b.e) + ' ' + Math.round(g * 10) / 10);
    }
    return {n: els.length, small, close};
  },
  // 文字裁切／溢出：頁面不可橫向溢出；按鈕、標題、計數文字不可被自身裁掉；不在橫捲容器裡的不可超出畫面
  clip: () => {
    const bad = []; const W = innerWidth;
    if (document.documentElement.scrollWidth > W) bad.push('page scrollWidth ' + document.documentElement.scrollWidth);
    document.querySelectorAll('h1,h2,h3,h4,#count,#mapinfo,button:not(.mk),select,.tag,.jp,.desc,#ctl3d label').forEach(e => {
      const r = e.getBoundingClientRect(); if (!r.width) return;
      if (e.scrollWidth > e.clientWidth + 1 || e.scrollHeight > e.clientHeight + 1) bad.push('clip ' + (e.id || e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 8));
      if (!e.closest('#filterRow,#activeCats,.scroll') && (r.left < -0.5 || r.right > W + 0.5)) bad.push('off ' + (e.id || e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 8));
    });
    return bad;
  },
  list: () => {
    const R = s => document.querySelector(s).getBoundingClientRect();
    const top = R('#listSticky').bottom, bottom = R('.mobilebar').top;
    const cards = [...document.querySelectorAll('.card')].map(c => c.getBoundingClientRect());
    return {header: R('header.top').height, sticky: R('#listSticky').height, bar: R('.mobilebar').height, visibleTop: top, visibleBottom: bottom,
      full: cards.filter(r => r.top >= top && r.bottom <= bottom).length, cardH: cards.slice(0, 3).map(r => Math.round(r.height))};
  },
// 立體視圖量測：算出來的聯集（兩層樓板含建築高度＋兩個 .fltag）、兩個 .fltag 的 DOM rect、以及畫布上實際畫出來的像素範圍
  d3: (withPixels) => {
    const S = document.getElementById('v3d').getBoundingClientRect(), i = window.__3d.info();
    const pad = r => ({left: r.left - S.left, top: r.top - S.top, right: S.right - r.right, bottom: S.bottom - r.bottom});
    const tags = {}; document.querySelectorAll('#v3d .fltag').forEach(t => { const r = t.getBoundingClientRect(); tags[t.textContent] = {rect: [r.left, r.top, r.right, r.bottom], pad: pad(r)}; });
    const tagMin = Math.min(...Object.values(tags).flatMap(t => Object.values(t.pad)));
    const out = {stage: [S.left, S.top, S.right, S.bottom], dist: i.dist, zoom: i.zoom, rx: i.rx, rz: i.rz, gap: i.gap, union: i.pad, tags, tagMin, min: Math.min(tagMin, ...Object.values(i.pad))};
    if (withPixels) { const c = document.getElementById('scene'); window.__3d.pixel(S.left + 1, S.top + 1); // 重畫一次，同一個 task 內把 WebGL 畫面抄到 2D canvas
      const k = c.width / S.width, t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const g = t.getContext('2d'); g.drawImage(c, 0, 0);
      const d = g.getImageData(0, 0, t.width, t.height).data; let l = 1e9, tt = 1e9, r = -1, b = -1, n = 0;
      for (let y = 0; y < t.height; y++) for (let x = 0; x < t.width; x++) if (d[(y * t.width + x) * 4 + 3] > 8) { n++; if (x < l) l = x; if (x > r) r = x; if (y < tt) tt = y; if (y > b) b = y; }
      out.drawn = {pixels: n, left: l / k, top: tt / k, right: S.width - (r + 1) / k, bottom: S.height - (b + 1) / k}; out.canvas = [c.width, c.height]; }
    return out;
  },
};
const rnd = o => JSON.parse(JSON.stringify(o, (k, v) => typeof v === 'number' ? r1(v) : v));

(async () => {
  dataCheck();
  const browser = await chromium.launch();
  for (const [w, h] of SIZES) {
    const ctx = await browser.newContext({viewport: {width: w, height: h}, deviceScaleFactor: 2, isMobile: true, hasTouch: true});
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    const ext = []; page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) ext.push(r.url()); });
    await page.goto('file://' + path.join(ROOT, 'index.html')); await page.waitForTimeout(300);
    const shot = n => page.screenshot({path: path.join(OUT, `${n}_${w}.png`)});
    const T = `${w}×${h} `, m = M[w] = {};
    const scene = async (name, doShot) => {
      const t = await page.evaluate(inPage.touch), c = await page.evaluate(inPage.clip);
      m[name] = {touchN: t.n, small: t.small, close: t.close, clip: c};
      ok(T + name + ': 主要觸控全部 ≥44×44', t.small.length === 0, {controls: t.n, under44: t.small});
      ok(T + name + ': 相鄰觸控間距 ≥8', t.close.length === 0, {under8: t.close});
      ok(T + name + ': 文字裁切／溢出 0', c.length === 0, c);
      if (doShot) await shot(name);
    };
    const count = () => page.$eval('#count b', e => +e.textContent);

    // 列表
    const L = await page.evaluate(inPage.list); m.list = L;
    ok(T + '列表: header 高 48', L.header === 48, L.header);
    ok(T + '列表: sticky 高 ≈174（±6）', Math.abs(L.sticky - 174) <= 6, L.sticky);
    ok(T + `列表: 預設第一屏完整卡 ≥${w === 360 ? 1 : 2}`, L.full >= (w === 360 ? 1 : 2), {full: L.full, cardH: L.cardH, area: [L.visibleTop, L.visibleBottom]});
    ok(T + '列表: 預設 111 家', await count() === 111);
    await scene('list_default', true);
    if (w === 390) {
      await page.tap('#filterRow .chip[data-g="女裝"]'); const women = await count();
      ok(T + '對象: 女裝 → 47', women === 47, women); await scene('list_women', true);
      await page.tap('#filterRow .chip[data-g="女裝"]');
      await page.tap('#floorSeg button[data-f="2F"]'); const f2 = await count();
      ok(T + '樓層: 2F 只剩 2F 店', f2 > 0 && f2 < 111 && await page.$$eval('.card .tag.fl', a => a.every(e => e.textContent === '2F')), f2);
      await page.tap('#floorSeg button[data-f=""]');
      await page.fill('#q', 'coach'); const coach = await count();
      ok(T + '搜尋: coach → 2', coach === 2, coach); await scene('list_search', true);
      ok(T + '搜尋: #q 與 #q2 同步', await page.$eval('#q2', e => e.value) === 'coach');
      await page.tap('#reset'); ok(T + '清除: 回到 111', await count() === 111 && await page.$eval('#q', e => e.value) === '');
      await page.tap('#catEntry'); await page.waitForTimeout(100);
      ok(T + '分類面板: 打開、11 個分類 chip', await page.$eval('#catSheet', e => !e.classList.contains('hidden')) && await page.$$eval('#catGrid .chip', a => a.length) === 11);
      await scene('list_cat_sheet', true);
      await page.tap('#catGrid .chip[data-c="グルメ＆フード"]'); const food = await count();
      await page.tap('#catDone');
      ok(T + '分類: 美食&食品 → 18；入口顯示「分類 1」並有 .has；已選 chip 1 個', food === 18 && await page.$eval('#catEntry', e => e.textContent === '分類 1' && e.classList.contains('has')) && await page.$$eval('#activeCats .chip', a => a.length) === 1, food);
      await scene('list_cat_selected', true);
      await page.tap('#activeCats .chip'); ok(T + '分類: 點已選 chip 取消', await count() === 111);
      await page.selectOption('#sort', 'name'); const n1 = await page.$eval('.card .jp', e => e.textContent);
      await page.selectOption('#sort', 'unit'); const n2 = await page.$eval('.card .jp', e => e.textContent);
      ok(T + '排序: 切換後第一張卡不同', n1 !== n2, [n1, n2]);
      await page.tap('#infoBtn'); await page.waitForTimeout(100);
      ok(T + 'ⓘ: info sheet 打開', await page.$eval('#infoSheet', e => !e.classList.contains('hidden')));
      await scene('info_sheet', true); await page.tap('#infoSheet [data-close]');
    }

    // 平面圖
    await page.tap('#mbMap'); await page.waitForTimeout(200);
    if (w === 390) { ok(T + '樓層篩選 2F 會把地圖切到 2F（同 v2）', await page.$eval('#mapFloorSeg button.on', e => e.dataset.f) === '2F'); await page.tap('#mapFloorSeg button[data-f="1F"]'); await page.waitForTimeout(100); }
    const map = await page.evaluate(() => { const R = s => document.querySelector(s).getBoundingClientRect(); const v = R('#vp'), b = R('.mobilebar'), mk = document.querySelectorAll('#markers .mk').length;
      return {vpTop: v.top, vpH: v.height, vpBottom: v.bottom, barTop: b.top, markers: mk, bodyClass: document.body.className, info: document.getElementById('mapinfo').textContent, scrollH: document.documentElement.scrollHeight, innerH: innerHeight}; });
    m.map2d = map;
    ok(T + '平面圖: body.m-map、頁面不捲動、vp 在底欄上方', map.bodyClass === 'm-map' && map.scrollH <= map.innerH && map.vpBottom <= map.barTop + 0.5, map);
    ok(T + '平面圖: 1F 標記數 > 0，mapinfo「1F 符合 n/N」', map.markers > 0 && /^1F 符合 \d+\/\d+$/.test(map.info), {markers: map.markers, info: map.info});
    await scene('map_2d_1f', w === 390);
    if (w === 390) {
      await page.tap('#mapFloorSeg button[data-f="2F"]'); await page.waitForTimeout(100);
      const mk2 = await page.$$eval('#markers .mk', a => a.length);
      ok(T + '地圖樓層: 2F 標記數 1F+2F=110', map.markers + mk2 === 110, {f1: map.markers, f2: mk2}); await scene('map_2d_2f', true);
      await page.tap('#mapFloorSeg button[data-f="1F"]');
      // 點標記
      await page.evaluate(() => document.querySelector('#markers .mk[data-id="1"]').click()); await page.waitForTimeout(100);
      const sc = await page.evaluate(() => { const R = s => document.querySelector(s).getBoundingClientRect(); const c = R('#selcard'), h = R('.maphead'), b = R('.mobilebar'), mk = R('#markers .mk.sel'), v = R('#vp');
        return {title: document.querySelector('#selcard h4').textContent, cardTop: c.top, cardBottom: c.bottom, headBottom: h.bottom, barTop: b.top, mkIn: mk.left >= v.left && mk.right <= v.right && mk.top >= v.top && mk.bottom <= v.bottom}; });
      ok(T + '點標記: selcard 顯示、在 maphead 下、不蓋底欄、選取標記在 vp 內', sc.title.includes('Samsonite') && sc.cardTop >= sc.headBottom - 0.5 && sc.cardBottom <= sc.barTop && sc.mkIn, sc);
      await scene('map_marker', true);
      await page.tap('#selClose'); ok(T + 'selClose: selcard 關閉', await page.$eval('#selcard', e => e.classList.contains('hidden')));
      // 地圖篩選
      await page.tap('#mapFilterBtn'); await page.waitForTimeout(100);
      await page.tap('#filterSheet .chip[data-g="童裝"]');
      await scene('map_filter_sheet', true);
      const kids = await count(); await page.tap('#filterSheet [data-close]');
      const hits = await page.$$eval('#markers .mk.hit', a => a.length), info = await page.$eval('#mapinfo', e => e.textContent);
      ok(T + '地圖篩選: 童裝與列表共用 st、標記出現紅圈', kids > 0 && kids < 111 && hits > 0 && await page.$eval('#filterRow .chip[data-g="童裝"]', e => e.classList.contains('on')), {kids, hits1F: hits, info});
      await shot('map_filtered');
      await page.tap('#mapFilterBtn'); await page.tap('#reset2'); await page.tap('#filterSheet [data-close]');
      ok(T + '地圖篩選: 清除回到 111', await count() === 111);
      // 定位
      await page.tap('#mbList'); await page.waitForTimeout(100);
      await page.evaluate(() => document.querySelector('[data-loc="1"]').click()); await page.waitForTimeout(200);
      const lc = await page.evaluate(() => { const R = s => document.querySelector(s).getBoundingClientRect(); const c = R('#selcard'), b = R('.mobilebar'), mk = R('#markers .mk.sel'), v = R('#vp');
        return {body: document.body.className, title: document.querySelector('#selcard h4').textContent, mk: [mk.left, mk.top, mk.right, mk.bottom], vp: [v.left, v.top, v.right, v.bottom], cardBottom: c.bottom, barTop: b.top,
          mkIn: mk.left >= v.left && mk.right <= v.right && mk.top >= v.top && mk.bottom <= v.bottom}; });
      ok(T + '定位: 切到地圖、選取標記在 vp 可視區、selcard 不蓋底欄', lc.body === 'm-map' && lc.mkIn && lc.cardBottom <= lc.barTop && lc.title.includes('Samsonite'), rnd(lc));
      await scene('map_locate', true);
      await page.tap('#selClose');
    }

    // ---------- 立體視圖（Three.js：樓層＋店家建築方塊） ----------
    await page.tap('#viewSeg button[data-v="3d"]'); await page.waitForTimeout(400);
    const d = await page.evaluate(inPage.d3, true); m.d3 = rnd(d);
    const cfg = await page.evaluate(() => ({rz: +document.getElementById('rz').value, rx: +document.getElementById('rx').value, gap: +document.getElementById('gap').value, floorSegHidden: document.getElementById('mapFloorSeg').classList.contains('hidden'), info: document.getElementById('mapinfo').textContent,
      three: window.THREE && THREE.REVISION, src: [...document.scripts].map(s => s.getAttribute('src')).filter(Boolean), no3d: document.getElementById('no3d').classList.contains('hidden'), legend: [...document.querySelectorAll('#legend3d span')].map(s => [s.textContent, getComputedStyle(s.querySelector('.dot')).backgroundColor]),
      legendRect: (r => [r.left, r.top, r.right, r.bottom])(document.getElementById('legend3d').getBoundingClientRect()), barTop: document.querySelector('.mobilebar').getBoundingClientRect().top}));
    ok(T + '立體: 預設 rx 50／rz −18／gap 140', cfg.rx === 50 && cfg.rz === -18 && cfg.gap === 140, {rx: cfg.rx, rz: cfg.rz, gap: cfg.gap});
    ok(T + '立體: 1F/2F 切換隱藏、mapinfo「符合 1F a、2F b」', cfg.floorSegHidden && /^符合 1F \d+、2F \d+$/.test(cfg.info), cfg.info);
    ok(T + '立體: Three.js r159 由 vendor/three.min.js 載入，頁面沒有對外連線', cfg.three === '159' && cfg.src.length === 1 && cfg.src[0] === 'vendor/three.min.js' && cfg.no3d && ext.length === 0, {revision: cfg.three, scripts: cfg.src, externalRequests: ext});
    ok(T + '立體: 畫布有畫出內容（WebGL）', d.drawn.pixels > 5000, {canvas: d.canvas, drawnPixels: d.drawn.pixels});
    ok(T + '立體: 兩層樓板（含建築高度）＋兩個 .fltag 聯集四周 ≥12', d.min >= 12, rnd({stage: d.stage, union: d.union}));
    ok(T + '立體: 畫布上實際畫出的像素範圍四周 ≥12', Math.min(d.drawn.left, d.drawn.top, d.drawn.right, d.drawn.bottom) >= 12, rnd(d.drawn));
    ok(T + '立體: 兩個 .fltag 各自四邊 ≥12', d.tagMin >= 12 && Object.keys(d.tags).length === 2, rnd(d.tags));
    ok(T + '立體: 已放到最大（聯集寬或高用滿舞台 −24，誤差 ≤1）', Math.min(d.union.left + d.union.right, d.union.top + d.union.bottom) <= 25, rnd(d.union));
    // 圖例：11 個有店的分類，顏色＝CATS[].color，另加「不符合篩選」「選取」兩項；在舞台下方、底欄上方、不超出畫面
    const hex2rgb = h => 'rgb(' + [1, 3, 5].map(i => parseInt(h.substr(i, 2), 16)).join(', ') + ')';
    const wantLegend = CATS0.filter(c => c.n > 0).map(c => [c.zh, hex2rgb(c.color)]);
    ok(T + '立體: 圖例 11 個分類、顏色＝CATS[].color，另有「不符合篩選」「選取的店」', JSON.stringify(cfg.legend.slice(0, 11)) === JSON.stringify(wantLegend) && cfg.legend.length === 13 && /不符合篩選/.test(cfg.legend[11][0]) && /選取/.test(cfg.legend[12][0]), cfg.legend.map(l => l[0]));
    ok(T + '立體: 圖例在舞台下方、底欄上方、左右不超出畫面', cfg.legendRect[1] >= d.stage[3] - 0.5 && cfg.legendRect[3] <= cfg.barTop && cfg.legendRect[0] >= 0 && cfg.legendRect[2] <= w && await page.evaluate(() => { const L = document.getElementById('legend3d').getBoundingClientRect(); return [...document.querySelectorAll('#legend3d span')].every(s => { const r = s.getBoundingClientRect(); return r.left >= L.left && r.right <= L.right + 0.5 && r.top >= L.top && r.bottom <= L.bottom + 0.5; }); }), rnd({legend: cfg.legendRect, stageBottom: d.stage[3], barTop: cfg.barTop}));

    // 建築：有座標的 110 家各一個，位置＝DATA 的 x,y，観覧車沒有建築
    const located = DATA0.filter(r => r.located), byId = Object.fromEntries(DATA0.map(r => [r.id, r]));
    const color = r => CATS0.find(c => c.jp === r['官網分類（日文）'].split('、')[0]).color;
    const info = await page.evaluate(() => window.__3d.info()); const B = info.buildings;
    const ids = B.map(b => b.id).sort((a, b) => a - b), want = located.map(r => r.id).sort((a, b) => a - b);
    const ferris = DATA0.find(r => r['日文店名'] === '観覧車・アミューズメントパーク');
    ok(T + '立體: 建築 110 個＝有座標的 110 家（id 一一對應、不重複），1F 52／2F 58', B.length === 110 && JSON.stringify(ids) === JSON.stringify(want) && B.filter(b => b.floor === '1F').length === 52 && B.filter(b => b.floor === '2F').length === 58, {buildings: B.length, f1: B.filter(b => b.floor === '1F').length, f2: B.filter(b => b.floor === '2F').length});
    ok(T + '立體: 観覧車・アミューズメントパーク 沒有建築（沒有被編位置）', ferris && !ferris.located && ferris.x === undefined && ferris.y === undefined && !B.some(b => b.id === ferris.id), {id: ferris.id, located: ferris.located, x: ferris.x, y: ferris.y});
    const posBad = B.filter(b => { const r = byId[b.id]; return Math.abs(b.img[0] - r.x) > 0.01 || Math.abs(b.img[1] - r.y) > 0.01 || b.floor !== r['樓層']; });
    ok(T + '立體: 每個建築的位置＝該店 DATA 座標（x,y 誤差 ≤0.01）、樓層相同', posBad.length === 0, {bad: posBad.map(b => b.id)});
    const colBad = B.filter(b => b.top !== color(byId[b.id]) || b.dim || b.h !== 30);
    ok(T + '立體: 未篩選時每個建築的頂面顏色＝該店主分類色（CATS[].color）', colBad.length === 0, {bad: colBad.map(b => [b.id, b.top, color(byId[b.id])]), colors: [...new Set(B.map(b => b.top))].length});
    // 預設角度下，建築頂面中心有沒有被疊在畫布上的樓層標籤或右上按鈕蓋住
    const covered = () => page.evaluate(() => { const rs = [...document.querySelectorAll('#v3d .fltag,#v3d .zoomctl button')].map(e => [e.id || e.textContent, e.getBoundingClientRect()]);
      return window.__3d.info().buildings.map(b => { const p = window.__3d.screen(b.id), h = rs.find(([n, r]) => p[0] >= r.left && p[0] <= r.right && p[1] >= r.top && p[1] <= r.bottom); return h && [b.id, h[0]]; }).filter(Boolean); });
    const cov = await covered(); m.covered = cov;
    ok(T + '立體: 預設角度下沒有建築（頂面中心）被樓層標籤或右上按鈕蓋住', cov.length === 0, cov);
    await scene('map_3d', true);
    await page.screenshot({path: path.join(OUT, `map_3d_${w}_stage2x.png`), clip: {x: 0, y: d.stage[1], width: w, height: d.stage[3] - d.stage[1]}, scale: 'device'});

    // 實際像素：把樓層間距拉到 320（兩層在畫面上不重疊），讀每個建築頂面中心的像素，跟分類色比
    const setS = (id, v) => page.evaluate(([id, v]) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); }, [id, v]);
    const pixels = () => page.evaluate(() => window.__3d.info().buildings.map(b => { const p = window.__3d.screen(b.id); return {id: b.id, p, front: window.__3d.pick(p[0], p[1]) === b.id, px: window.__3d.pixel(p[0], p[1])}; }));
    const near = (px, hex) => [1, 3, 5].every((i, k) => Math.abs(px[k] - parseInt(hex.substr(i, 2), 16)) <= 3);
    await setS('gap', 320); await page.waitForTimeout(150);
    const P = await pixels(), front = P.filter(p => p.front), pxBad = front.filter(p => !near(p.px, color(byId[p.id])));
    m.pixel = {front: front.length, bad: pxBad.length};
    ok(T + '立體: 畫面像素＝分類色（樓層間距 320；頂面中心沒被前面建築擋住的每一家，RGB 各差 ≤3）', front.length >= 100 && pxBad.length === 0, {checked: front.length, occluded: P.filter(p => !p.front).map(p => p.id), bad: pxBad.map(p => [p.id, p.px, color(byId[p.id])])});
    await page.tap('#r3reset'); await page.waitForTimeout(100);

    // 滑桿 312 組：只縮不放，任何一組都不可小於 12
    const sweep = await page.evaluate((d3src) => { const d3 = eval('(' + d3src + ')'); let min = 1e9, n = 0, bad = 0; const worst = []; const set = (id, v) => { const e = document.getElementById(id); e.value = v; e.dispatchEvent(new Event('input')); };
      for (let z = -180; z <= 180; z += 30) for (const x of [0, 20, 40, 50, 65, 80]) for (const g of [40, 140, 230, 320]) { set('rz', z); set('rx', x); set('gap', g); const v = d3().min; n++; if (v < 12) { bad++; worst.push([z, x, g, v]); } min = Math.min(min, v); }
      return {n, bad, min, worst}; }, inPage.d3.toString());
    m.sweep = sweep;
    ok(T + '立體: 滑桿 312 組（樓板含建築＋.fltag）最小邊距 ≥12', sweep.n === 312 && sweep.bad === 0, sweep);
    const dp = await page.evaluate(inPage.d3, true);
    ok(T + '立體: 滑桿最後一組（rz 180／rx 80／gap 320）實際像素範圍四周 ≥12', Math.min(dp.drawn.left, dp.drawn.top, dp.drawn.right, dp.drawn.bottom) >= 12, rnd(dp.drawn));
    await page.tap('#r3reset'); await page.waitForTimeout(100);
    const d2 = await page.evaluate(inPage.d3);
    ok(T + '立體: 重設回預設角度並放回最大（相機距離與初始相同 ±0.5%）', Math.abs(d2.dist / d.dist - 1) <= 0.005 && d2.min >= 12 && d2.rx === 50 && d2.rz === -18 && d2.gap === 140, rnd({dist0: d.dist, dist: d2.dist, min: d2.min}));
    // 拖曳旋轉：往右 100px、往上 60px → rz +40、rx +18（d.ry bug 會讓 rx 變 NaN）
    const S = d.stage, cx = (S[0] + S[2]) / 2, cy = (S[1] + S[3]) / 2;
    const drag = async (dx, dy) => { const o = {bubbles: true, pointerId: 1, isPrimary: true};
      return page.evaluate(([cx, cy, dx, dy, o, d3src]) => { const d3 = eval('(' + d3src + ')'), v = document.getElementById('v3d'); v.setPointerCapture = () => {};
        v.dispatchEvent(new PointerEvent('pointerdown', {...o, clientX: cx, clientY: cy})); let min = 1e9;
        for (let i = 1; i <= 10; i++) { v.dispatchEvent(new PointerEvent('pointermove', {...o, clientX: cx + dx * i / 10, clientY: cy + dy * i / 10})); min = Math.min(min, d3().min); }
        v.dispatchEvent(new PointerEvent('pointerup', {...o, clientX: cx + dx, clientY: cy + dy}));
        const a = d3(); return {rx: +document.getElementById('rx').value, rz: +document.getElementById('rz').value, camRx: a.rx, camRz: a.rz, minDuring: min, minAfter: a.min, sel: document.getElementById('selcard').classList.contains('hidden')}; }, [cx, cy, dx, dy, o, inPage.d3.toString()]); };
    const g = await drag(100, -60); m.drag = rnd(g);
    ok(T + '立體: 拖曳旋轉用 d.rx（rx 50→68、rz −18→22），拖曳不會誤選店家', g.rx === 68 && g.rz === 22 && g.camRx === 68 && g.camRz === 22 && g.sel, g);
    let dmin = Math.min(g.minDuring, g.minAfter), dn = 1;
    for (const [dx, dy] of [[450, 100], [-900, 0], [300, -267], [600, 267], [-450, -133], [225, 133]]) { const q = await drag(dx, dy); dmin = Math.min(dmin, q.minDuring, q.minAfter); dn++; }
    m.dragMin = r1(dmin);
    ok(T + `立體: ${dn} 次拖曳（每次 10 步）拖曳中與放開後最小邊距 ≥12`, dmin >= 12, r1(dmin));
    await page.tap('#r3reset'); await page.waitForTimeout(100);
    // 放大／縮小
    await page.tap('#z3in'); const z1 = await page.evaluate(() => window.__3d.info().zoom); await page.tap('#z3out'); await page.waitForTimeout(50);
    const z0 = await page.evaluate(inPage.d3);
    ok(T + '立體: ＋ 放大 1.5 倍、－ 回到 1 倍後邊距仍 ≥12', z1 === 1.5 && z0.zoom === 1 && z0.min >= 12, {zoomIn: z1, zoomOut: z0.zoom, min: r1(z0.min)});

    // 點建築看資料：實際用觸控點每一家建築頂面中心，看 selcard 是不是那家店
    const tapShop = async id => { const p = await page.evaluate(id => window.__3d.screen(id), id); await page.touchscreen.tap(p[0], p[1]); await page.waitForTimeout(30);
      const r = await page.evaluate(() => { const i = window.__3d.info(), s = i.buildings.filter(b => b.sel), h = document.querySelector('#selcard h4'), l = document.getElementById('lbl3d'), c = document.getElementById('selcard');
        return {sel: s.map(b => b.id), padVisible: i.padVisible, title: c.classList.contains('hidden') || !h ? null : h.textContent, text: c.textContent, label: l.classList.contains('hidden') ? null : l.textContent, min: Math.min(...Object.values(i.pad)), zoom: i.zoom}; });
      if (r.title) await page.tap('#selClose'); return r; };
    const tapIds = w === 390 ? want : [1, 6, 30, 60, 90, 110].filter(i => byId[i] && byId[i].located);
    const tapOk = [], tapMiss = [];
    for (const id of tapIds) { const r = await tapShop(id), s = byId[id];
      (r.sel.length === 1 && r.sel[0] === id && r.title === s['中文店名'] && r.text.includes(s['中文簡介']) && r.padVisible && r.label === s.unit + ' ' + s['中文店名'] && r.min >= 12 ? tapOk : tapMiss).push(id); }
    m.tap = {tried: tapIds.length, ok: tapOk.length, miss: tapMiss};
    ok(T + `立體: 觸控點建築 → selcard 顯示該店中文店名與簡介、該建築加黃色底座與店名標籤（預設角度，試 ${tapIds.length} 家，至少 90% 點得到；點不到的是被前面建築擋住）`, tapOk.length >= tapIds.length * 0.9, {tried: tapIds.length, ok: tapOk.length, miss: tapMiss});
    ok(T + '立體: 關閉 selcard 後沒有選取的建築、黃色底座消失', await page.evaluate(() => { const i = window.__3d.info(); return !i.padVisible && !i.buildings.some(b => b.sel) && document.getElementById('lbl3d').classList.contains('hidden'); }));

    if (w === 390) {
      // 選取狀態截圖
      const p1 = await page.evaluate(() => window.__3d.screen(60)); await page.touchscreen.tap(p1[0], p1[1]); await page.waitForTimeout(100);
      const ds = await page.evaluate(inPage.d3, true);
      ok(T + '立體: 點建築後 selcard 出現，重新適配後聯集與實際像素四周仍 ≥12', await page.$eval('#selcard', e => !e.classList.contains('hidden')) && ds.min >= 12 && Math.min(ds.drawn.left, ds.drawn.top, ds.drawn.right, ds.drawn.bottom) >= 12, rnd({min: ds.min, drawn: ds.drawn, stage: ds.stage}));
      const cov2 = await covered(); m.coveredWithSelcard = cov2;
      ok(T + '立體: 有 selcard（舞台變矮）時也沒有建築被樓層標籤或右上按鈕蓋住', cov2.length === 0, cov2);
      await scene('map_3d_building', true); await page.tap('#selClose');

      // 篩選反映在建築上
      const expect = async (label, pred, shotName) => { await page.waitForTimeout(80);
        const I = await page.evaluate(() => window.__3d.info()), bad = [];
        I.buildings.forEach(b => { const r = byId[b.id], hit = pred(r);
          if (b.hit !== hit || b.dim !== !hit || (hit ? (b.top !== color(r) || b.h !== 30) : (b.top !== '#c5ccd3' || b.h !== 5))) bad.push([b.id, b.top, b.h, hit]); });
        const hits = I.buildings.filter(b => b.hit), n1 = hits.filter(b => b.floor === '1F').length, n2 = hits.length - n1;
        const txt = await page.$eval('#mapinfo', e => e.textContent), all = f => DATA0.filter(r => r['樓層'] === f && pred(r)).length;
        // 像素：一個符合的（分類色）、一個不符合的（灰）
        await setS('gap', 320); await page.waitForTimeout(100);
        const PP = (await pixels()).filter(p => p.front), I2 = Object.fromEntries(I.buildings.map(b => [b.id, b]));
        const pb = PP.filter(p => !near(p.px, I2[p.id].hit ? color(byId[p.id]) : '#c5ccd3'));
        await setS('gap', 140); await page.waitForTimeout(100);
        ok(T + `立體篩選（${label}）: 符合 ${hits.length} 家保持分類色與原高、其餘 ${110 - hits.length} 家變灰色矮塊；mapinfo 與列表一致；像素相符`, bad.length === 0 && hits.length > 0 && hits.length < 110 && txt === `符合 1F ${all('1F')}、2F ${all('2F')}` && pb.length === 0 && PP.length >= 100,
          {hit: hits.length, hit1F: n1, hit2F: n2, dim: 110 - hits.length, mapinfo: txt, listCount: await count(), stateBad: bad, pixelChecked: PP.length, pixelBad: pb.map(p => [p.id, p.px])});
        if (shotName) await shot(shotName); };
      const pickFilter = async sel => { await page.tap('#mapFilterBtn'); await page.waitForTimeout(80); await page.tap(sel); await page.tap('#filterSheet [data-close]'); };
      await pickFilter('#filterSheet .chip[data-g="女裝"]');
      await expect('女裝', r => r['女裝'] === '是', 'map_3d_filter_women');
      await pickFilter('#filterSheet .chip[data-g="女裝"]');
      await pickFilter('#filterCatGrid .chip[data-c="グルメ＆フード"]');
      await expect('分類 美食&食品', r => r['官網分類（日文）'].split('、').includes('グルメ＆フード'), 'map_3d_filter_food');
      await pickFilter('#filterCatGrid .chip[data-c="グルメ＆フード"]');
      await pickFilter('#floorSeg2 button[data-f="2F"]');
      await expect('樓層 2F', r => r['樓層'] === '2F', 'map_3d_filter_2f');
      await pickFilter('#floorSeg2 button[data-f=""]');
      await page.tap('#mapFilterBtn'); await page.fill('#q2', 'coach'); await page.tap('#filterSheet [data-close]');
      await expect('搜尋 coach', r => /coach/i.test([r['日文店名'], r['中文店名'], r['中文簡介'], r['經銷品牌（官方原文）'], r['官網分類（日文）'], r['官網分類（中文，官方繁中頁）'], r.unit, r['店名讀音（官方カナ）'], r['官方介紹原文']].join(' ')), 'map_3d_filter_search');
      // 篩選中點一個不符合的店：仍是灰色矮塊（不假裝符合），但看得到資料
      const dimId = (await page.evaluate(() => window.__3d.info().buildings.filter(b => b.dim && b.floor === '2F').map(b => b.id)))[5];
      const pd = await page.evaluate(id => window.__3d.screen(id), dimId); await page.touchscreen.tap(pd[0], pd[1]); await page.waitForTimeout(80);
      const dimSel = await page.evaluate(id => { const b = window.__3d.info().buildings.find(b => b.id === id), h = document.querySelector('#selcard h4'); return {sel: b.sel, dim: b.dim, top: b.top, title: h && h.textContent}; }, dimId);
      ok(T + '立體篩選: 點不符合的建築看得到資料，建築仍是灰色（不假裝符合）', dimSel.sel && dimSel.dim && dimSel.top === '#c5ccd3' && dimSel.title === byId[dimId]['中文店名'], dimSel);
      await page.tap('#selClose');
      await page.tap('#mapFilterBtn'); await page.tap('#reset2'); await page.tap('#filterSheet [data-close]'); await page.waitForTimeout(80);
      const cleared = await page.evaluate(() => window.__3d.info().buildings.filter(b => b.dim || b.h !== 30).length);
      ok(T + '立體篩選: 清除後 110 個建築全部回到分類色', cleared === 0 && await count() === 111, {notRestored: cleared});

      // 在立體視圖狀態下從列表「在地圖定位」
      await page.tap('#mbList'); await page.waitForTimeout(100);
      await page.evaluate(() => document.querySelector('[data-loc="60"]').click()); await page.waitForTimeout(200);
      const l3 = await page.evaluate(d3src => { const d3 = eval('(' + d3src + ')'), a = d3(), i = window.__3d.info(), s = i.buildings.filter(b => b.sel), p = window.__3d.screen(60), l = document.getElementById('lbl3d').getBoundingClientRect(), c = document.getElementById('selcard').getBoundingClientRect();
        return {body: document.body.className, view3d: !document.getElementById('v3d').classList.contains('hidden'), sel: s.map(b => b.id), padVisible: i.padVisible, title: document.querySelector('#selcard h4').textContent, at: p, stage: a.stage, label: [l.left, l.top, l.right, l.bottom], min: a.min, cardBottom: c.bottom, barTop: document.querySelector('.mobilebar').getBoundingClientRect().top}; }, inPage.d3.toString());
      ok(T + '立體定位: 列表「在地圖定位」→ 留在立體視圖、該店建築被選取（黃色底座＋標籤）且在舞台內、selcard 顯示該店', l3.body === 'm-map' && l3.view3d && l3.sel.length === 1 && l3.sel[0] === 60 && l3.padVisible && l3.title === byId[60]['中文店名'] && l3.at[0] >= l3.stage[0] + 12 && l3.at[0] <= l3.stage[2] - 12 && l3.at[1] >= l3.stage[1] + 12 && l3.at[1] <= l3.stage[3] - 12 && l3.label[0] >= l3.stage[0] && l3.label[2] <= l3.stage[2] && l3.label[1] >= l3.stage[1] && l3.min >= 12 && l3.cardBottom <= l3.barTop, rnd(l3));
      await scene('map_3d_locate', true);
      // 放大後畫面中心對準選取的店
      await page.tap('#z3in'); await page.tap('#z3in'); await page.waitForTimeout(100);
      const zc = await page.evaluate(() => { const S = document.getElementById('v3d').getBoundingClientRect(), p = window.__3d.screen(60); return {zoom: window.__3d.info().zoom, dx: p[0] - (S.left + S.right) / 2, dy: p[1] - (S.top + S.bottom) / 2, h: S.height}; });
      ok(T + '立體: 放大 2.25 倍時選取的店在舞台中央附近', zc.zoom === 2.25 && Math.abs(zc.dx) <= 5 && Math.abs(zc.dy) <= zc.h * 0.2, rnd(zc));
      await shot('map_3d_zoom'); await page.tap('#r3reset'); await page.tap('#selClose');

      // 観覧車：列表顯示「位置對不到」、沒有定位鈕；選它時立體視圖不會多出建築
      await page.tap('#mbList'); await page.fill('#q', '観覧車'); await page.waitForTimeout(80);
      const fc = await page.evaluate(() => { const c = document.querySelectorAll('.card'); return {cards: c.length, noloc: !!c[0].querySelector('.tag.noloc'), locBtn: !!c[0].querySelector('[data-loc]')}; });
      await page.tap('.card h3'); await page.tap('#mbMap'); await page.waitForTimeout(150);
      const fi = await page.evaluate(() => { const i = window.__3d.info(); return {n: i.buildings.length, sel: i.buildings.filter(b => b.sel).length, hit: i.buildings.filter(b => b.hit).length, padVisible: i.padVisible, label: !document.getElementById('lbl3d').classList.contains('hidden'), card: document.getElementById('selcard').textContent, info: document.getElementById('mapinfo').textContent}; });
      ok(T + '観覧車: 卡片標「位置對不到」、沒有定位鈕；選它時立體視圖仍是 110 個建築、沒有選取建築／底座／標籤，selcard 寫明位置對不到', fc.cards === 1 && fc.noloc && !fc.locBtn && fi.n === 110 && fi.sel === 0 && fi.hit === 0 && !fi.padVisible && !fi.label && /位置對不到/.test(fi.card) && fi.info === '符合 1F 1、2F 0', {...fc, ...fi, card: fi.card.slice(0, 60)});
      await shot('map_3d_ferris');
      await page.tap('#selClose'); await page.tap('#mapFilterBtn'); await page.tap('#reset2'); await page.tap('#filterSheet [data-close]');
    }
    ok(T + 'JS 錯誤 0', errs.length === 0, errs);
    await ctx.close();
  }

  // Three.js 載不到時（把 vendor/three.min.js 擋掉）：頁面其他功能照常，立體視圖顯示說明而不是壞掉
  { const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true});
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await page.route('**/vendor/three.min.js', r => r.abort());
    await page.goto('file://' + path.join(ROOT, 'index.html')); await page.waitForTimeout(300);
    const n = await page.$eval('#count b', e => +e.textContent);
    await page.tap('#mbMap'); await page.tap('#viewSeg button[data-v="3d"]'); await page.waitForTimeout(200);
    const msg = await page.$eval('#no3d', e => !e.classList.contains('hidden') && e.getBoundingClientRect().width > 0);
    await page.tap('#viewSeg button[data-v="2d"]'); const mk = await page.$$eval('#markers .mk', a => a.length);
    ok('退路: 擋掉 vendor/three.min.js 時列表 111 家、平面圖標記照常、立體視圖顯示說明文字、JS 錯誤 0', n === 111 && msg && mk > 0 && errs.length === 0, {list: n, message: msg, markers2d: mk, errs});
    await ctx.close(); }
  // 用 http 伺服器開（模擬分支預覽／GitHub Pages 的子路徑）：Three.js 以相對路徑載入
  { const http = require('http'); const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript'};
    const srv = http.createServer((q, s) => { const u = decodeURIComponent(q.url.split('?')[0]); if (!u.startsWith('/sub/path/')) { s.writeHead(404); return s.end(); }
      const f = path.join(ROOT, u.slice('/sub/path/'.length) || 'index.html'); if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); return s.end(); }
      s.writeHead(200, {'content-type': types[path.extname(f)] || 'application/octet-stream'}); fs.createReadStream(f).pipe(s); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); const port = srv.address().port;
    const ctx = await browser.newContext({viewport: {width: 390, height: 844}, deviceScaleFactor: 2, isMobile: true, hasTouch: true, offline: false});
    const page = await ctx.newPage(); const errs = [], reqs = []; page.on('pageerror', e => errs.push(String(e))); page.on('request', r => reqs.push(r.url()));
    await page.goto(`http://127.0.0.1:${port}/sub/path/`); await page.tap('#mbMap'); await page.tap('#viewSeg button[data-v="3d"]'); await page.waitForTimeout(400);
    const nb = await page.evaluate(() => window.__3d.info().buildings.length), outside = reqs.filter(u => !u.startsWith(`http://127.0.0.1:${port}/sub/path/`) && !u.startsWith('data:') && !u.startsWith('blob:'));
    ok('http 子路徑: 從 /sub/path/ 開啟時 Three.js 由同目錄 vendor/ 載入、110 個建築、沒有其他網域的請求、JS 錯誤 0', nb === 110 && outside.length === 0 && errs.length === 0, {buildings: nb, requests: reqs.filter(u => !u.startsWith('data:') && !u.startsWith('blob:')).map(u => u.replace(`http://127.0.0.1:${port}`, '')), outside, errs});
    await ctx.close(); srv.close(); }
  await browser.close();
  const pass = results.filter(r => r.pass).length, fail = results.length - pass;
  fs.writeFileSync(path.join(OUT, 'measure.json'), JSON.stringify({base: BASE, pass, fail, measurements: M, results}, null, 1));
  console.log(`\n結果：${pass} 通過／${fail} 失敗（共 ${results.length} 項）`);
  process.exit(fail ? 1 : 0);
})();
