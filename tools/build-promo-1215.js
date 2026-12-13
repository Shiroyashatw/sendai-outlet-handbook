// 由 data/promotions-1215/ 的四份 12/15 資料產生 index.html 裡的 `const PROMO=...;` 那一行。
//   node tools/build-promo-1215.js          寫入 index.html
//   node tools/build-promo-1215.js --check  只比對（不同則 exit 1）
// 四份檔 sha256 不符、CSV 與報告家數不一致、店名對不上 → 直接失敗，不寫入。
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm');
const ROOT = path.resolve(__dirname, '..'), DIR = path.join(ROOT, 'data/promotions-1215');
const SHA = {
  'promotions_report_1215.md': '17b983e94d6b5cf3b8d75f6e2b688c5efd59f60ad15f0c909b80cdcbd6d9a920',
  'promotions_status_by_shop_1215.csv': 'a54538c515e10d5428d8f46be5226d4238079d92ae42e5cbaf7e04170f05e71f',
  'promotions_detail_1215.csv': 'a2a65715c514aade53ac473944a46ac1604019b7f70a3e5caa48f10bab3a6297',
  'facility_campaigns_1215.csv': 'abaca663292b5a1f62dcd0f5aeed1bbd7d2936b194e3971bb1131347a1f6b040',
};
const die = m => { throw new Error(m); };
function parseCSV(text) {
  const rows = []; let f = [], cell = '', q = false; text = text.replace(/^﻿/, '');
  for (let i = 0; i < text.length; i++) { const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { f.push(cell); cell = ''; }
    else if (ch === '\n') { f.push(cell.replace(/\r$/, '')); rows.push(f); f = []; cell = ''; }
    else cell += ch; }
  if (cell || f.length) { f.push(cell); rows.push(f); }
  const head = rows[0];
  return rows.slice(1).filter(r => r.length > 1).map(r => Object.fromEntries(head.map((h, i) => [h, r[i] === undefined ? '' : r[i]])));
}
function build() {
  const raw = {};
  for (const [n, want] of Object.entries(SHA)) {
    raw[n] = fs.readFileSync(path.join(DIR, n));
    const got = crypto.createHash('sha256').update(raw[n]).digest('hex');
    if (got !== want) die(`sha256 不符：${n} ${got}`);
  }
  const shops = parseCSV(raw['promotions_status_by_shop_1215.csv'].toString('utf8'));
  const detail = parseCSV(raw['promotions_detail_1215.csv'].toString('utf8'));
  const fac = parseCSV(raw['facility_campaigns_1215.csv'].toString('utf8'));
  const report = raw['promotions_report_1215.md'].toString('utf8');
  // 逐店分類：只看 CSV 的「12/15 狀態」「12/15 當天有效類型」「1213 狀態」三欄，不自行推定
  const shopStatus = s => {
    const a = s['12/15 狀態'], t = s['12/15 當天有效類型'], o = s['1213 狀態'];
    if (a === '不適用（官方頁未寫促銷）') return 'none';
    if (o.includes('免費工作坊')) return 'workshop';
    if (o.includes('官方未明示')) return a === '期間不明' ? 'unclear' : die('未明示店家狀態非期間不明：' + s['店名（日文）']);
    if (a === '12/15當天有效' && t === '店家本身促銷') return 'own';
    if (a === '12/15當天有效' && t.startsWith('只有條件式')) return 'cond';
    if (a === '期間不明' && t === '') return 'unk';
    if (a === '12/15前結束' && t === '') return 'ended';
    return die('無法分類：' + JSON.stringify([s['店名（日文）'], a, t, o]));
  };
  const itemSt = {'12/15當天有效': 'valid', '期間不明': 'unk', '12/15前結束': 'ended'};
  const itemKind = d => d['促銷類型'] === '店家本身' ? 'own' : d['促銷類型'].startsWith('條件式') ? 'cond'
    : d['促銷類型'] === '官方未明示' ? 'unclear' : d['促銷類型'].startsWith('免費工作坊') ? 'workshop' : die('未知促銷類型：' + d['促銷類型']);
  const out = {}, counts = {own: 0, cond: 0, unk: 0, ended: 0, unclear: 0, workshop: 0, none: 0};
  const order = {valid: 0, unk: 1, ended: 2}, korder = {own: 0, cond: 1, unclear: 2, workshop: 3};
  for (const s of shops) {
    const st = shopStatus(s); counts[st]++;
    const items = detail.filter(d => d['編號'] === s['編號']).map(d => {
      if (d['店名（日文）'] !== s['店名（日文）']) die('明細店名與逐店表不符：' + d['明細編號']);
      const x = itemSt[d['12/15 狀態']] || die('未知明細狀態：' + d['12/15 狀態']);
      return {n: +d['明細編號'], k: itemKind(d), st: x, t: d['促銷內容'], c: d['折扣或條件'], p: d['期間（官方原文）'], why: d['判斷依據'], u: d['來源連結']};
    }).sort((a, b) => order[a.st] - order[b.st] || korder[a.k] - korder[b.k] || a.n - b.n);
    // 逐店表 ↔ 明細 一致性（規則出自報告「判斷規則」；不符就停）
    const promo = items.filter(i => i.k === 'own' || i.k === 'cond'), v = promo.filter(i => i.st === 'valid');
    const expect = st === 'none' ? items.length === 0
      : st === 'own' ? v.some(i => i.k === 'own')
      : st === 'cond' ? v.length > 0 && v.every(i => i.k === 'cond')
      : st === 'unk' ? promo.length > 0 && v.length === 0 && promo.some(i => i.st === 'unk')
      : st === 'ended' ? promo.length > 0 && promo.every(i => i.st === 'ended')
      : st === 'unclear' ? items.length > 0 && items.every(i => i.k === 'unclear' && i.st === 'unk')
      : items.length > 0 && items.every(i => i.k === 'workshop');
    if (!expect) die('逐店表與明細不一致：' + s['店名（日文）'] + ' ' + st);
    if (st !== 'none') out[s['編號']] = {s: st, items};
  }
  // CSV ↔ 報告第 1 節統計表
  const num = label => { const m = report.match(new RegExp('\\| ' + label.replace(/[()（）／]/g, '\\$&') + '[^|]*\\| (\\d+) \\|')); return m ? +m[1] : die('報告找不到：' + label); };
  const rep = {own: num('當天有效：店家本身促銷'), cond: num('當天有效：只有條件式'), valid: num('當天有效合計'), unk: num('期間不明（原「官方有寫促銷」）'),
    ended: num('12/15 前結束'), later: num('12/15 後開始'), unclear: num('原「官方未明示」'), workshop: num('原「只有免費工作坊」'), none: num('官方頁未寫促銷'), total: num('合計')};
  const diff = ['own', 'cond', 'unk', 'ended', 'unclear', 'workshop', 'none'].filter(k => rep[k] !== counts[k]);
  if (diff.length || rep.valid !== counts.own + counts.cond || rep.later !== 0 || rep.total !== shops.length) die('CSV 與報告家數不一致：' + JSON.stringify({rep, counts}));
  if (detail.length !== 79 || !report.includes('## 7. 逐筆明細（79 筆）')) die('明細筆數不是 79');
  // 報告第 2 節兩串店名 ↔ CSV
  const list = label => { const m = report.match(new RegExp('\\*\\*' + label + '（(\\d+) 家）：\\*\\*(.+)')); return m[2].split('、').map(x => x.trim()).sort(); };
  for (const [label, k] of [['店家本身促銷', 'own'], ['只有條件式', 'cond']]) {
    const a = list(label), b = shops.filter(s => shopStatus(s) === k).map(s => s['店名（日文）']).sort();
    if (JSON.stringify(a) !== JSON.stringify(b)) die('報告第 2 節「' + label + '」名單與 CSV 不符');
  }
  // 全館：只收「全館特集（條件式店家優惠）」且 12/15 當天有效者（報告第 3 節 F1、F2）；其餘（點數、交通、設施、非促銷活動…）不收
  const facOut = fac.filter(f => f['類別'] === '全館特集（條件式店家優惠）' && f['12/15 狀態'] === '12/15當天有效')
    .map(f => ({id: f['編號'], name: f['名稱'], body: f['內容（官方原文）'], p: f['期間'], scope: f['適用範圍（官方原文）'], u: f['來源連結']}));
  if (facOut.map(f => f.id).join() !== 'F1,F2') die('全館特集不是 F1,F2');
  // 店名 ↔ 頁面 DATA
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const DATA = vm.runInNewContext(html.split('\n').filter(l => /^const (PLAN|DATA)=/.test(l)).join('\n') + ';DATA');
  if (DATA.length !== shops.length) die('DATA 家數與逐店表不同');
  for (const s of shops) { const d = DATA.find(r => r['編號'] === s['編號']); if (!d || d['日文店名'] !== s['店名（日文）']) die('店名對不上 DATA：' + s['編號'] + ' ' + s['店名（日文）']); }
  const PROMO = {date: '2026-12-15', dateLabel: '12/15（週二）', refetch: '2026-12-13 11:59–12:00（東京時間）', sha256: SHA, counts, shops: out, fac: facOut};
  return {line: 'const PROMO=' + JSON.stringify(PROMO).replace(/</g, '\\u003c') + ';', html, PROMO};
}
if (require.main === module) {
  const {line, html} = build(), lines = html.split('\n');
  const i = lines.findIndex(l => l.startsWith('const PROMO='));
  if (process.argv.includes('--check')) { if (i < 0 || lines[i] !== line) { console.error('index.html 的 PROMO 與資料不同'); process.exit(1); } console.log('PROMO 與 data/promotions-1215 相同（' + Buffer.byteLength(line) + ' bytes）'); }
  else { if (i >= 0) lines[i] = line; else lines.splice(lines.findIndex(l => l.startsWith('const DATA=')) + 1, 0, line);
    fs.writeFileSync(path.join(ROOT, 'index.html'), lines.join('\n')); console.log('已寫入 PROMO（' + Buffer.byteLength(line) + ' bytes）'); }
}
module.exports = {build, parseCSV, SHA};
