/**
 * IDEIGLENES próba (Proba2.gs): működik-e az Apps Scriptből a Google Hírek linkjének AI nélküli feloldása és a cikk szövegének letöltése?
 * Futtatás: válaszd ki a probaCikk függvényt, Futtatás. Eredmény: a `proba2` lap az első fülön. Nem módosít más adatot, nem használ AI-t.
 * A feloldás a Google Hírek saját (nem hivatalos) lekérdezését használja, ezért a próba azt is megmutatja, hogy ez most elérhető-e.
 */
var PROBA2_DARAB = 12;

function probaCikk() {
  var ss = db_();
  var rows = readTable_(ss, 'feed').filter(function (r) { return String(r.status) !== 'elvetett' && /news\.google\.com/.test(String(r.url)); });
  rows.sort(function (a, b) { return (Number(b.ai_rel) || 0) - (Number(a.ai_rel) || 0) || (String(a.published) < String(b.published) ? 1 : -1); });
  var picked = [], doms = {};
  rows.forEach(function (r) { if (picked.length < PROBA2_DARAB && !doms[r.domain]) { doms[r.domain] = true; picked.push(r); } });
  var out = [['feed_id', 'cím', 'domain', 'feloldott_url', 'feloldás_lépés', 'letöltés_http', 'szöveg_karakter', 'szöveg_eleje', 'megjegyzés']];
  picked.forEach(function (r) {
    var res = { id: r.feed_id, title: String(r.title).slice(0, 100), domain: r.domain, url: '', step: '', http: '', chars: 0, head: '', note: '' };
    try {
      var rs = probaFeloldas_(String(r.url));
      res.url = rs.url; res.step = rs.step;
      if (rs.url) {
        var page = probaLetoltes_(rs.url);
        res.http = page.code; res.note = page.note;
        if (page.html) {
          var txt = probaSzoveg_(page.html);
          res.chars = txt.length; res.head = txt.slice(0, 300);
          if (txt.length < 800) res.note = (res.note ? res.note + '; ' : '') + 'rövid szöveg (fizetőfal vagy tiltás lehet)';
        }
      }
    } catch (e) { res.note = 'Hiba: ' + String(e.message || e).slice(0, 200); }
    out.push([res.id, res.title, res.domain, res.url, res.step, res.http, res.chars, res.head, res.note]);
  });
  var sh = ss.getSheetByName('proba2');
  if (sh) sh.clear(); else sh = ss.insertSheet('proba2');
  sh.getRange(1, 1, out.length, out[0].length).setValues(out);
  ss.setActiveSheet(sh); ss.moveActiveSheet(1);
  Logger.log('Kész: ' + (out.length - 1) + ' cikk. Nézd meg a proba2 lapot.');
}

var PROBA2_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

/** A Google Hírek cikklinkjének feloldása az eredeti címre. Visszaad: {url, step}. */
function probaFeloldas_(link) {
  var m = link.match(/\/articles\/([^?\/]+)/);
  if (!m) return { url: '', step: 'nem cikklink' };
  var id = m[1];
  // 1. a régi formátum: az azonosító base64-ben tartalmazza az eredeti címet
  try {
    var dec = Utilities.newBlob(Utilities.base64DecodeWebSafe(id)).getDataAsString();
    if (dec.indexOf('AU_yqL') < 0) {
      var u = dec.match(/https?:\/\/[^\s"'<>\u0000-\u001f\u007f-￿]+/);
      if (u) return { url: u[0], step: 'base64' };
    }
  } catch (e) { /* tovább */ }
  // 2. az új formátum: a Google saját lekérdezésével
  var page = UrlFetchApp.fetch('https://news.google.com/articles/' + id + '?hl=en-US&gl=US&ceid=US:en', { muteHttpExceptions: true, headers: { 'User-Agent': PROBA2_UA } });
  var html = page.getContentText();
  var sg = (html.match(/data-n-a-sg="([^"]+)"/) || [])[1], ts = (html.match(/data-n-a-ts="([^"]+)"/) || [])[1];
  if (!sg || !ts) return { url: '', step: 'nem találtam aláírást az oldalon (HTTP ' + page.getResponseCode() + ')' };
  var inner = '["garturlreq",[["X","X",["X","X"],null,null,1,1,"US:en",null,1,null,null,null,null,null,0,1],"X","X",1,[1,1,1],1,1,null,0,0,null,0],"' + id + '",' + ts + ',"' + sg + '"]';
  var freq = JSON.stringify([[['Fbv4je', inner, null, 'generic']]]);
  var resp = UrlFetchApp.fetch('https://news.google.com/_/DotsSplashUi/data/batchexecute', {
    method: 'post', muteHttpExceptions: true, contentType: 'application/x-www-form-urlencoded;charset=UTF-8', headers: { 'User-Agent': PROBA2_UA },
    payload: 'f.req=' + encodeURIComponent(freq)
  });
  var body = resp.getContentText();
  if (resp.getResponseCode() !== 200) return { url: '', step: 'batchexecute HTTP ' + resp.getResponseCode() };
  try {
    var parsed = JSON.parse(body.split('\n\n')[1]);
    var url = JSON.parse(parsed[0][2])[1];
    return /^https?:\/\//.test(url) ? { url: url, step: 'batchexecute' } : { url: '', step: 'a válasz nem címet tartalmazott' };
  } catch (e) { return { url: '', step: 'a válasz nem értelmezhető: ' + String(e.message || e).slice(0, 80) }; }
}

function probaLetoltes_(url) {
  var r = UrlFetchApp.fetch(url, { muteHttpExceptions: true, followRedirects: true, headers: { 'User-Agent': PROBA2_UA, 'Accept-Language': 'hu,en;q=0.8', 'Accept': 'text/html,application/xhtml+xml' } });
  var code = r.getResponseCode();
  if (code !== 200) return { code: code, html: '', note: 'nem 200-as válasz' };
  var ct = String((r.getHeaders() || {})['Content-Type'] || '');
  if (ct && ct.toLowerCase().indexOf('html') < 0) return { code: code, html: '', note: 'nem HTML (' + ct.slice(0, 40) + ')' };
  return { code: code, html: r.getContentText(), note: '' };
}

/** Egyszerű szövegkinyerés: <article> vagy a bekezdések, a menü, script, stílus és lábrész nélkül. */
function probaSzoveg_(html) {
  var h = html.replace(/<(script|style|noscript|nav|header|footer|aside|form|svg|iframe)[\s\S]*?<\/\1>/gi, ' ');
  var art = h.match(/<article[\s\S]*?<\/article>/i);
  var scope = art ? art[0] : h;
  var paras = [], re = /<(p|h1|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi, m;
  while ((m = re.exec(scope))) {
    var t = m[2].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();
    if (t.length >= 40) paras.push(t);
  }
  return paras.join('\n');
}

/**
 * Bing Hírek RSS próba: az aktív sablon első 3 témakörének első keresőkifejezésére lekéri a Bing Híreket, kiolvassa az eredeti linket
 * (a Bing átirányító link url= paraméteréből, feloldás nélkül), és megpróbálja letölteni a cikket. Eredmény: `proba3` lap az első fülön.
 */
function probaBing() {
  var ss = db_();
  var row = readTable_(ss, 'templates').filter(function (r) { return tplBool_(r.active); })[0];
  if (!row) throw new Error('Nincs aktív sablon.');
  var plan = safeJson_(row.plan_json, { temakorok: [] });
  var out = [['témakör', 'kifejezés', 'bing_http', 'cím', 'kiadó', 'dátum', 'eredeti_url', 'kivonat_karakter', 'kivonat', 'letöltés_http', 'szöveg_karakter', 'szöveg_eleje', 'megjegyzés']];
  (plan.temakorok || []).slice(0, 3).forEach(function (t) {
    var q = (t.kereses_en || [])[0] || (t.kereses_hu || [])[0];
    if (!q) return;
    var resp = UrlFetchApp.fetch('https://www.bing.com/news/search?q=' + encodeURIComponent(q) + '&format=rss&setmkt=en-US&qft=interval%3d%228%22', { muteHttpExceptions: true, headers: { 'User-Agent': PROBA2_UA } });
    var code = resp.getResponseCode();
    if (code !== 200) { out.push([t.nev, q, code, '', '', '', '', '', '', '', '', '', 'a Bing nem 200-as választ adott']); return; }
    var xml = resp.getContentText(), items = [], re = /<item>([\s\S]*?)<\/item>/g, m;
    var tag = function (b, n) { var x = b.match(new RegExp('<' + n + '[^>]*>([\\s\\S]*?)</' + n + '>')); return x ? x[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim() : ''; };
    while ((m = re.exec(xml)) && items.length < 4) items.push(m[1]);
    if (!items.length) out.push([t.nev, q, code, '', '', '', '', '', '', '', '', '', '0 találat']);
    items.forEach(function (b) {
      var link = tag(b, 'link').replace(/&amp;/g, '&'), um = link.match(/[?&]url=([^&]+)/), orig = '';
      try { orig = um ? decodeURIComponent(um[1]) : ''; } catch (e) { orig = ''; }
      var desc = tag(b, 'description').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
      var rec = [t.nev, q, code, tag(b, 'title').replace(/&amp;/g, '&'), tag(b, 'News:Source'), tag(b, 'pubDate'), orig, desc.length, desc.slice(0, 250), '', 0, '', ''];
      if (!orig) rec[12] = 'az eredeti link nem olvasható ki a Bing linkjéből: ' + link.slice(0, 120);
      else {
        try {
          var pg = probaLetoltes_(orig); rec[9] = pg.code; rec[12] = pg.note;
          if (pg.html) { var txt = probaSzoveg_(pg.html); rec[10] = txt.length; rec[11] = txt.slice(0, 250); if (txt.length < 800) rec[12] = (rec[12] ? rec[12] + '; ' : '') + 'rövid szöveg (fizetőfal vagy tiltás lehet)'; }
        } catch (e) { rec[12] = 'Hiba: ' + String(e.message || e).slice(0, 150); }
      }
      out.push(rec);
    });
  });
  var sh = ss.getSheetByName('proba3');
  if (sh) sh.clear(); else sh = ss.insertSheet('proba3');
  sh.getRange(1, 1, out.length, out[0].length).setValues(out);
  ss.setActiveSheet(sh); ss.moveActiveSheet(1);
  Logger.log('Kész: ' + (out.length - 1) + ' sor. Nézd meg a proba3 lapot.');
}
