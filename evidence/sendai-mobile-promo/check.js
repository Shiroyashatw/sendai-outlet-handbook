// 12/15 促銷檢查：node evidence/sendai-mobile-promo/check.js
// 用 headless Chromium 打開分支上的 index.html，核對 12/15 促銷資料、標示與篩選，並截圖。失敗時 exit 1。
const {chromium} = require('playwright');
const {execSync} = require('child_process');
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const ROOT = path.resolve(__dirname, '../..'), OUT = __dirname, BASE = '0e25724b5fabd8ce8da06d08b68280a2bc6a6aca', PREV = '81f62ab743618ded2bf42c9197ea8baae41a48a3';
const {build, parseCSV, SHA} = require(path.join(ROOT, 'tools/build-promo-1215.js'));
const SIZES = [[390, 844], [360, 640], [430, 932]];
const results = [];
const ok = (name, pass, detail) => { results.push({name, pass: !!pass}); console.log((pass ? 'PASS ' : 'FAIL ') + name + (detail === undefined ? '' : ' — ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)))); };
const sha = b => crypto.createHash('sha256').update(b).digest('hex');
const git = a => execSync('git ' + a, {cwd: ROOT, maxBuffer: 1 << 28});
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
const DIR = path.join(ROOT, 'data/promotions-1215');
const rd = n => fs.readFileSync(path.join(DIR, n));
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const lines = html.split('\n');
const load = src => vm.runInNewContext(src.split('\n').filter(l => /^const (PLAN|DATA|PROMO)=/.test(l)).join('\n') + ';({PLAN,DATA,CATS,MAPS,IMG,PROMO:typeof PROMO==="undefined"?null:PROMO})');
const PAGE = load(html), PROMO = PAGE.PROMO, DATA = PAGE.DATA;
const shopsCsv = parseCSV(rd('promotions_status_by_shop_1215.csv').toString('utf8'));
const detailCsv = parseCSV(rd('promotions_detail_1215.csv').toString('utf8'));
const facCsv = parseCSV(rd('facility_campaigns_1215.csv').toString('utf8'));
const report = rd('promotions_report_1215.md').toString('utf8');
const jp = id => DATA.find(r => r['編號'] === String(id))['日文店名'];
const by = s => Object.keys(PROMO.shops).filter(k => PROMO.shops[k].s === s);
const namesOf = s => by(s).map(jp);

function dataCheck() {
  // 1. 寫入內容來自 12/15 這四份資料
  ok('來源: data/promotions-1215/ 只有四份 12/15 檔', same(fs.readdirSync(DIR), Object.keys(SHA)), fs.readdirSync(DIR));
  for (const [n, want] of Object.entries(SHA)) ok('來源: sha256 相符 ' + n, sha(rd(n)) === want, sha(rd(n)));
  ok('來源: 報告基準日為 2026-12-15（週二）', report.startsWith('# 三井アウトレットパーク 仙台港　促銷資訊（以 2026-12-15 週二為基準日）') && report.includes('基準日：**2026-12-15（週二，東京時間）**'));
  let b = null, err = ''; try { b = build(); } catch (e) { err = e.message; }
  ok('來源: 產生器重跑成功（含 CSV↔報告家數、逐店表↔明細、店名↔DATA 一致性）', !!b, err);
  const cur = lines.filter(l => l.startsWith('const PROMO='));
  ok('來源: index.html 的 PROMO 那一行與四份資料重新產生的結果逐位元組相同', b && cur.length === 1 && cur[0] === b.line, {bytes: cur[0] && Buffer.byteLength(cur[0]), sha256: cur[0] && sha(cur[0]).slice(0, 16)});
  ok('來源: PROMO 內嵌的四個 sha256 與指定值相同', JSON.stringify(PROMO.sha256) === JSON.stringify(SHA));
  let n = 0, bad = [];
  for (const [id, p] of Object.entries(PROMO.shops)) for (const i of p.items) { n++; const d = detailCsv.find(x => +x['明細編號'] === i.n);
    if (!d || d['編號'] !== id || d['促銷內容'] !== i.t || d['折扣或條件'] !== i.c || d['期間（官方原文）'] !== i.p || d['來源連結'] !== i.u || d['判斷依據'] !== i.why) bad.push(i.n); }
  ok('來源: PROMO 79 筆的內容／條件／期間／判斷依據／來源連結與 promotions_detail_1215.csv 逐字相同', n === 79 && detailCsv.length === 79 && bad.length === 0, {items: n, bad});
  const stMap = {valid: '12/15當天有效', unk: '期間不明', ended: '12/15前結束'};
  const stBad = Object.values(PROMO.shops).flatMap(p => p.items).filter(i => detailCsv.find(x => +x['明細編號'] === i.n)['12/15 狀態'] !== stMap[i.st]).map(i => i.n);
  ok('來源: 79 筆的 12/15 狀態與明細 CSV 相同（期間不明沒有被改判）', stBad.length === 0, stBad);
  // 2. 家數（對報告與逐店 CSV 各比一次）
  const c = PROMO.counts, cnt = k => by(k).length;
  ok('家數: 當天有效 31＝店家本身 14＋只有條件式 17', cnt('own') === 14 && cnt('cond') === 17 && c.own === 14 && c.cond === 17, {own: cnt('own'), cond: cnt('cond')});
  ok('家數: 期間不明 11、12/15 前結束 1、官方未明示 1、免費工作坊 2、未寫促銷 65，合計 111', cnt('unk') === 11 && cnt('ended') === 1 && cnt('unclear') === 1 && cnt('workshop') === 2 && DATA.length - Object.keys(PROMO.shops).length === 65 && DATA.length === 111,
    {unk: cnt('unk'), ended: cnt('ended'), unclear: cnt('unclear'), workshop: cnt('workshop'), none: DATA.length - Object.keys(PROMO.shops).length});
  const repList = label => report.match(new RegExp('\\*\\*' + label + '（\\d+ 家）：\\*\\*(.+)'))[1].split('、').map(x => x.trim());
  ok('家數: 店家本身 14 家名單＝報告第 2 節', same(namesOf('own'), repList('店家本身促銷')), namesOf('own'));
  ok('家數: 只有條件式 17 家名單＝報告第 2 節', same(namesOf('cond'), repList('只有條件式')), namesOf('cond'));
  const sec6 = report.split('### 整家列為期間不明的店')[1].split('###')[0].split('\n').filter(l => l.startsWith('- ')).map(l => ({name: l.slice(2).split('（1F')[0].split('（2F')[0], unclear: l.includes('官方未明示')}));
  ok('期間不明: 11 家名單＝報告第 6 節（扣掉官方未明示的 gelato pique / SNIDEL）', sec6.length === 12 && same(namesOf('unk'), sec6.filter(x => !x.unclear).map(x => x.name)), namesOf('unk'));
  const csvSt = s => shopsCsv.filter(x => x['12/15 狀態'] === s).map(x => x['編號']);
  ok('期間不明: 逐店 CSV 的「期間不明」12 家在頁面都不是當天有效（11 家 unk＋1 家 unclear）', csvSt('期間不明').length === 12 && csvSt('期間不明').every(id => ['unk', 'unclear'].includes(PROMO.shops[id].s)));
  ok('期間不明: 期間不明 11 家沒有任何一筆標成當天有效', by('unk').every(id => PROMO.shops[id].items.every(i => i.st !== 'valid')));
  ok('當天有效: 逐店 CSV「12/15當天有效」且計入促銷的 31 家＝頁面 own＋cond', same(shopsCsv.filter(x => x['12/15 狀態'] === '12/15當天有效' && !x['12/15 當天有效類型'].includes('不計入')).map(x => x['編號']), by('own').concat(by('cond'))));
  const id = n => DATA.find(r => r['日文店名'] === n)['編號'];
  ok('AS KNOW AS outlet: 標為 12/15 前結束，不是當天有效', PROMO.shops[id('AS KNOW AS outlet')].s === 'ended' && PROMO.shops[id('AS KNOW AS outlet')].items.every(i => i.st === 'ended'), PROMO.shops[id('AS KNOW AS outlet')].items.map(i => i.p));
  for (const n of ['COACH', "COACH MEN'S FACTORY"]) ok(n + ': 免費工作坊，不計入促銷', PROMO.shops[id(n)].s === 'workshop' && PROMO.shops[id(n)].items.every(i => i.k === 'workshop') && !by('own').concat(by('cond'), by('unk')).includes(id(n)));
  const g = PROMO.shops[id('gelato pique / SNIDEL')];
  ok('gelato pique / SNIDEL: 官方未明示是否為促銷，且期間不明', g.s === 'unclear' && g.items.length === 1 && g.items[0].k === 'unclear' && g.items[0].st === 'unk' && g.items[0].p === '官方未寫', g.items[0]);
  // 3. 全館
  ok('全館: 只放 F1 スケートdeオトク、F2 学割（報告第 3 節當天有效的全館特集）', PROMO.fac.map(f => f.id).join() === 'F1,F2' && PROMO.fac.every(f => { const r = facCsv.find(x => x['編號'] === f.id); return r['12/15 狀態'] === '12/15當天有效' && r['類別'].startsWith('全館特集') && r['名稱'] === f.name && r['期間'] === f.p && r['內容（官方原文）'] === f.body; }));
  // 頁面程式（不含 PROMO 資料行）不得出現其餘全館活動名稱；PROMO 裡也不得有以這些名稱為標題的項目（條件原文中的「樹脂スケートリンク利用証明書」是條件文字，不算）
  const noPromo = lines.filter(l => !l.startsWith('const PROMO=')).join('\n'), titles = PROMO.fac.map(f => f.name).concat(Object.values(PROMO.shops).flatMap(p => p.items.map(i => i.t)));
  const others = facCsv.filter(x => !['F1', 'F2'].includes(x['編號'])).map(x => x['名稱']).filter(n => noPromo.includes(n) || titles.includes(n));
  ok('全館: 其餘 ' + (facCsv.length - 2) + ' 項全館活動（點數、交通、設施、非促銷、尚未開始）都沒有被列在頁面', others.length === 0, others);
  // 4. 店家資料、座標、CSV 與 main 相同
  const pick = src => src.split('\n').filter(l => /^const (PLAN|DATA)=/.test(l));
  const a = pick(html), m = pick(git(`show ${BASE}:index.html`).toString('utf8'));
  ok('店家資料: PLAN／DATA（含 CATS／MAPS／IMG）原始碼兩行與 main 逐位元組相同', a.length === 2 && m.length === 2 && a[0] === m[0] && a[1] === m[1], {sha256: sha(a.join('\n')).slice(0, 16), main: sha(m.join('\n')).slice(0, 16)});
  ok('店家資料: shop_locations_v2.csv sha256 與 main 相同', sha(fs.readFileSync(path.join(ROOT, 'shop_locations_v2.csv'))) === sha(git(`show ${BASE}:shop_locations_v2.csv`)), sha(fs.readFileSync(path.join(ROOT, 'shop_locations_v2.csv'))));
  ok('店家資料: 111 家、對到座標 110 家', DATA.length === 111 && DATA.filter(r => r.located).length === 110);
  // 5. Three.js
  ok('Three.js: vendor/three.min.js 與 ' + PREV.slice(0, 7) + ' 相同，頁面仍載入', sha(fs.readFileSync(path.join(ROOT, 'vendor/three.min.js'))) === sha(git(`show ${PREV}:vendor/three.min.js`)) && html.includes('<script src="vendor/three.min.js">'));
  // 6. 沒有金鑰
  const all = Object.keys(SHA).map(n => rd(n).toString('utf8')).join('\n') + html.split('\n').filter(l => !/^const DATA=/.test(l)).join('\n') + fs.readFileSync(path.join(ROOT, 'tools/build-promo-1215.js'), 'utf8');
  const sec = all.match(/ghp_[A-Za-z0-9]{20,}|github_pat_|AKIA[0-9A-Z]{16}|sk-[A-Za-z0-9]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY|api[_-]?key\s*[:=]|password\s*[:=]|Bearer [A-Za-z0-9._-]{20,}/gi) || [];
  ok('金鑰: 四份資料、頁面、產生器裡沒有金鑰樣式字串', sec.length === 0, sec);
}

const inPage = {
  touch: () => {
    const els = [...document.querySelectorAll('button:not(.mk),select,input,.foot a,summary,.pi a,#facBox a')].map(e => ({e, r: e.getBoundingClientRect()}))
      .filter(({e, r}) => { if (!r.width) return false; const t = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return t && (e === t || e.contains(t)); });
    const name = e => (e.id ? '#' + e.id : e.tagName.toLowerCase() + (e.className ? '.' + e.className : '')) + ':' + (e.textContent || '').trim().slice(0, 8);
    const small = els.filter(({r}) => r.width < 43.99 || r.height < 43.99).map(({e, r}) => name(e) + ' ' + Math.round(r.width) + '×' + Math.round(r.height));
    const close = [];
    for (let i = 0; i < els.length; i++) for (let j = i + 1; j < els.length; j++) { const a = els[i], b = els[j];
      if (a.e.parentNode === b.e.parentNode && a.e.parentNode.classList.contains('seg')) continue;
      if (!!a.e.closest('.mobilebar') !== !!b.e.closest('.mobilebar') && (a.e.closest('.listcol') || b.e.closest('.listcol'))) continue;
      if (!!a.e.closest('#listSticky') !== !!b.e.closest('#listSticky') && (a.e.closest('.listcol') || b.e.closest('.listcol'))) continue;
      if (a.e.closest('#filterRow,#activeCats') || b.e.closest('#filterRow,#activeCats')) continue;
      const dx = Math.max(a.r.left - b.r.right, b.r.left - a.r.right), dy = Math.max(a.r.top - b.r.bottom, b.r.top - a.r.bottom), g = Math.max(dx, dy);
      if (g < 7.99) close.push(name(a.e) + ' ↔ ' + name(b.e) + ' ' + Math.round(g * 10) / 10); }
    return {n: els.length, small, close};
  },
  clip: () => { const bad = [], W = innerWidth;
    if (document.documentElement.scrollWidth > W) bad.push('page scrollWidth ' + document.documentElement.scrollWidth);
    document.querySelectorAll('h1,h2,h3,h4,#count,#mapinfo,button:not(.mk),select,.tag,.jp,.desc,.promo,.promo *,#facBox,#facBox *,.sheet p').forEach(e => { const r = e.getBoundingClientRect(); if (!r.width) return;
      if (getComputedStyle(e).display !== 'inline' && (e.scrollWidth > e.clientWidth + 1)) bad.push('clip ' + (e.id || e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 8));
      if (!e.closest('#filterRow,#activeCats,.scroll') && (r.left < -0.5 || r.right > W + 0.5)) bad.push('off ' + (e.id || e.className || e.tagName) + ':' + e.textContent.trim().slice(0, 8)); });
    return bad; },
  cards: () => [...document.querySelectorAll('#cards .card')].map(c => { const p = c.querySelector('.promo');
    return {id: c.dataset.id, ps: p ? p.dataset.ps : null, headOwn: p ? p.querySelectorAll('.phead .pb.own').length : 0, head: p ? p.querySelector('.phead').textContent : '',
      items: p ? [...p.querySelectorAll('.pi')].map(i => ({n: +i.dataset.n, st: i.dataset.st, k: i.dataset.k, inDetails: !!i.closest('details'), text: i.textContent, href: i.querySelector('a').href,
        cond: i.querySelectorAll('.pb.cond').length, unk: [...i.querySelectorAll('.pb.unk')].filter(b => b.textContent === '期間不明').length, end: i.querySelectorAll('.pb.end').length})) : []}; }),
  count: () => document.getElementById('count').textContent,
};

(async () => {
  dataCheck();
  const browser = await chromium.launch();
  const valid = by('own').concat(by('cond'));
  for (const [w, h] of SIZES) {
    const ctx = await browser.newContext({viewport: {width: w, height: h}, deviceScaleFactor: 2, isMobile: true, hasTouch: true});
    const page = await ctx.newPage(); const errs = []; page.on('pageerror', e => errs.push(String(e)));
    const ext = []; page.on('request', r => { if (!/^(file|data|blob):/.test(r.url())) ext.push(r.url()); });
    await page.goto('file://' + path.join(ROOT, 'index.html')); await page.waitForTimeout(300);
    const T = `${w}×${h} `, shot = n => page.screenshot({path: path.join(OUT, `${n}_${w}.png`)});
    const scene = async (name, doShot) => { const t = await page.evaluate(inPage.touch), c = await page.evaluate(inPage.clip);
      ok(T + name + ': 觸控（按鈕、來源連結、展開列）全部 ≥44×44、相鄰間距 ≥8', t.small.length === 0 && t.close.length === 0, {controls: t.n, under44: t.small, under8: t.close});
      ok(T + name + ': 文字裁切／橫向溢出 0', c.length === 0, c.slice(0, 6));
      if (doShot) await shot(name); };
    const setPromo = async f => { await page.tap('#promoEntry'); await page.tap(`#promoSheet [data-p="${f}"]`); await page.tap('#promoSheet [data-close]'); await page.evaluate(() => scrollTo(0, 0)); };
    const top = async sel => { await page.evaluate(s => { const e = document.querySelector(s), st = document.getElementById('listSticky').getBoundingClientRect().bottom; scrollBy(0, e.getBoundingClientRect().top - st - 8); }, sel); await page.waitForTimeout(80); };

    // ---- 預設列表：每張卡片的標示
    const all = await page.evaluate(inPage.cards);
    const ids = ps => all.filter(c => c.ps === ps).map(c => c.id);
    ok(T + '卡片: 111 張；促銷標示 店家本身 14／只有條件式 17／期間不明 11／前結束 1／未明示 1／工作坊 2／無 65', all.length === 111 && same(ids('own'), by('own')) && same(ids('cond'), by('cond')) && same(ids('unk'), by('unk')) && same(ids('ended'), by('ended')) && same(ids('unclear'), by('unclear')) && same(ids('workshop'), by('workshop')) && all.filter(c => !c.ps).length === 65);
    ok(T + '卡片: 「12/15 有促銷」紅標只出現在當天有效的 31 家', same(all.filter(c => c.headOwn > 0).map(c => c.id), valid) && all.filter(c => c.headOwn > 0).length === 31);
    let miss = [], nValid = 0, nOther = 0;
    for (const c of all) { const p = PROMO.shops[c.id]; if (!p) continue;
      if (c.items.length !== p.items.length) miss.push('count ' + c.id);
      for (const i of p.items) { const d = c.items.find(x => x.n === i.n); const norm = s => s.replace(/\s+/g, ' ');
        if (!d || !norm(d.text).includes(norm(i.t)) || !norm(d.text).includes(norm(i.c)) || !norm(d.text).includes(norm('期間（官方原文）：' + i.p)) || d.href !== i.u || d.st !== i.st) { miss.push(i.n); continue; }
        const main = (p.s === 'own' || p.s === 'cond') ? i.st === 'valid' : true;
        if (d.inDetails === main) miss.push('place ' + i.n);
        if (i.st === 'valid') nValid++; else nOther++;
        if ((i.k === 'cond') !== (d.cond > 0)) miss.push('condBadge ' + i.n);
        if ((i.st === 'unk') !== (d.unk > 0)) miss.push('unkBadge ' + i.n);
        if ((i.st === 'ended') !== (d.end > 0)) miss.push('endBadge ' + i.n); } }
    ok(T + '卡片: 79 筆都在對應店的卡片上，內容／條件／期間原文與來源連結齊全；當天有效 48 筆直接顯示（含 2 筆工作坊），31 家的其他筆收在「其他 N 筆」', miss.length === 0 && nValid === 48 && nOther === 31, {valid: nValid, other: nOther, miss});
    ok(T + '卡片: 條件式 26 筆都有「條件式」標；期間不明 29 筆都有「期間不明」標；前結束 2 筆都有「12/15 前結束」標', all.flatMap(c => c.items).filter(i => i.cond).length === 26 && all.flatMap(c => c.items).filter(i => i.unk).length === 29 && all.flatMap(c => c.items).filter(i => i.end).length === 2);
    const card = n => all.find(c => c.id === DATA.find(r => r['日文店名'] === n)['編號']);
    ok(T + '卡片: 期間不明 11 家的卡片標「期間不明」、沒有「12/15 有促銷」', by('unk').every(id => { const c = all.find(x => x.id === id); return c.headOwn === 0 && c.head.includes('期間不明') && c.head.includes('無法確定'); }));
    ok(T + '卡片: AS KNOW AS outlet 標「12/15 前結束」、沒有「12/15 有促銷」', card('AS KNOW AS outlet').headOwn === 0 && card('AS KNOW AS outlet').head.includes('12/15 前結束'), card('AS KNOW AS outlet').head);
    ok(T + '卡片: COACH、COACH MEN\'S FACTORY 標「免費工作坊（非促銷）不計入促銷」', ['COACH', "COACH MEN'S FACTORY"].every(n => card(n).headOwn === 0 && card(n).head.includes('免費工作坊（非促銷）') && card(n).head.includes('不計入促銷')), card('COACH').head);
    ok(T + '卡片: gelato pique / SNIDEL 標「期間不明」「官方未明示是否為促銷」「不計入促銷」', (c => c.headOwn === 0 && c.head.includes('期間不明') && c.head.includes('官方未明示是否為促銷') && c.head.includes('不計入促銷'))(card('gelato pique / SNIDEL')), card('gelato pique / SNIDEL').head);
    const fb = await page.evaluate(() => document.querySelector('#facBox summary').textContent);
    ok(T + '列表上方摘要: 當天有效 31 家（店家促銷 14・只有條件式 17）、期間不明 11 家、全館條件式優惠 2 項', fb.includes('當天有效 31 家（店家促銷 14・只有條件式 17）') && fb.includes('期間不明 11 家') && fb.includes('全館條件式優惠 2 項'), fb);
    const st = await page.evaluate(() => Math.round(document.getElementById('listSticky').getBoundingClientRect().height));
    ok(T + '列表: 固定篩選區高度沒有變（174±6）', Math.abs(st - 174) <= 6, st);
    await scene('list_default', true);

    // ---- 篩選
    const filt = async (f, want, label, shotName) => { await setPromo(f); const c = await page.evaluate(inPage.cards), cnt = await page.evaluate(inPage.count), btn = await page.evaluate(() => document.getElementById('promoEntry').textContent);
      ok(T + `篩選「${label}」: ${want.length} 家，名單與資料相同，計數「符合 ${want.length}/111」，按鈕顯示「${btn}」`, same(c.map(x => x.id), want) && cnt.startsWith(`符合 ${want.length}/111`) && btn.endsWith(' ' + want.length), cnt);
      await scene(shotName, true); await setPromo(f); return c; };
    const cv = await filt('valid', valid, '12/15 有促銷', 'filter_valid');
    ok(T + '篩選「12/15 有促銷」: 不含期間不明 11 家、AS KNOW AS、COACH×2、gelato pique / SNIDEL', by('unk').concat(by('ended'), by('workshop'), by('unclear')).every(id => !cv.some(c => c.id === id)));
    await filt('own', by('own'), '店家促銷', 'filter_own');
    await filt('cond', by('cond'), '只有條件式', 'filter_cond');
    const cu = await filt('unk', by('unk'), '期間不明', 'filter_unk');
    ok(T + '篩選「期間不明」: 與「12/15 有促銷」沒有交集，列表裡沒有「12/15 有促銷」紅標、沒有當天有效的項目', cu.every(c => !valid.includes(c.id) && c.headOwn === 0 && c.items.every(i => i.st !== 'valid')));
    ok(T + '篩選: 再點一次取消後回到 111 家', (await page.evaluate(inPage.count)).startsWith('符合 111/111'));
    // 促銷面板本身
    await page.tap('#promoEntry'); await page.waitForTimeout(50);
    const chips = await page.evaluate(() => [...document.querySelectorAll('#promoSheet .chip')].map(c => c.textContent.replace(/\s+/g, ' ').trim()));
    ok(T + '促銷面板: 四個選項與家數「12/15 有促銷 31／店家促銷 14／只有條件式 17／期間不明 11」', chips.join('|') === '12/15 有促銷 31|店家促銷 14|只有條件式 17|期間不明 11', chips);
    await scene('promo_sheet', w === 390); await page.tap('#promoSheet [data-close]');

    // ---- 指定內容截圖：店家促銷（內容＋期間）、條件式、期間不明、混合、特例、全館
    const find = async q => { await page.fill('#q', q); await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(60); };
    await setPromo('own'); await top('#cards .card .promo'); await shot('card_own_content_period'); await setPromo('own');
    await setPromo('cond'); await top('#cards .card .promo'); await shot('card_conditional'); await setPromo('cond');
    await setPromo('unk'); await top('#cards .card .promo'); await shot('card_period_unknown'); await setPromo('unk');
    await find('SUNSMARCHE'); await page.tap('#cards .promo details summary'); await top('#cards .card .promo'); await scene('card_mixed_own_cond_unknown', true);
    if (w === 390) { await find('PET THREE'); await page.tap('#cards .promo details summary'); await top('#cards .card .promo details'); await shot('card_other_items_ended_unknown');
      await find('AS KNOW AS'); await shot('card_ended_asknowas'); await find('COACH'); await top('#cards .card .promo'); await shot('card_workshop_coach'); await find('SNIDEL'); await top('#cards .card .promo'); await shot('card_unclear_gelatopique_snidel'); }
    await find('');
    await page.tap('#facBox summary'); await page.waitForTimeout(60);
    const fac = await page.evaluate(() => [...document.querySelectorAll('#facBox .fi')].map(f => f.textContent));
    ok(T + '全館: 展開後只有 スケートdeオトク（2026/12/5～2027/2/28）與 学割（2026/4/1～2027/3/31）兩項，都標「條件式」', fac.length === 2 && fac[0].includes('スケートdeオトク') && fac[0].includes('2026/12/5～2027/2/28') && fac[1].includes('学割') && fac[1].includes('2026/4/1～2027/3/31') && fac.every(f => f.includes('全館・條件式')));
    await scene('facility', true); await page.tap('#facBox summary');

    // ---- 既有功能
    const total = await page.evaluate(() => ({men: DATA.filter(r => r['男裝'] === '是').length, women: DATA.filter(r => r['女裝'] === '是').length, kids: DATA.filter(r => r['童裝'] === '是').length}));
    const cnt = async () => +(await page.evaluate(inPage.count)).match(/符合 (\d+)/)[1];
    await page.tap('#floorSeg [data-f="1F"]'); const f1 = await cnt(); await setPromo('valid'); const f1v = await cnt();
    ok(T + '既有: 樓層 1F 篩選可用，並可與促銷篩選併用（1F 當天有效 13 家）', f1 === DATA.filter(r => r['樓層'] === '1F').length && f1v === valid.filter(id => DATA.find(r => r['編號'] === id)['樓層'] === '1F').length && f1v === 13, {f1, f1v});
    await page.tap('#reset'); ok(T + '既有: 清除會連促銷篩選一起清掉（回到 111）', await cnt() === 111 && (await page.evaluate(() => document.getElementById('promoEntry').textContent)) === '促銷');
    const g = {}; for (const [k, sel] of [['men', '男裝'], ['women', '女裝'], ['kids', '童裝']]) { await page.evaluate(s => document.querySelector(`#filterRow [data-g="${s}"]`).click(), sel); g[k] = await cnt(); await page.evaluate(s => document.querySelector(`#filterRow [data-g="${s}"]`).click(), sel); }
    ok(T + '既有: 男裝／女裝／童裝篩選家數與資料相同', g.men === total.men && g.women === total.women && g.kids === total.kids, g);
    await page.tap('#catEntry'); const cat = await page.evaluate(() => { const b = document.querySelector('#catGrid .chip'); b.click(); return {jp: b.dataset.c, n: DATA.filter(r => r['官網分類（日文）'].split('、').includes(b.dataset.c)).length}; }); await page.tap('#catDone');
    ok(T + '既有: 分類篩選可用（' + cat.jp + ' ' + cat.n + ' 家）', await cnt() === cat.n); await page.tap('#reset');
    await find('PUMA'); const puma = await page.evaluate(inPage.cards);
    ok(T + '既有: 搜尋「PUMA」找到 PUMA OUTLET，卡片有中文簡介與促銷', puma.length === 1 && puma[0].ps === 'own' && await page.evaluate(() => document.querySelector('#cards .desc').textContent.length > 10));
    await find('TWINS DAY'); ok(T + '搜尋: 用促銷內容「TWINS DAY」可找到 ZWILLING', (await page.evaluate(inPage.cards)).map(c => jp(c.id)).join() === 'ZWILLING Group Brand Outlet');
    await find('PUMA'); await page.tap('#cards [data-loc]'); await page.waitForTimeout(300);
    const sc = await page.evaluate(() => ({map: document.body.classList.contains('m-map'), txt: document.getElementById('selcard').textContent, sel: document.querySelectorAll('.mk.sel').length, mk: document.querySelectorAll('.mk').length, img: document.getElementById('mapimg').naturalWidth}));
    ok(T + '既有: 在地圖定位 → 平面圖選取 PUMA 標記，小卡顯示店名、簡介與「12/15 有促銷」', sc.map && sc.sel === 1 && sc.mk > 40 && sc.img > 0 && sc.txt.includes('PUMA') && sc.txt.includes('12/15 有促銷') && sc.txt.includes('當天有效 1 筆'), sc.txt.slice(0, 80));
    await scene('map_2d_selcard', true);
    await page.tap('#selClose'); await page.tap('#mapFilterBtn'); await page.tap('#q2'); await page.fill('#q2', ''); await page.tap('#promoRow2 [data-p="valid"]'); if (w === 390) await shot('map_filter_sheet'); await page.tap('#filterSheet [data-close]');
    const hit2d = await page.evaluate(() => ({hit: document.querySelectorAll('.mk.hit').length, info: document.getElementById('mapinfo').textContent}));
    const f2v = valid.filter(id => { const r = DATA.find(x => x['編號'] === id); return r['樓層'] === '2F' && r.located; }).length;
    ok(T + '地圖: 促銷篩選套用到平面圖（2F 紅圈標記 ' + f2v + ' 個）', hit2d.hit === f2v, hit2d);
    await scene('map_2d_filter_valid', true);
    await page.tap('#viewSeg [data-v="3d"]'); await page.waitForTimeout(500);
    const d3 = await page.evaluate(() => { const i = window.__3d.info(); const c = document.getElementById('scene'), S = c.getBoundingClientRect(); window.__3d.pixel(S.left + 1, S.top + 1); const t = document.createElement('canvas'); t.width = c.width; t.height = c.height; const x = t.getContext('2d'); x.drawImage(c, 0, 0); const d = x.getImageData(0, 0, t.width, t.height).data; let n = 0; for (let k = 3; k < d.length; k += 4) if (d[k] > 8) n++;
      return {three: i.three, n: i.buildings.length, lit: i.buildings.filter(b => !b.dim).map(b => String(b.id)), pixels: n, legend: document.getElementById('legend3d').children.length}; });
    ok(T + 'Three.js: 立體視圖仍有 110 個店家建築方塊、圖例、畫布有畫面；促銷篩選後亮著的是有座標的當天有效 30 家', d3.three && d3.n === 110 && d3.legend > 5 && d3.pixels > 20000 && same(d3.lit, valid.filter(id => DATA.find(r => r['編號'] === id).located)) && d3.lit.length === 30, {three: d3.three, buildings: d3.n, lit: d3.lit.length, pixels: d3.pixels});
    await scene('map_3d_filter_valid', true);
    await page.tap('#mbList'); await page.tap('#reset');
    await page.tap('#infoBtn'); const info = await page.evaluate(() => document.getElementById('promoSrc').textContent); await page.tap('#infoSheet [data-close]');
    ok(T + '說明: 資料來源寫明 2026-12-15 基準與四份檔名', info.includes('2026-12-15') && Object.keys(SHA).every(n => info.includes(n)));
    ok(T + '沒有對外連線（除 file:）、JS 錯誤 0', ext.length === 0 && errs.length === 0, {ext, errs});
    await ctx.close();
  }
  await browser.close();
  const pass = results.filter(r => r.pass).length, fail = results.length - pass;
  console.log(`\n結果：${pass} 通過／${fail} 失敗（共 ${results.length} 項）`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
