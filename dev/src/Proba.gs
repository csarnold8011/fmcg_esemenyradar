/**
 * Forráspróba (ideiglenes, bármikor törölhető fájl: Proba.gs)
 *
 * Kipróbálja, hogy a Google News RSS és a GDELT mennyi friss, használható találatot ad az aktív sablon témaköreire.
 * Nem használ AI-t és API-kulcsot, nem módosít semmit a meglévő lapokon: az eredményt egy `proba` nevű lapra írja.
 *
 * Futtatás: Apps Script szerkesztő, a függvénylistában `probaForrasok`, Futtatás. Kb. fél-egy percig tart.
 * Beállítások (a függvény elején): PROBA_NAPOK, PROBA_TEMAKOROK, PROBA_KERESES_TEMAKORONKENT.
 */

var PROBA_NAPOK = 7;
var PROBA_TEMAKOROK = 3;            // hány témakört próbáljon (a terv elejétől)
var PROBA_KERESES_TEMAKORONKENT = 2; // témakörönként ennyi magyar és ennyi angol kifejezés

function probaForrasok() {
  var ss = db_();
  var sh = ss.getSheetByName('proba') || ss.insertSheet('proba');
  sh.clear();
  var rows = [['sor_tipus', 'forras', 'temakor', 'kereses', 'nyelv', 'sorszam', 'cim', 'link', 'kiado_domain', 'megjelenes', 'megjegyzes']];
  var tpls = readTable_(ss, 'templates').filter(function (r) { return String(r.active).toUpperCase() === 'TRUE'; });
  if (!tpls.length) { rows.push(['hiba', '', '', '', '', '', 'Nincs aktív sablon', '', '', '', '']); probaWrite_(sh, rows); return; }
  var f = safeJson_(tpls[0].fields_json, {}), plan = safeJson_(tpls[0].plan_json, null);
  var topics = ((plan && plan.temakorok) || []).filter(function (t) { return !t.ki; }).slice(0, PROBA_TEMAKOROK);
  var langs = f.nyelvek && f.nyelvek.length ? f.nyelvek : ['hu', 'en'];
  var summary = [];
  topics.forEach(function (t) {
    var qs = [];
    if (langs.indexOf('hu') >= 0) (t.kereses_hu || []).slice(0, PROBA_KERESES_TEMAKORONKENT).forEach(function (q) { qs.push({ q: q, lang: 'hu' }); });
    if (langs.indexOf('en') >= 0) (t.kereses_en || []).slice(0, PROBA_KERESES_TEMAKORONKENT).forEach(function (q) { qs.push({ q: q, lang: 'en' }); });
    qs.forEach(function (x) {
      [['google_news', probaGoogleNews_], ['gdelt', probaGdelt_]].forEach(function (src) {
        var r;
        try { r = src[1](x.q, x.lang, PROBA_NAPOK); } catch (e) { r = { err: String(e).slice(0, 200), items: [], code: 0 }; }
        summary.push([src[0], t.nev, x.q, x.lang, r.items.length, r.code, r.err || '']);
        if (r.err) rows.push(['hiba', src[0], t.nev, x.q, x.lang, '', r.err, '', '', '', 'HTTP ' + r.code]);
        r.items.slice(0, 15).forEach(function (it, i) {
          rows.push(['talalat', src[0], t.nev, x.q, x.lang, i + 1, it.title, it.link, it.domain, it.date, '']);
        });
        if (src[0] === 'gdelt') Utilities.sleep(5500);   // a GDELT kérésenként legalább 5 másodpercet kér
      });
    });
  });
  rows.push(['', '', '', '', '', '', '', '', '', '', '']);
  rows.push(['osszegzes', 'forras', 'temakor', 'kereses', 'nyelv', 'talalat_db', 'http_kod', 'hiba', '', '', 'ablak: ' + PROBA_NAPOK + ' nap, ' + nowStr_()]);
  summary.forEach(function (s) { rows.push(['osszegzes', s[0], s[1], s[2], s[3], s[4], s[5], s[6], '', '', '']); });
  probaWrite_(sh, rows);
}

function probaWrite_(sh, rows) {
  var w = rows.reduce(function (m, r) { return Math.max(m, r.length); }, 0);
  rows = rows.map(function (r) { while (r.length < w) r.push(''); return r.map(function (c) { return String(c == null ? '' : c).slice(0, 500); }); });
  sh.getRange(1, 1, rows.length, w).setValues(rows);
  try { sh.getParent().setActiveSheet(sh); sh.getParent().moveActiveSheet(1); } catch (e) {}   // első fül: így az egész lap olvasható CSV-ként
}

function probaGoogleNews_(q, lang, days) {
  var loc = lang === 'hu' ? 'hl=hu&gl=HU&ceid=HU:hu' : 'hl=en-US&gl=US&ceid=US:en';
  var url = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:' + days + 'd') + '&' + loc;
  var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var code = resp.getResponseCode();
  if (code !== 200) return { items: [], code: code, err: 'HTTP ' + code };
  var xml = resp.getContentText();
  var items = [];
  var re = /<item>([\s\S]*?)<\/item>/g, m;
  while ((m = re.exec(xml))) {
    var b = m[1];
    var src = (b.match(/<source[^>]*url="([^"]+)"/) || [])[1] || '';
    items.push({ title: probaDecode_(probaTag_(b, 'title')), link: probaDecode_(probaTag_(b, 'link')), domain: src.replace(/^https?:\/\//, '').replace(/\/.*$/, ''),
      date: probaDate_(probaTag_(b, 'pubDate')) });
  }
  return { items: items, code: code };
}

function probaGdelt_(q, lang, days) {
  var langName = lang === 'hu' ? 'hungarian' : 'english';
  var query = q + ' sourcelang:' + langName;   // a GDELT zárójelet csak VAGY-kapcsolathoz fogad el, a szavak egyébként ÉS-kapcsolatban állnak
  var url = 'https://api.gdeltproject.org/api/v2/doc/doc?query=' + encodeURIComponent(query) + '&mode=ArtList&format=json&maxrecords=25&sort=datedesc&timespan=' + days + 'd';
  var resp = UrlFetchApp.fetch(url, { muteHttpExceptions: true });
  var code = resp.getResponseCode();
  var text = resp.getContentText();
  if (code !== 200) return { items: [], code: code, err: 'HTTP ' + code + ' ' + text.slice(0, 120) };
  var j;
  try { j = JSON.parse(text); } catch (e) { return { items: [], code: code, err: 'Nem JSON: ' + text.slice(0, 160) }; }
  return { code: code, items: (j.articles || []).map(function (a) {
    var d = String(a.seendate || '');   // 20261209T120000Z
    return { title: a.title || '', link: a.url || '', domain: a.domain || '', date: /^\d{8}T/.test(d) ? d.slice(0, 4) + '-' + d.slice(4, 6) + '-' + d.slice(6, 8) : d };
  }) };
}

function probaTag_(block, tag) {
  var m = block.match(new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>'));
  if (!m) return '';
  return m[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim();
}
function probaDecode_(s) {
  return String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
}
function probaDate_(s) {
  var d = new Date(s);
  return isNaN(d.getTime()) ? String(s || '') : Utilities.formatDate(d, 'Europe/Budapest', 'yyyy-MM-dd HH:mm');
}
