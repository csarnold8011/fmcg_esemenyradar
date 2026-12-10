// Tesztszerver: a szimulált Apps Script háttér és egy hamis Anthropic-végpont.
const http = require('http');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || require('path').resolve(__dirname, '../src');
let serverCalls = 0, browserClaude = 0, keysSeen = [], oaServer = 0, oaBrowser = [];
function topic(n, extra) {
  return Object.assign({ nev: 'Témakör ' + n, leiras: 'Ide tartozik a(z) ' + n + '. terület.', kapcsolat_a_temahoz: 'Közvetlenül érinti az árazási kérdést.', tempo: n % 2 ? 'gyors' : 'lassu',
    kereses_hu: ['saját márka árak ' + n, 'árrés szabályozás ' + n], kereses_en: ['private label prices ' + n], openalex: ['private label pricing'], kizarasok: ['webáruház'] }, extra || {});
}
function claudeBody(p) {
  const sys = String(p.system || '');
  let obj;
  if (/Gyakorló vezetőket segítesz/.test(sys)) obj = { temakorok: [1, 2, 3, 4, 5, 6].map(n => topic(n)), megjegyzes: 'A terv a gyorsan és lassan változó témákat egyensúlyozza.' };
  else if (/egyik témakörét dolgozod át/.test(sys)) obj = { temakor: topic(9, { nev: 'Uniós árszabályozás' }) };
  else if (/Kutatási forráskereső és hírszerkesztő vagy/.test(sys)) {
    const day = n => new Date(Date.now() + 3600e3 - n * 86400e3).toISOString().slice(0, 10);
    const hit = (i, o) => Object.assign({ cim: 'Hír ' + i, url: 'https://pelda.hu/hir' + i, forras_nev: 'Példa Hírek', datum: day(i), tipus: 'hirek', nyelv: 'hu',
      osszefoglalo: 'Összefoglaló ' + i, miert_fontos: 'Fontos a doktori témához ' + i, relevancia: 4, relevancia_indok: 'indok', tovabbi_forrasok: [] }, o || {});
    const urls = []; for (let i = 1; i <= 12; i++) urls.push({ type: 'web_search_result', url: 'https://pelda.hu/hir' + i, title: 't' });
    obj = { talalatok: [hit(1, { relevancia: 5 }), hit(2), hit(3, { datum: '', relevancia: 3 }), hit(4, { relevancia: 1 }), hit(5, { url: 'https://nincs.hu/x' })], megjegyzes: 'Teszt.' };
    return { content: [{ type: 'web_search_tool_result', tool_use_id: 'x', content: urls }, { type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn',
      usage: { input_tokens: 3000, output_tokens: 1500, server_tool_use: { web_search_requests: 4 } } };
  }
  else if (/Kizárólag a megadott cikkszövegből dolgozol/.test(sys)) {
    obj = { megtalalt: true, cim_hu: 'Fordított cím', osszefoglalo: 'Magyar összefoglaló a szövegből.', miert_fontos: 'Mély indok', relevancia: 5, relevancia_indok: 'Közvetlen', datum: '', megjegyzes: '' };
  }
  else if (/Kutatási hírszerkesztő vagy/.test(sys)) {
    return { content: [{ type: 'web_search_tool_result', tool_use_id: 'x', content: [{ type: 'web_search_result', url: 'https://eredeti.example/cikk', title: 't' }] },
      { type: 'text', text: JSON.stringify({ megtalalt: true, url: 'https://eredeti.example/cikk', cim_hu: 'Fordított cím', osszefoglalo: 'Magyar összefoglaló a cikkről.', miert_fontos: 'Mély indok', relevancia: 5, relevancia_indok: 'Közvetlen', datum: '', megjegyzes: '' }) }],
      stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 600 } };
  }
  else if (/Kutatási hírszűrő vagy/.test(sys)) {
    const u = String((p.messages[0] || {}).content || '');
    const ids = [...u.matchAll(/^(F\d+_\d+) \|/gm)].map(m => m[1]);
    obj = { ertekelesek: ids.map((id, i) => ({ id, cim_hu: i === 0 ? 'Magyar cím a találathoz' : '', relevancia: i === 0 ? 5 : 3, indok: 'Cím alapján releváns', miert_fontos: i === 0 ? 'Fontos a témához' : '' })), megjegyzes: '' };
  }
  else if (/Kutatási szakirodalom-szűrő vagy/.test(sys)) {
    const u = String((p.messages[0] || {}).content || '');
    const ids = [...u.matchAll(/^\[(S\d+)\] Cím:/gm)].map(m => m[1]);
    obj = { ertekelesek: ids.map((id, i) => {
      const noAbs = new RegExp('\\[' + id + '\\] Cím:[^\\n]*\\n[^\\n]*\\nAbsztrakt: NINCS ABSZTRAKT').test(u);
      return { id, cim_hu: 'Magyar cím ' + i, relevancia: noAbs ? 4 : (i % 5) + 1, indok: 'az absztrakt alapján', osszefoglalo: 'Összefoglaló a cikkről ' + i, miert_fontos: 'Fontos a témához ' + i,
        kutatasi_cel: 'A cikk célja ' + i, kutatasi_kerdesek: i % 2 ? [] : ['Mennyire árérzékeny a vásárló?', 'Hat-e a promóció?'], minta: i % 2 ? '' : '1200 termék', foldrajzi_scope: 'Magyarország',
        adat_modszertan: 'Heti eladási adatok, gradiens boosting', fobb_megallapitasok: '8 százalékos javulás', nem_derul_ki: [] };
    }), megjegyzes: '' };
  }
  else obj = 'rendben';
  return { content: [{ type: 'text', text: typeof obj === 'string' ? obj : JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 1200, output_tokens: 800 } };
}
function rss() {
  const it = (t, s, d, h, n) => '<item><title>' + t + ' - ' + s + '</title><link>https://news.google.com/rss/articles/' + n + '</link><pubDate>' + new Date(Date.now() - h * 3600e3).toUTCString() + '</pubDate><source url="https://www.' + d + '">' + s + '</source></item>';
  return '<rss><channel>' + it('Saját márka árak emelkednek', 'Portfolio', 'portfolio.hu', 3, 'x1') + it('Private label prices rise in Europe', 'Retail Wire', 'retailwire.com', 6, 'x2') +
    it('Webáruház akció saját márka', 'Shop', 'shop.hu', 7, 'x3') + '</channel></rss>';
}
function bing() {
  const it = (t, s, url, h, d) => '<item><title>' + t + '</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=T&amp;url=' + encodeURIComponent(url) + '&amp;c=1</link><description>' + d + '</description><pubDate>' + new Date(Date.now() - h * 3600e3).toUTCString() + '</pubDate><News:Source>' + s + '</News:Source></item>';
  return '<rss xmlns:News="https://www.bing.com/news/search"><channel>' + it('Saját márka árak a boltokban', 'Bing Hírek Kft', 'https://news.example/a1', 2, 'Kivonat az első cikkhez.') + it('Private label prices rise in Europe', 'Retail Wire', 'https://www.retailwire.com/x', 6, 'Duplikátum.') + '</channel></rss>';
}
const inv = t => { const o = {}; t.split(' ').forEach((w, i) => { (o[w] = o[w] || []).push(i); }); return o; };
function oaMock(url) {
  const u = new URL(url), q = u.searchParams.get('search') || '', per = Number(u.searchParams.get('per_page')) || 25;
  oaBrowser.push({ q, key: u.searchParams.get('api_key'), filter: u.searchParams.get('filter'), per });
  const base = q === 'private label pricing' ? 1 : (q === 'consumer price sensitivity' ? 20 : 40);
  const res = Array.from({ length: 12 }, (_, i) => {
    const n = base + i, noAbs = i === 3;
    return { id: 'https://openalex.org/W' + n, doi: 'https://doi.org/10.5555/p' + n, display_name: 'Private label price study ' + n + ' (' + q + ')', publication_year: 2025 - (i % 3), publication_date: '2025-0' + (i % 9 + 1) + '-10',
      type: 'article', cited_by_count: 40 - i, language: 'en', open_access: { is_oa: i % 2 === 0, oa_url: i % 2 === 0 ? 'https://oa.example/' + n : null }, best_oa_location: null,
      primary_location: { source: { display_name: 'Journal of Retailing' }, landing_page_url: 'https://j.example/' + n },
      authorships: [{ author: { display_name: 'Kovács Anna' } }, { author: { display_name: 'John Smith' } }],
      abstract_inverted_index: noAbs ? null : inv('We study private label pricing and consumer price sensitivity using weekly scanner data from three Hungarian retail chains during the inflation period.') };
  });
  return { status: 200, text: JSON.stringify({ results: res.slice(0, per) }) };
}
const ARTICLE = '<html><article>' + Array.from({ length: 8 }, (_, i) => '<p>Ez a(z) ' + i + '. bekezdés a cikkből, elég hosszú ahhoz, hogy a szövegkinyerő megtartsa a tartalmat.</p>').join('') + '</article></html>';
const env = makeEnv(['Kod.gs', 'Kutatoi.gs', 'Sablon.gs', 'Hirek.gs', 'Feed.gs', 'Sci.gs'].map(f => SRC + '/' + f), (kind, url, opt) => {
  if (/api\.openalex\.org/.test(url)) { oaServer++; const r = oaMock(url); return { getResponseCode: () => r.status, getContentText: () => r.text }; }
  if (/bing\.com\/news\/search/.test(url)) return { getResponseCode: () => 200, getContentText: () => bing() };
  if (/news\.example|retailwire\.com/.test(url)) return { getResponseCode: () => 200, getContentText: () => ARTICLE, getHeaders: () => ({ 'Content-Type': 'text/html' }) };
  if (/news\.google\.com\/rss/.test(url)) return { getResponseCode: () => 200, getContentText: () => rss() };
  serverCalls++; const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) };
});
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };
ok(P('setup', null, { username: 'admin', display_name: 'Csonka Arnold', password: 'jelszo123456', api_key: 'sk-ant-ADMIN' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
ok(P('addUser', A, { username: 'hal1', display_name: 'Kiss Anna', role: 'felhasznalo', password: 'jelszo123456' }));
http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    res.setHeader('content-type', 'application/json');
    if (req.url === '/api') { const j = JSON.parse(body || '{}'); return res.end(JSON.stringify(P(j.action, j.token, j.args))); }
    if (req.url === '/claude') { browserClaude++; keysSeen.push(req.headers['x-api-key']); return res.end(JSON.stringify(claudeBody(JSON.parse(body)))); }
    if (req.url.indexOf('/openalex') === 0) { const r = oaMock(decodeURIComponent(req.url.split('u=')[1])); res.statusCode = r.status; return res.end(r.text); }
    if (req.url === '/stats') return res.end(JSON.stringify({ serverCalls, browserClaude, keysSeen, oaServer, oaBrowser, apiBodiesHaveKey: false }));
    res.statusCode = 404; res.end('{}');
  });
}).listen(8787, () => console.log('ready'));
