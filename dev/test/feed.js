const assert = require('assert');
const { makeEnv } = require('./gas.js');
const SRC = process.env.SRC || '/home/claude/fmcg_esemenyradar/dev/src';
const files = ['Kod.gs', 'Kutatoi.gs', 'Sablon.gs', 'Hirek.gs', 'Feed.gs'].map(f => SRC + '/' + f);

const hoursAgo = h => new Date(Date.now() - h * 3600e3).toUTCString();
const esc = s => s.replace(/&/g, '&amp;');
function item(title, src, dom, h, n) {
  return '<item><title>' + esc(title) + ' - ' + src + '</title><link>https://news.google.com/rss/articles/' + n + '</link><pubDate>' + hoursAgo(h) + '</pubDate><source url="https://www.' + dom + '">' + src + '</source></item>';
}
let rssLog = [], bingLog = [], mode = 'normal';
const bingItem = (title, src, url, h, desc) => '<item><title>' + esc(title) + '</title><link>http://www.bing.com/news/apiclick.aspx?ref=FexRss&amp;aid=&amp;tid=T&amp;url=' + encodeURIComponent(url).replace(/%/g, '%') + '&amp;c=1&amp;mkt=en-us</link><description>' + esc(desc) + '</description><pubDate>' + hoursAgo(h) + '</pubDate><News:Source>' + src + '</News:Source></item>';
function bingFor(q) {
  bingLog.push(q);
  const items = [];
  if (/demand forecasting/.test(q)) {
    items.push(bingItem('Eagle Foods pilots AI demand forecasting model', 'LetsData', 'https://news.example/article1', 3, 'Eagle Foods &quot;pilots&quot; a model. Rövid kivonat.'));
    items.push(bingItem('AI demand forecasting at retailer cuts waste', 'Retail Wire', 'https://www.retailwire.com/a-1', 5, 'Ugyanaz a cikk, mint a Google-találat.'));
    items.push(bingItem('Paywalled piece on demand forecasting', 'Paywall Daily', 'https://paywall.example/x', 6, 'Fizetőfalas.'));
  }
  return '<?xml version="1.0"?><rss xmlns:News="https://www.bing.com/news/search"><channel>' + items.join('') + '</channel></rss>';
}
const longHtml = '<html><nav>menü menü menü menü menü menü menü menü</nav><article>' + Array.from({ length: 8 }, (_, i) => '<p>Ez a ' + i + '. bekezdés a cikkből, elég hosszú ahhoz, hogy a szövegkinyerő megtartsa, mert több mint negyven karakter.</p>').join('') + '<script>x()</script></article></html>';
function rssFor(q) {
  rssLog.push(q);
  if (mode === 'down') return null;
  const items = [];
  if (/demand forecasting/.test(q)) {
    items.push(item('AI demand forecasting at retailer cuts waste', 'Retail Wire', 'retailwire.com', 5, 'a1'));
    items.push(item('Demand forecasting gépi tanulás pilot', 'SC Digital', 'scdigital.com', 8, 'a2'));
    items.push(item('Üzemanyag árak és demand forecasting', 'Fuel News', 'fuelnews.com', 9, 'a3'));    // kizárás (üzemanyag)
    items.push(item('Régi demand forecasting cikk', 'Old Mag', 'oldmag.com', 24 * 20, 'a4'));         // ablakon kívül
  } else if (/many/.test(q)) {
    for (let i = 0; i < 50; i++) items.push(item('Sok találat ' + i + ' gépi tanulás', 'Forras' + i, 'forras' + i + '.com', i + 1, 'm' + i));
  } else if (/keresletelőrejelzés/.test(q) && q.split(/\s+/).length <= 5) {
    // csak a rövidített kifejezés ad találatot
    items.push(item('Keresletelőrejelzés a Tesco-nál', 'Portfolio', 'portfolio.hu', 4, 'h1'));
  }
  return '<?xml version="1.0"?><rss><channel>' + items.join('') + '</channel></rss>';
}
let serverCalls = 0, last = [], textCalls = [], deepTitles = [], deepUrl = 'https://eredeti.example/cikk1';
function claudeBody(p) {
  const sys = String(p.system || ''), u = String((p.messages[0] || {}).content || '');
  last.push({ sys, u, tools: p.tools, model: p.model });
  let obj;
  if (/Kutatásmódszertani tanácsadó vagy\. Gyakorló vezetőket/.test(sys)) {
    obj = { temakorok: [{ nev: 'Téma A', leiras: 'l', kapcsolat_a_temahoz: 'k', tempo: 'gyors',
      kereses_hu: ['keresletelőrejelzés bevezetés kiskereskedő gépi tanulás pilot'], kereses_en: ['AI demand forecasting', 'extra phrase'], openalex: ['x'], kizarasok: ['üzemanyag'] },
      { nev: 'Téma B', leiras: 'l', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['semmi sem jön ide'], kereses_en: ['nothing here'], openalex: ['y'], kizarasok: [] },
      { nev: 'Téma C', leiras: 'l', kapcsolat_a_temahoz: 'k', tempo: 'lassu', kereses_hu: ['másik ürestéma'], kereses_en: ['other empty'], openalex: ['z'], kizarasok: [] }], megjegyzes: '' };
  } else if (/Kutatási hírszűrő vagy/.test(sys)) {
    const ids = [...u.matchAll(/^(F\d+_\d+) \|/gm)].map(m => m[1]);
    obj = { ertekelesek: ids.map((id, i) => ({ id, cim_hu: i % 2 ? '' : 'Magyar cím ' + i, relevancia: (i % 5) + 1, indok: 'csak a cím alapján', miert_fontos: i % 5 > 1 ? 'fontos' : '' })).concat([{ id: 'NEMLÉTEZŐ', relevancia: 5, indok: 'x', miert_fontos: 'x' }]), megjegyzes: 'ok' };
  } else if (/Kizárólag a megadott cikkszövegből dolgozol/.test(sys)) {
    textCalls.push({ sys, u, tools: p.tools, model: p.model });
    obj = /NINCS/.test(u) ? { megtalalt: false, osszefoglalo: '', relevancia: 1 } : { megtalalt: true, cim_hu: 'Fordított cím szövegből', osszefoglalo: 'Magyar összefoglaló a szövegből.', miert_fontos: 'Fontos szöveg.', relevancia: 4, relevancia_indok: 'A szöveg alapján releváns.', datum: '' };
  } else if (/Kutatási hírszerkesztő vagy/.test(sys)) {
    const m = u.match(/Cím: (.*)/); deepTitles.push(m[1]);
    const good = !/NINCS/.test(m[1]);
    const obj2 = good ? { megtalalt: true, url: deepUrl, cim_hu: 'Fordított cím', osszefoglalo: 'Magyar összefoglaló.', miert_fontos: 'Fontos.', relevancia: 5, relevancia_indok: 'Közvetlen.', datum: '2026-12-09' }
      : { megtalalt: false, url: '', osszefoglalo: '', relevancia: 1 };
    return { content: [{ type: 'web_search_tool_result', tool_use_id: 'x', content: [{ type: 'web_search_result', url: 'https://eredeti.example/cikk1', title: 't' }] },
      { type: 'web_fetch_tool_result', tool_use_id: 'y', content: { type: 'web_fetch_result', url: 'https://eredeti.example/cikk1' } },
      { type: 'text', text: JSON.stringify(obj2) }], stop_reason: 'end_turn', usage: { input_tokens: 5000, output_tokens: 600 } };
  } else throw new Error('ismeretlen prompt: ' + sys.slice(0, 80));
  return { content: [{ type: 'text', text: JSON.stringify(obj) }], stop_reason: 'end_turn', usage: { input_tokens: 900, output_tokens: 500 } };
}
const env = makeEnv(files, (kind, url, opt) => {
  if (/bing\.com\/news\/search/.test(url)) {
    const q = decodeURIComponent(url.split('q=')[1].split('&')[0]);
    if (mode === 'down') return { getResponseCode: () => 503, getContentText: () => 'down' };
    const b = bingFor(q); return { getResponseCode: () => 200, getContentText: () => b };
  }
  if (/news\.example|retailwire\.com/.test(url)) return { getResponseCode: () => 200, getContentText: () => longHtml, getHeaders: () => ({ 'Content-Type': 'text/html; charset=utf-8' }) };
  if (/paywall\.example/.test(url)) return { getResponseCode: () => 403, getContentText: () => 'tiltva', getHeaders: () => ({}) };
  if (/news\.google\.com\/rss/.test(url)) {
    const q = decodeURIComponent(url.split('q=')[1].split('&')[0]);
    const body = rssFor(q);
    if (body === null) return { getResponseCode: () => 503, getContentText: () => 'down' };
    return { getResponseCode: () => 200, getContentText: () => body };
  }
  serverCalls++;
  const b = claudeBody(JSON.parse(opt.payload)); return { getResponseCode: () => 200, getContentText: () => JSON.stringify(b) };
});
const P = env.post, ok = r => { if (!r.ok) throw new Error(r.error); return r.data; };
function run(action, token, args) {
  const r = [];
  for (let k = 0; k < 10; k++) {
    const d = ok(P(action, token, Object.assign({}, args, { _r: r })));
    if (!d || !d.__need) return d;
    r.push({ kind: 'claude', status: 200, ms: 800, body: claudeBody(d.__need.payload) });
  }
  throw new Error('túl sok lépés');
}
ok(P('setup', null, { username: 'admin', display_name: 'A', password: 'jelszo123456', api_key: 'sk-ant-ADMIN' }));
const A = ok(P('login', null, { username: 'admin', password: 'jelszo123456' })).token;
ok(P('addUser', A, { username: 'hal1', display_name: 'H1', role: 'felhasznalo', password: 'jelszo123456' }));
ok(P('addUser', A, { username: 'hal2', display_name: 'H2', role: 'felhasznalo', password: 'jelszo123456' }));
const H1 = ok(P('login', null, { username: 'hal1', password: 'jelszo123456' })).token;
const H2 = ok(P('login', null, { username: 'hal2', password: 'jelszo123456' })).token;

// nincs aktív sablon
assert.match(P('feedCollect', H1, { days: 3 }).error, /Nincs aktív sablon/);
let m = ok(P('feedMeta', H1, {})); assert.equal(m.tpl, null); assert.equal(m.sched.enabled, false); assert.equal(m.defaultModel, 'claude-haiku-5-5');

const F = { nev: 'Dok', terulet: 'kiskereskedelem', szerep: 'kutató', tema: 'AI keresletelőrejelzés', kulcsfogalmak: 'gépi tanulás; keresletelőrejelzés; demand forecasting', nem_erdekli: 'e-sport', foldrajz: 'EU', nyelvek: ['hu', 'en'], forrasszam: 10 };
const tpl = ok(P('tplSave', H1, { fields: F })).items[0];
assert.match(P('feedCollect', H1, { days: 3 }).error, /nincs témakörterv/);
const plan = run('tplPlan', H1, { tpl_id: tpl.tpl_id });
const T = plan.tpl.plan.temakorok;

// --- első gyűjtés
let before = serverCalls;
let c = ok(P('feedCollect', H1, { days: 3 }));
assert.equal(serverCalls, before, 'a gyűjtés nem hív AI-t');
const a = c.topics.find(x => x.topic_id === T[0].id);
assert.equal(c.days, 3);
assert.ok(rssLog.some(q => /when:3d/.test(q)), 'időtáv a kérésben');
assert.equal(a.errors.length, 0);
assert.ok(a.excluded >= 1, 'üzemanyag kizárva'); assert.ok(a.outside >= 1, 'régi cikk az ablakon kívül');
assert.ok(rssLog.some(q => q === 'keresletelőrejelzés gépi tanulás pilot' || /^keresletelőrejelzés /.test(q) && q.split(/\s+/).length <= 4), 'rövidített második kör: ' + JSON.stringify(rssLog));
assert.ok(c.relaxed >= 1);
let L = ok(P('feedList', H1, {}));
const titles = L.items.map(x => x.title);
assert.ok(titles.includes('AI demand forecasting at retailer cuts waste'), 'a kiadó-utótag levágva');
assert.ok(titles.includes('Keresletelőrejelzés a Tesco-nál'), JSON.stringify(rssLog) + JSON.stringify(c.topics[0]) + JSON.stringify(T[0]));
assert.ok(!titles.some(t => /Üzemanyag|Régi/.test(t)));
const sc = Object.fromEntries(L.items.map(x => [x.title, x.score]));
assert.ok(sc['Demand forecasting gépi tanulás pilot'] > sc['AI demand forecasting at retailer cuts waste'] - 1, 'több kulcsfogalom, nagyobb pont');
assert.equal(L.items[0].source_name.length > 0, true);
assert.equal(L.items.every(x => x.ai_rel === 0 && x.status === 'aktiv'), true);
assert.equal(L.runs.length, 1); assert.equal(L.runs[0].trigger, 'kezi'); assert.equal(L.runs[0].detail.length, 3);

// --- a kerethatár és az ismétlés
const nBefore = L.total;
c = ok(P('feedCollect', H1, { days: 3 }));
assert.equal(c.totals.added, 0, 'minden már ismert'); assert.ok(c.totals.dup >= 3);
assert.equal(ok(P('feedList', H1, {})).total, nBefore);
// sok találat: a keret (40) érvényesül; a "many" találatok csak az első sablonos kifejezésre jönnek
ok(P('tplSavePlan', H1, { tpl_id: tpl.tpl_id, plan: { temakorok: [Object.assign({}, T[0], { kereses_hu: [], kereses_en: ['many'] }), T[1], T[2]] } }));
c = ok(P('feedCollect', H1, { days: 7, topic_ids: [T[0].id] }));
assert.equal(c.topics.length, 1); assert.equal(c.topics[0].added, 40); assert.equal(c.topics[0].capped, 10);
assert.equal(ok(P('feedList', H1, {})).items.filter(x => /^Sok találat/.test(x.title)).length, 40);

// --- hiba: a gyűjtés nem áll meg, a hiba a jelentésben van
mode = 'down';
c = ok(P('feedCollect', H1, { days: 3, topic_ids: [T[1].id] }));
assert.equal(c.topics[0].errors.length >= 1, true); assert.match(c.topics[0].errors[0], /HTTP 503/);
mode = 'normal';
assert.match(P('feedCollect', H1, { days: 3, topic_ids: ['nincs'] }).error, /Nincs bekapcsolt/);

// --- elvetés, láthatóság
L = ok(P('feedList', H1, {}));
const one = L.items[0];
ok(P('feedSet', H1, { feed_id: one.feed_id, status: 'elvetett' }));
assert.equal(ok(P('feedList', H1, {})).items.find(x => x.feed_id === one.feed_id).status, 'elvetett');
assert.match(P('feedSet', H2, { feed_id: one.feed_id, status: 'aktiv' }).error, /nem található/);
ok(P('feedSet', H1, { feed_id: one.feed_id, status: 'aktiv' }));
assert.equal(ok(P('feedList', H2, {})).items.length, 0);
assert.equal(ok(P('feedList', A, { view: 'u:hal1' })).readonly, true);

// --- AI-rangsorolás
const pv = ok(P('feedPreview', H1, { topic_id: T[0].id, limit: 5 }));
assert.equal(pv.candidates, 5); assert.ok(pv.waiting > 5);
assert.equal(pv.parts.map(p => p.id).join(','), 'szerep,kontextus,feladat,szabalyok,kizarasok,kimenet');
assert.match(pv.user, /Jelöltek \(azonosító \| cím \| kiadó \| dátum\):\nF\d+_\d+ \|/);
assert.ok(!/\{\{/.test(pv.system + pv.user));
const calls0 = last.length;
const rk = run('feedRank', H1, { topic_id: T[0].id, limit: 5, model: 'claude-haiku-5-5' });
assert.equal(rk.ranked, 5); assert.equal(rk.requested, 5);
assert.equal(last[last.length - 1].tools, undefined, 'a rangsorolás nem használ webeszközt');
assert.equal(last[last.length - 1].model, 'claude-haiku-5-5');
assert.equal(rk.remaining, pv.waiting - 5);
L = ok(P('feedList', H1, {}));
assert.equal(L.items.filter(x => x.ai_rel > 0).length, 5);
assert.ok(L.items.filter(x => x.ai_rel > 0).every(x => x.ai_reason));
const rk2 = run('feedRank', H1, { topic_id: T[0].id, limit: 60 });
assert.equal(rk2.remaining, 0);
assert.equal(ok(P('feedList', H1, {})).items.filter(x => x.topic_id === T[0].id && x.ai_rel === 0).length, 0);
assert.equal(run('feedRank', H1, { topic_id: T[0].id }).ranked, 0, 'nincs mit értékelni');
assert.equal(serverCalls, before, 'a hallgató kulcsa nem a szerveren fut (csak a böngészőből)');

// --- magyar címfordítás az AI-válogatás után
const tr = ok(P('feedList', H1, {})).items.filter(x => x.ai_rel > 0);
assert.ok(tr.some(x => x.ai_title_hu.startsWith('Magyar cím')) && tr.some(x => x.ai_title_hu === ''));

// --- Bing forrás, ismétlődés, közvetlen link
const allI = ok(P('feedList', H1, {})).items;
const bingI = allI.filter(x => x.src === 'bing'), googleI = allI.filter(x => x.src === 'google');
assert.ok(bingI.length >= 2 && googleI.length > 0, 'mindkét forrás jelen van');
const dupT = allI.filter(x => x.title === 'AI demand forecasting at retailer cuts waste');
assert.equal(dupT.length, 1, 'a Google-Bing ismétlődés egyszer szerepel'); assert.equal(dupT[0].src, 'bing', 'az olvasható (közvetlen linkű) változat marad');
const eagle = allI.find(x => x.title.startsWith('Eagle Foods'));
assert.equal(eagle.url, 'https://news.example/article1'); assert.equal(eagle.domain, 'news.example'); assert.match(eagle.snippet, /"pilots" a model/); assert.equal(eagle.source_name, 'LetsData');
assert.ok(bingLog.some(q => q === 'AI demand forecasting'));
assert.ok(googleI.every(x => /news\.google\.com/.test(x.url)));

// --- cikk beolvasása (AI nélkül)
const pw = allI.find(x => x.title.startsWith('Paywalled'));
const callsBefore = last.length + textCalls.length;
const rd = ok(P('feedRead', H1, { feed_ids: [eagle.feed_id, pw.feed_id, googleI[0].feed_id] }));
assert.equal(last.length + textCalls.length, callsBefore, 'a beolvasás nem hív AI-t');
const rr = Object.fromEntries(rd.results.map(x => [x.feed_id, x]));
assert.equal(rr[eagle.feed_id].ok, true); assert.ok(rr[eagle.feed_id].chars > 400);
assert.equal(rr[pw.feed_id].ok, false); assert.match(rr[pw.feed_id].why, /HTTP 403/);
assert.equal(rr[googleI[0].feed_id].ok, false); assert.match(rr[googleI[0].feed_id].why, /Google/);
const rd2 = rd.items.find(x => x.feed_id === eagle.feed_id); assert.equal(rd2.text_ok, 'igen');
assert.equal(ok(P('feedList', H1, {})).items.find(x => x.feed_id === pw.feed_id).text_note, 'HTTP 403');
assert.equal(ok(P('feedRead', H2, { feed_ids: [eagle.feed_id] })).results.length, 0, 'más hallgató találatához nem fér hozzá');

// --- elolvasás: a beolvasott szövegből, webeszköz nélkül
assert.match(P('feedDeep', H1, { feed_id: pw.feed_id }).error, /nincs beolvasva/);
const dp = ok(P('feedDeepPreview', H1, { feed_id: eagle.feed_id }));
assert.equal(dp.mode, 'text'); assert.equal(dp.text_ready, true); assert.equal(dp.parts.map(p => p.id).join(','), 'szerep,kontextus,feladat,szabalyok,kizarasok,kimenet');
assert.match(dp.user, /A hírgyűjtő kivonata: Eagle Foods "pilots"/); assert.match(dp.user, /1\. bekezdés a cikkből/); assert.ok(!/\{\{/.test(dp.system + dp.user));
assert.equal(ok(P('feedDeepPreview', H1, { feed_id: pw.feed_id })).text_ready, false);
assert.match(ok(P('feedDeepPreview', H1, { feed_id: pw.feed_id })).user, /még nincs beolvasva/);
assert.match(P('feedDeepPreview', H2, { feed_id: eagle.feed_id }).error, /nem található/);
const dr = run('feedDeep', H1, { feed_id: eagle.feed_id });
assert.equal(dr.mode, 'text'); assert.equal(dr.found, true); assert.equal(textCalls.length, 1);
assert.equal(textCalls[0].tools, undefined, 'szöveges mód: nincs webeszköz'); assert.equal(textCalls[0].model, 'claude-haiku-5-5');
assert.equal(dr.item.deep_ok, 'igen'); assert.equal(dr.item.deep_url, 'https://news.example/article1'); assert.equal(dr.item.ai_title_hu, 'Fordított cím szövegből'); assert.equal(dr.item.ai_rel, 4); assert.equal(dr.item.deep_fulltext, true);
assert.equal(ok(P('feedList', H1, {})).items.find(x => x.feed_id === eagle.feed_id).deep_summary, 'Magyar összefoglaló a szövegből.');
assert.match(P('feedDeep', H2, { feed_id: eagle.feed_id }).error, /nem található/);

// --- mélyolvasás webkereséssel (Google-eredetű találat, drágább tartalék)
const g1 = googleI.find(x => x.topic_id === T[0].id);
const wd = run('feedDeep', H1, { feed_id: g1.feed_id, mode: 'web', model: 'claude-sonnet-5-5' });
assert.equal(wd.mode, 'web'); assert.equal(wd.found, true); assert.equal(wd.item.deep_url, 'https://eredeti.example/cikk1'); assert.equal(wd.item.deep_summary, 'Magyar összefoglaló.');
assert.deepEqual(last[last.length - 1].tools.map(t => t.name), ['web_search', 'web_fetch']);
assert.equal(ok(P('feedDeepPreview', H1, { feed_id: g1.feed_id, mode: 'web' })).mode, 'web');
const g2 = googleI.filter(x => x.topic_id === T[0].id && x.feed_id !== g1.feed_id)[0];
env.sheets.feed.getDataRange().getValues().forEach((row, i) => { if (i && row[0] === g2.feed_id) env.sheets.feed.getRange(i + 1, 6).setValue('NINCS ilyen cikk'); });
const nf = run('feedDeep', H1, { feed_id: g2.feed_id, mode: 'web' });
assert.equal(nf.found, false); assert.equal(nf.item.deep_ok, 'nem'); assert.match(nf.why, /nem sikerült/);
deepUrl = 'https://kitalalt.example/x';
const g3 = googleI.filter(x => x.topic_id === T[0].id && x.feed_id !== g1.feed_id && x.feed_id !== g2.feed_id)[0];
const fk = run('feedDeep', H1, { feed_id: g3.feed_id, mode: 'web' });
assert.equal(fk.found, false); assert.match(fk.why, /nem szerepelt/); deepUrl = 'https://eredeti.example/cikk1';
assert.ok(ok(P('prompts', A)).prompts.some(p => p.key === 'feed_deep') && ok(P('prompts', A)).prompts.some(p => p.key === 'feed_read'));

// --- időzítés
assert.equal(ok(P('feedSchedSet', H1, { enabled: true, freq: 'naponta', hour: 7, days: 2 })).sched.enabled, true);
assert.equal(ok(P('feedSchedSet', H1, { enabled: true, freq: 'hetente', weekday: 3, hour: 8, days: 99 })).sched.days, 30, 'felső korlát');
const sd = ok(P('feedMeta', H1, {})).sched; assert.equal(sd.freq, 'hetente'); assert.equal(sd.weekday, 3); assert.equal(sd.hour, 8);
const nRuns = () => ok(P('feedList', H1, {})).runs.length;
let r0 = nRuns();
env.feedNow_ = () => ({ date: '2099-01-05', hour: 7, weekday: 3 }); env.feedTick_();
assert.equal(nRuns(), r0, 'korai az óra (8 előtt)');
env.feedNow_ = () => ({ date: '2099-01-05', hour: 8, weekday: 2 }); env.feedTick_();
assert.equal(nRuns(), r0, 'nem szerdai nap');
env.feedNow_ = () => ({ date: '2099-01-06', hour: 9, weekday: 3 }); env.feedTick_();
assert.equal(nRuns(), r0 + 1, 'esedékes: gyűjtött');
assert.equal(ok(P('feedList', H1, {})).runs[0].trigger, 'auto'); assert.equal(ok(P('feedList', H1, {})).runs[0].days, 30);
env.feedTick_(); assert.ok(true);
assert.ok(ok(P('feedMeta', H1, {})).last_tick);
ok(P('feedSchedSet', H1, { enabled: false, freq: 'naponta', hour: 7, days: 2 }));
r0 = nRuns(); env.feedTick_(); assert.equal(nRuns(), r0, 'kikapcsolva nem fut');
// a tick akkor is továbblép, ha nincs aktív sablon
ok(P('feedSchedSet', H2, { enabled: true, freq: 'naponta', hour: 0, days: 1 }));
env.feedTick_(); // nincs aktív sablonja: csak átlép
assert.equal(ok(P('feedMeta', H2, {})).sched.last_run.slice(0, 4) > '', true);

// --- az időzítő telepítése (a szerkesztőből)
let created = [], deleted = 0; env.Logger = { log() {} };
env.ScriptApp = { getProjectTriggers: () => [{ getHandlerFunction: () => 'feedTick_' }, { getHandlerFunction: () => 'masik' }], deleteTrigger: () => { deleted++; },
  newTrigger: fn => ({ timeBased: () => ({ everyHours: n => ({ create: () => created.push([fn, n]) }) }) }) };
env.feedInstallTrigger();
assert.deepEqual(created, [['feedTick_', 1]]); assert.equal(deleted, 1);

// --- prompt a Promptok fülön
assert.ok(ok(P('prompts', A)).prompts.some(p => p.key === 'feed_rank'));
// --- frissítés: ha a lapok hiányoznak, a verzióemelés újra létrehozza őket
delete env.sheets.feed; delete env.sheets.feedruns; delete env.sheets.feedsched; env.props.SCHEMA_VER = '2.0-dev-4';
assert.equal(ok(P('feedList', H1, {})).total, 0);
assert.ok(env.sheets.feed && env.sheets.feedruns && env.sheets.feedsched); assert.equal(env.props.SCHEMA_VER, '2.0-dev-5');
console.log('feed tests OK; szerverhívások:', serverCalls);
