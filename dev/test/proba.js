const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/fmcg_esemenyradar/dev/src';
const files = ['Kod.gs', 'Kutatoi.gs', 'Sablon.gs', 'Hirek.gs', 'Proba.gs'].map(f => SRC + '/' + f);
const rss = '<?xml version="1.0"?><rss><channel><item><title><![CDATA[AI &amp; készlet - Portfolio]]></title><link>https://news.google.com/rss/articles/CBM1</link><pubDate>Tue, 08 Dec 2026 10:00:00 GMT</pubDate><source url="https://www.portfolio.hu">Portfolio</source></item><item><title>Második</title><link>https://news.google.com/rss/articles/CBM2</link><pubDate>Mon, 07 Dec 2026 09:00:00 GMT</pubDate><source url="https://agrarszektor.hu">Agrárszektor</source></item></channel></rss>';
const gd = JSON.stringify({ articles: [{ url: 'https://pelda.hu/a', title: 'Cikk', domain: 'pelda.hu', seendate: '20261208T120000Z' }] });
let urls = [];
let fail = false;
const env = makeEnv(files, (kind, url, opt) => {
  urls.push(url);
  const body = /news\.google/.test(url) ? rss : (fail ? 'Rate limit' : gd);
  return { getResponseCode: () => (/gdelt/.test(url) && fail ? 429 : 200), getContentText: () => body };
});
env.Utilities.sleep = () => {};
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };
ok(P('setup', null, { username: 'admin', display_name: 'A', password: 'jelszo123456', api_key: 'sk-ant-X' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
// nincs aktív sablon
env.probaForrasok();
assert.ok(env.sheets.proba.data.some(r => r[0] === 'hiba' && /Nincs aktív sablon/.test(r[6])));
const t = { nev: 'T', leiras: '', kapcsolat_a_temahoz: '', tempo: 'gyors', kereses_hu: ['AI készlet', 'keresletelőrejelzés', 'harmadik'], kereses_en: ['demand forecasting AI'], openalex: [], kizarasok: [] };
const tpl = ok(P('tplSave', A, { fields: { nev: 'X', terulet: 'a', tema: 'b', kulcsfogalmak: 'a,b,c', nyelvek: ['hu', 'en'] } })).items[0];
ok(P('tplSavePlan', A, { tpl_id: tpl.tpl_id, plan: { temakorok: [t, Object.assign({}, t, { nev: 'T2' }), Object.assign({}, t, { nev: 'T3' }), Object.assign({}, t, { nev: 'T4' })] } }));
urls = []; env.probaForrasok();
const d = env.sheets.proba.data;
const found = d.filter(r => r[0] === 'talalat');
// 3 témakör x (2 hu + 1 en) = 9 kifejezés, mindkét forrásból
assert.equal(urls.length, 18, 'lekérések');
assert.equal(found.length, 9 * (2 + 1));
assert.ok(urls.some(u => /when%3A7d/.test(u)) && urls.some(u => /timespan=7d/.test(u)) && urls.some(u => /sourcelang%3Ahungarian/.test(u)));
assert.ok(!urls.some(u => /query=%28/.test(u)), 'nincs zárójel a GDELT-lekérdezésben');
const g = found.find(r => r[1] === 'google_news');
assert.equal(g[6], 'AI & készlet - Portfolio'); assert.equal(g[8], 'www.portfolio.hu'); assert.match(g[9], /^2026-12-08 11:00/);
assert.equal(found.find(r => r[1] === 'gdelt')[9], '2026-12-08');
const sum = d.filter(r => r[0] === 'osszegzes');
assert.equal(sum.length, 1 + 18);
// hibás GDELT-válasz nem állítja meg a futást
fail = true; env.probaForrasok();
assert.ok(env.sheets.proba.data.some(r => r[0] === 'hiba' && r[1] === 'gdelt' && /HTTP 429/.test(r[6])));
assert.ok(env.sheets.proba.data.some(r => r[0] === 'talalat' && r[1] === 'google_news'));
console.log('proba OK');
