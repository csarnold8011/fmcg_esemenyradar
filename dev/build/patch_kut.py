import sys
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
def rep(a,b,cnt=1):
    global s
    n=s.count(a); assert n==cnt,(a[:100],n); s=s.replace(a,b)
rep("APP_VERSION = '1.4';", "/* Az APP_VERSION a Kód.gs-ben van (1.5-től). */")
rep(""" * A már elkészült mélyfúrások kutatási változói automatikusan bekerülnek a bemenetbe (ingyenes).
 */""", """ * A már elkészült mélyfúrások kutatási változói automatikusan bekerülnek a bemenetbe (ingyenes).
 *
 * 1.5: mindenki a saját terében dolgozik (visibility_), a hallgatói hívások a saját kulccsal, a böngészőből mennek
 * (a Kód.gs callClaudeRaw_ és oaFetchAll_ függvénye intézi). Lépést csak a briefing készítője indíthat.
 */""")
rep("""function rbQuota_(ss, s) {
  if (s.r === 'admin') return { limit: null, used: 0, left: null };""", """function rbQuota_(ss, s) {
  // 1.5-től mindenki a saját kulcsával fut (az admin a szerverkulccsal), ezért nincs hallgatói napi korlát.
  if (true) return { limit: null, used: 0, left: null };""")
rep("function rbEvents_(ss, f, cfg) {", "function rbEvents_(ss, f, cfg, V) {")
rep("""    if (x.status === 'elvetett') return false;
    if (batch) { if (x.batch_id !== batch) return false; }""", """    if (x.status === 'elvetett') return false;
    if (V && !V.event(x)) return false;
    if (batch) { if (x.batch_id !== batch) return false; }""")
rep("""    if (r.part !== 'elemzes' || mainSrc[String(r.event_id)] === undefined) return;""",
    """    if (r.part !== 'elemzes' || mainSrc[String(r.event_id)] === undefined) return;
    if (V && !V.item('melyfuras', r.event_id, r.created_by)) return;""")
rep("""function rbRead_(ss, id) {
  var row = readTable_(ss, 'rbriefs').filter(function (r) { return String(r.rb_id) === String(id); })[0];
  if (!row) throw new Error('A kutatói briefing nem található.');""", """function rbRead_(ss, id, V) {
  var row = readTable_(ss, 'rbriefs').filter(function (r) { return String(r.rb_id) === String(id); })[0];
  if (!row || (V && !V.item('kutatoi', row.rb_id, row.created_by))) throw new Error('A kutatói briefing nem található.');""")
rep("""function rbCheckOwner_(s, rb, refresh) {
  if (refresh && s.r !== 'admin') throw new Error('Újragenerálni csak admin tud.');
  if (s.r !== 'admin' && rb.created_by !== s.u) throw new Error('Ezt a lépést csak a briefing készítője vagy admin indíthatja.');
}""", """function rbCheckOwner_(s, rb, refresh) {
  if (rb.created_by !== s.u) throw new Error('Ezt a lépést csak a briefing készítője indíthatja (a saját kulcsával).');
}""")
rep("""  var ev = rbEvents_(ss, a.filter || {}, cfg);""", """  var ev = rbEvents_(ss, a.filter || {}, cfg, visibility_(ss, s, a.view));""")
rep("""  var rb = rbRead_(ss, a.rb_id);
  var idx = Math.round(Number(a.idx));""", """  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var idx = Math.round(Number(a.idx));""")
rep("""  var rb = rbRead_(ss, a.rb_id);
  var det = rbDetails_(ss, rb);
  if (!a.refresh && det.parts.irodalom)""", """  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var det = rbDetails_(ss, rb);
  if (!a.refresh && det.parts.irodalom)""")
rep("""  var rb = rbRead_(ss, a.rb_id);
  var det = rbDetails_(ss, rb);
  if (!a.refresh && det.parts.adat)""", """  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var det = rbDetails_(ss, rb);
  if (!a.refresh && det.parts.adat)""")
rep("""  var oaKey = PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') || '';
  var today = todayStr_();
  var years""", """  var oaKey = oaKeyFor_();
  var today = todayStr_();
  var years""")
rep("""  var resps;
  try {
    resps = UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    throw new Error('Az OpenAlex-lekérdezés nem indult el: ' + String((e && e.message) || e).replace(/api_key=[^&\\s]+/g, 'api_key=***').slice(0, 300));
  }
  var errors = [], cand = [], seenId = {};""", """  var resps = oaFetchAll_(reqs);
  var errors = [], cand = [], seenId = {};""")
rep("""  if (errors.length === resps.length) throw new Error('Az OpenAlex nem adott választ (' + errors[0] + ').');
  cand = cand.slice(0, 48);""", """  if (errors.length === resps.length) throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + oaKeyHint_());
  cand = cand.slice(0, 48);""")
rep("""  var rb = rbRead_(ss, a.rb_id);
  return { rb: rbSummary_(rb, rb.content), parts: rbParts_(ss, rb.rb_id), quota: rbQuota_(ss, s) };""",
"""  var rb = rbRead_(ss, a.rb_id, visibility_(ss, s, a.view));
  var out = rbSummary_(rb, rb.content);
  out.shared = s.r !== 'admin' && rb.created_by !== s.u;
  return { rb: out, parts: rbParts_(ss, rb.rb_id), quota: rbQuota_(ss, s) };""")
rep("""function rbList_(token) {
  requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);""", """function rbList_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var V = visibility_(ss, s, (a || {}).view);""")
rep("""  return readTable_(ss, 'rbriefs').slice(-30).reverse().map(function (r) {""",
    """  return readTable_(ss, 'rbriefs').filter(function (r) { return V.item('kutatoi', r.rb_id, r.created_by); }).slice(-30).reverse().map(function (r) {""")
rep("""    x.parts = done[r.rb_id] || {};
    return x;""", """    x.parts = done[r.rb_id] || {};
    x.shared = s.r !== 'admin' && r.created_by !== s.u;
    return x;""")
rep("ACTIONS.rbList = function (t) { return rbList_(t); };", "ACTIONS.rbList = function (t, a) { return rbList_(t, a); };")
open(p,'w',encoding='utf-8').write(s); print('kut patched')
