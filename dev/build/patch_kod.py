import sys
p = sys.argv[1]
s = open(p, encoding='utf-8').read()
def rep(a, b, cnt=1):
    global s
    n = s.count(a); assert n == cnt, (a[:120], n); s = s.replace(a, b)

rep(""" * Telepítés: Telepítés > Telepítések kezelése > ceruza > Új verzió (így az /exec cím nem változik).
 */""", """ * 1.4: Kutatói briefing (külön fájl: Kutatoi.gs).
 *
 * 1.5 újdonságai (saját kulcs és saját tér):
 *  - A felhasználói (hallgatói) fiók minden AI-hívást a SAJÁT kulcsával indít, a böngészőjéből. A kulcs ki sem lép
 *    a böngészőből: a szerver összeállítja a kérést, a böngésző közvetlenül az Anthropic (és az OpenAlex) API-t hívja,
 *    a nyers választ visszaküldi, a szerver feldolgozza és tárolja (lásd: callClaudeRaw_, oaFetchAll_, doPost).
 *  - A szerveren tárolt (admin) kulcsot csak admin munkamenet használhatja. Hallgatói munkamenetben a szerver
 *    semmilyen kulccsal nem hív külső API-t.
 *  - Saját tér: mindenki a saját indításait látja (események, gyűjtési körök, briefingek, mélyfúrások, kutatói briefingek).
 *    Az admin nézetválasztóval dönti el, kinek a tételeit látja; a saját kész eredményeit megoszthatja hallgatókkal
 *    (shares lap). Hallgató nem oszthat meg.
 *
 * Telepítés: Telepítés > Telepítések kezelése > ceruza > Új verzió (így az /exec cím nem változik).
 */""")
rep("var APP_VERSION = '1.3';", "var APP_VERSION = '1.5';")
rep("""           'single_source', 'fulltext_ok', 'status', 'run_id', 'collected_by', 'collected_at', 'batch_id'],""",
    """           'single_source', 'fulltext_ok', 'status', 'run_id', 'collected_by', 'collected_at', 'batch_id', 'owner'],""")
rep("""  api_calls: ['ts', 'user', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'ok', 'ms', 'error'],""",
    """  api_calls: ['ts', 'user', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'ok', 'ms', 'error', 'key'],
  shares: ['share_id', 'ts', 'by', 'item_type', 'item_id', 'to_user', 'active'],""")
rep("""  if (m.adminOnly && sess.r !== 'admin') throw new Error('A(z) ' + m.name + ' modellt csak admin választhatja.');""",
    """  if (m.adminOnly && sess.r !== 'admin' && !delegated_()) throw new Error('A(z) ' + m.name + ' modellt csak admin választhatja.');""")
rep("""    var fn = ACTIONS[req.action];
    if (!fn) throw new Error('Ismeretlen művelet.');
    var data = fn(req.token, req.args || {});
    return json_({ ok: true, data: data });
  } catch (err) {
    return json_({ ok: false, error: String((err && err.message) || err).replace(/^(Error|Exception):\\s*/, '') });
  }""", """    var fn = ACTIONS[req.action];
    if (!fn) throw new Error('Ismeretlen művelet.');
    var args = req.args || {};
    // Saját kulcsos módban a böngésző a korábbi lépések külső válaszait visszaküldi (_r), a művelet ezekkel újrafut.
    REQ = { sess: null, resp: Array.isArray(args._r) ? args._r.slice(0, 12) : [], i: 0 };
    delete args._r;
    var data = fn(req.token, args);
    return json_({ ok: true, data: data });
  } catch (err) {
    if (err && err.__need) return json_({ ok: true, data: { __need: err.__need } });
    return json_({ ok: false, error: maskKeys_(String((err && err.message) || err).replace(/^(Error|Exception):\\s*/, '')) });
  }""")
rep("""  home: function (t) { return getHome_(t); },""", """  home: function (t, a) { return getHome_(t, a); },""")
rep("""  setEvent: function (t, a) { return setEventStatus_(t, a.event_id, a.status); },""",
    """  setEvent: function (t, a) { return setEventStatus_(t, a.event_id, a.status, a); },""")
rep("""  briefs: function (t) { return listBriefs_(t); },""", """  briefs: function (t, a) { return listBriefs_(t, a); },
  share: function (t, a) { return share_(t, a); },""")
rep("""  cache.put('sess_' + token, raw, SESSION_TTL_SEC);
  return JSON.parse(raw);
}""", """  cache.put('sess_' + token, raw, SESSION_TTL_SEC);
  var sess = JSON.parse(raw);
  REQ.sess = sess;
  return sess;
}""")
rep("""function getHome_(token) {
  var s = requireSession_(token);
  var ss = db_();
  ensureSchema_(ss);
  var cfg = config_(ss);
  var bi = batchInfo_(ss);
  var events = readTable_(ss, 'events').filter(function (x) { return x.status !== 'elvetett'; }).map(parseEvent_);
  events.forEach(function (e) { e.batch_id = bi.runMap[e.run_id] || e.batch_id; });""",
"""function getHome_(token, a) {
  var s = requireSession_(token);
  a = a || {};
  var ss = db_();
  ensureSchema_(ss);
  var cfg = config_(ss);
  var bi = batchInfo_(ss);
  var V = visibility_(ss, s, a.view);
  var events = readTable_(ss, 'events').filter(function (x) { return x.status !== 'elvetett'; }).map(parseEvent_);
  events.forEach(function (e) { e.batch_id = bi.runMap[e.run_id] || e.batch_id; });
  events = events.filter(function (e) { return V.event(e); });
  events.forEach(function (e) { e.shared = V.sharedEvent(e); });
  var batches = bi.list.filter(function (b) { return V.batch(b); });
  batches.forEach(function (b) { b.shared = s.r !== 'admin' && b.user !== s.u; });""")
rep("""    deepdiveDone: deepDoneMap_(ss),
    batches: bi.list,
    openalexReady: !!PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY'),
    events: events.slice(0, 600),""", """    deepdiveDone: deepDoneMap_(ss, V),
    batches: batches,
    openalexReady: s.r === 'admin' ? !!PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') : true,
    ownKey: s.r !== 'admin',
    view: V.view,
    people: s.r === 'admin' ? peopleList_(ss) : [],
    shares: s.r === 'admin' ? shareMap_(ss) : {},
    events: events.slice(0, 600),""")
rep("""    status: x.status, collected_at: x.collected_at, collected_by: x.collected_by, run_id: x.run_id, batch_id: x.batch_id || x.run_id
  };""", """    status: x.status, collected_at: x.collected_at, collected_by: x.collected_by, run_id: x.run_id, batch_id: x.batch_id || x.run_id,
    owner: String(x.owner || '')
  };""")
rep("""function setEventStatus_(token, eventId, status) {
  requireAdmin_(token);""", """function setEventStatus_(token, eventId, status, a) {
  var s = requireSession_(token);""")
rep("""    if (String(values[i][head.indexOf('event_id')]) === String(eventId)) {
      sh.getRange(i + 1, head.indexOf('status') + 1).setValue(status);
      return getHome_(token);
    }""", """    if (String(values[i][head.indexOf('event_id')]) === String(eventId)) {
      var oi = head.indexOf('owner');
      if (!isOwner_(s, oi >= 0 ? values[i][oi] : '')) throw new Error('Csak a saját eseményedet vetheted el.');
      sh.getRange(i + 1, head.indexOf('status') + 1).setValue(status);
      return getHome_(token, a);
    }""")
rep("""function gather_(token, args) {
  var s = requireAdmin_(token);""", """function gather_(token, args) {
  var s = requireSession_(token);""")
rep("""  var known = readTable_(ss, 'events').filter(function (x) { return String(x.published) >= shiftDate_(today, -45); });""",
    """  var known = readTable_(ss, 'events').filter(function (x) { return isOwner_(s, x.owner) && String(x.published) >= shiftDate_(today, -45); });""")
rep("""    var existing = {};
    readTable_(ss, 'events').forEach(function (x) { existing[normUrl_(x.url)] = true; });""",
    """    var existing = {};
    readTable_(ss, 'events').forEach(function (x) { if (isOwner_(s, x.owner)) existing[normUrl_(x.url)] = true; });""")
rep("""        status: 'aktiv', run_id: runId, collected_by: s.u, collected_at: nowStr_(), batch_id: batch
      };""", """        status: 'aktiv', run_id: runId, collected_by: s.u, collected_at: nowStr_(), batch_id: batch, owner: s.u
      };""")
rep("""function gatherOpenAlex_(token, args) {
  var s = requireAdmin_(token);""", """function gatherOpenAlex_(token, args) {
  var s = requireSession_(token);""")
rep("""  var oaKey = PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') || '';
  var t0 = Date.now(), cost = 0;""", """  var oaKey = oaKeyFor_();
  var t0 = Date.now(), cost = 0;""")
rep("""  var resps;
  try {
    resps = UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    // A hibaüzenet tartalmazhatja az URL-t a kulccsal együtt: a kulcsot kitakarjuk.
    var m = String((e && e.message) || e).replace(/api_key=[^&\\s]+/g, 'api_key=***');
    throw new Error('Az OpenAlex-lekérdezés nem indult el: ' + m.slice(0, 300));
  }
  var errors = [], cand = [], seenId = {};
  var known = {};
  readTable_(ss, 'events').forEach(function (x) { known[normUrl_(x.url)] = true; });""",
"""  var resps = oaFetchAll_(reqs);
  var errors = [], cand = [], seenId = {};
  var known = {};
  readTable_(ss, 'events').forEach(function (x) { if (isOwner_(s, x.owner)) known[normUrl_(x.url)] = true; });""")
rep("""    throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + (oaKey ? 'Ellenőrizd az OpenAlex API-kulcsot.' : 'Állíts be OpenAlex API-kulcsot az Admin fülön.'));""",
    """    throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + oaKeyHint_());""")
rep("""    readTable_(ss, 'events').forEach(function (x) { known[normUrl_(x.url)] = true; });
    picks.forEach(function (p) {""", """    readTable_(ss, 'events').forEach(function (x) { if (isOwner_(s, x.owner)) known[normUrl_(x.url)] = true; });
    picks.forEach(function (p) {""")
rep("""        single_source: false, fulltext_ok: false, status: 'aktiv', run_id: runId, collected_by: 'openalex', collected_at: nowStr_(), batch_id: batch
      });""", """        single_source: false, fulltext_ok: false, status: 'aktiv', run_id: runId, collected_by: 'openalex', collected_at: nowStr_(), batch_id: batch,
        owner: s.u
      });""")
rep("""  var runMap = batchInfo_(ss).runMap;
  var events = readTable_(ss, 'events').map(parseEvent_).map(function (x) { x.batch_id = runMap[x.run_id] || x.batch_id; return x; }).filter(function (x) {
    if (x.status === 'elvetett') return false;
    if (batch) { if (x.batch_id !== batch) return false; }""", """  var runMap = batchInfo_(ss).runMap;
  var V = visibility_(ss, s, args.view);
  var events = readTable_(ss, 'events').map(parseEvent_).map(function (x) { x.batch_id = runMap[x.run_id] || x.batch_id; return x; }).filter(function (x) {
    if (x.status === 'elvetett') return false;
    if (!V.event(x)) return false;
    if (batch) { if (x.batch_id !== batch) return false; }""")
rep("""function listBriefs_(token) {
  requireSession_(token);
  return readTable_(db_(), 'briefs').slice(-25).reverse().map(function (b) {
    var c = safeJson_(b.content_json, {});
    return { brief_id: b.brief_id, created_at: b.created_at, created_by: b.created_by, role: b.role, company: b.company,""",
"""function listBriefs_(token, a) {
  var s = requireSession_(token);
  var ss = db_();
  var V = visibility_(ss, s, (a || {}).view);
  return readTable_(ss, 'briefs').filter(function (b) { return V.item('briefing', b.brief_id, b.created_by); }).slice(-25).reverse().map(function (b) {
    var c = safeJson_(b.content_json, {});
    return { brief_id: b.brief_id, created_at: b.created_at, created_by: b.created_by, role: b.role, company: b.company,
             shared: s.r !== 'admin' && b.created_by !== s.u,""")
rep("""function deepEvent_(ss, id) {
  var row = readTable_(ss, 'events').filter(function (x) { return String(x.event_id) === String(id); })[0];
  if (!row || row.status === 'elvetett') throw new Error('Az esemény nem található.');
  return parseEvent_(row);
}""", """function deepEvent_(ss, id, V) {
  var row = readTable_(ss, 'events').filter(function (x) { return String(x.event_id) === String(id); })[0];
  if (!row || row.status === 'elvetett') throw new Error('Az esemény nem található.');
  var ev = parseEvent_(row);
  if (V) {
    ev.batch_id = batchInfo_(ss).runMap[ev.run_id] || ev.batch_id;
    if (!V.event(ev)) throw new Error('Az esemény nem található.');
  }
  return ev;
}""")
rep("""/** Eseményenként és részenként a legutolsó tárolt eredmény. */
function deepLatest_(ss, eventId) {
  var out = {};
  readTable_(ss, 'deepdives').forEach(function (r) {
    if (String(r.event_id) !== String(eventId) || DD_PARTS.indexOf(r.part) < 0) return;""",
"""/** Eseményenként és részenként a legutolsó tárolt eredmény (V megadásakor csak a látható készítőké). */
function deepLatest_(ss, eventId, V) {
  var out = {};
  readTable_(ss, 'deepdives').forEach(function (r) {
    if (String(r.event_id) !== String(eventId) || DD_PARTS.indexOf(r.part) < 0) return;
    if (V && !V.item('melyfuras', r.event_id, r.created_by)) return;""")
rep("""function deepDoneMap_(ss) {
  var sh = ss.getSheetByName('deepdives');
  if (!sh || sh.getLastRow() < 2) return {};
  var vals = sh.getRange(2, 2, sh.getLastRow() - 1, 2).getValues();
  var out = {};
  vals.forEach(function (v) {
    var id = String(v[0]), p = String(v[1]);
    if (!id) return;""", """function deepDoneMap_(ss, V) {
  var sh = ss.getSheetByName('deepdives');
  if (!sh || sh.getLastRow() < 2) return {};
  var vals = sh.getRange(2, 2, sh.getLastRow() - 1, 4).getValues();
  var out = {};
  vals.forEach(function (v) {
    var id = String(v[0]), p = String(v[1]);
    if (!id) return;
    if (V && !V.item('melyfuras', id, String(v[3]))) return;""")
rep("""/** Hallgatói napi korlát: naponta ennyi különböző eseményre indíthat új mélyfúrást. Az admin korlátlan. */
function deepQuota_(ss, s, eventId) {
  if (s.r === 'admin') return { limit: null, used: 0, left: null, canStart: true };""",
"""/** 1.5-től mindenki a saját kulcsával (az admin a szerverkulccsal) fut, ezért nincs hallgatói napi korlát. */
function deepQuota_(ss, s, eventId) {
  return { limit: null, used: 0, left: null, canStart: true };""")
rep("""function deepCheckStart_(ss, s, eventId, refresh) {
  if (refresh && s.r !== 'admin') throw new Error('Újragenerálni csak admin tud.');""",
    """function deepCheckStart_(ss, s, eventId, refresh) {""")
rep("""  var ev = deepEvent_(ss, a.event_id);
  return { event_id: ev.event_id, parts: deepResolve_(ss, deepLatest_(ss, ev.event_id)), quota: deepQuota_(ss, s, ev.event_id),""",
    """  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  return { event_id: ev.event_id, parts: deepResolve_(ss, deepLatest_(ss, ev.event_id, V)), quota: deepQuota_(ss, s, ev.event_id),""")
rep("""  var ev = deepEvent_(ss, a.event_id);
  if (!a.refresh) {
    var lt = deepLatest_(ss, ev.event_id);""", """  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  if (!a.refresh) {
    var lt = deepLatest_(ss, ev.event_id, V);""")
rep("""  var ev = deepEvent_(ss, a.event_id);
  if (!a.refresh) {
    var have = deepResolve_(ss, deepLatest_(ss, ev.event_id)).elemzes;""", """  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  if (!a.refresh) {
    var have = deepResolve_(ss, deepLatest_(ss, ev.event_id, V)).elemzes;""")
rep("""  var others = readTable_(ss, 'events').filter(function (x) { return x.status !== 'elvetett' && String(x.event_id) !== String(ev.event_id); })""",
    """  var runMapDA = batchInfo_(ss).runMap;
  var others = readTable_(ss, 'events').filter(function (x) {
    if (x.status === 'elvetett' || String(x.event_id) === String(ev.event_id)) return false;
    var pe = parseEvent_(x); pe.batch_id = runMapDA[pe.run_id] || pe.batch_id;
    return V.event(pe);
  })""")
rep("""  var ev = deepEvent_(ss, a.event_id);
  var latest = deepLatest_(ss, ev.event_id);""", """  var V = visibility_(ss, s, a.view);
  var ev = deepEvent_(ss, a.event_id, V);
  var latest = deepLatest_(ss, ev.event_id, V);""")
rep("""  var oaKey = PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') || '';
  var today = todayStr_();""", """  var oaKey = oaKeyFor_();
  var today = todayStr_();""")
rep("""  var resps;
  try {
    resps = UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    throw new Error('Az OpenAlex-lekérdezés nem indult el: ' + String((e && e.message) || e).replace(/api_key=[^&\\s]+/g, 'api_key=***').slice(0, 300));
  }
  var errors = [], cand = [], seenId = {};
  resps.forEach(function (r, i) {""", """  var resps = oaFetchAll_(reqs);
  var errors = [], cand = [], seenId = {};
  resps.forEach(function (r, i) {""")
rep("""  if (errors.length === resps.length) throw new Error('Az OpenAlex nem adott választ (' + errors[0] + ').');
  cand = cand.slice(0, 30);""", """  if (errors.length === resps.length) throw new Error('Az OpenAlex nem adott választ (' + errors[0] + '). ' + oaKeyHint_());
  cand = cand.slice(0, 30);""")
rep("""           cols: ['ts', 'user', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'ok', 'ms', 'error'],""",
    """           cols: ['ts', 'user', 'key', 'purpose', 'model', 'input_tokens', 'output_tokens', 'cost_usd', 'ok', 'ms', 'error'],""")
rep("""  calls: { sheet: 'api_calls', ts: 'ts', facets: ['user', 'purpose', 'model'],""",
    """  calls: { sheet: 'api_calls', ts: 'ts', facets: ['user', 'key', 'purpose', 'model'],""")
rep("""  if (/^claude-opus-5/.test(model)) payload.max_tokens = Math.max(Number(payload.max_tokens || 0), 16000);
  var cap = Number(cfg.DAILY_CAP_USD || 10);""", """  if (/^claude-opus-5/.test(model)) payload.max_tokens = Math.max(Number(payload.max_tokens || 0), 16000);
  // Nem admin munkamenet: a hívást a böngésző indítja a saját kulcsával. A szerverkulcs ide nem kerülhet.
  if (delegated_()) return claudeDelegated_(ss, cfg, user, purpose, payload);
  if (!REQ.sess || REQ.sess.r !== 'admin') throw new Error('A szerveren tárolt API-kulcsot csak admin munkamenet használhatja.');
  var cap = Number(cfg.DAILY_CAP_USD || 10);""")
rep("""    logCall_(ss, user, purpose, model, 0, 0, 0, false, ms, msg);
    throw new Error('A Claude API hívás nem sikerült: ' + msg);""", """    logCall_(ss, user, purpose, model, 0, 0, 0, false, ms, msg, 'szerver');
    throw new Error('A Claude API hívás nem sikerült: ' + msg);""")
EXTRA = open('/home/claude/build/v15_extra.js', encoding='utf-8').read()
rep("""  logCall_(ss, user, purpose, model, inTok, outTok, cost, true, ms,
           (body.stop_reason && body.stop_reason !== 'end_turn' ? body.stop_reason : '') + (searches ? ' keresés:' + searches : ''));
  var text = (body.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
  return { text: text, ms: ms, cost: cost, stop: body.stop_reason, body: body };
}""", """  logCall_(ss, user, purpose, model, inTok, outTok, cost, true, ms,
           (body.stop_reason && body.stop_reason !== 'end_turn' ? body.stop_reason : '') + (searches ? ' keresés:' + searches : ''), 'szerver');
  var text = (body.content || []).filter(function (c) { return c.type === 'text'; }).map(function (c) { return c.text; }).join('');
  return { text: text, ms: ms, cost: cost, stop: body.stop_reason, body: body };
}
""" + EXTRA)
rep("""function logCall_(ss, user, purpose, model, inTok, outTok, cost, ok, ms, error) {
  appendRow_(ss, 'api_calls', { ts: nowStr_(), user: user, purpose: purpose, model: model,
    input_tokens: inTok, output_tokens: outTok, cost_usd: cost, ok: ok, ms: ms, error: error || '' });
}""", """function logCall_(ss, user, purpose, model, inTok, outTok, cost, ok, ms, error, keyOwner) {
  appendRow_(ss, 'api_calls', { ts: nowStr_(), user: user, purpose: purpose, model: model,
    input_tokens: inTok, output_tokens: outTok, cost_usd: cost, ok: ok, ms: ms, error: error || '', key: keyOwner || 'szerver' });
}""")
rep("""function costToday_(ss) {
  var today = todayStr_();
  return Math.round(readTable_(ss, 'api_calls').reduce(function (sum, c) {
    return String(c.ts).slice(0, 10) === today ? sum + Number(c.cost_usd || 0) : sum;
  }, 0) * 1e4) / 1e4;
}""", """/** A napi keret csak a szerverkulcs (admin) költségét számolja; a saját kulcsos hívások a felhasználót terhelik. */
function costToday_(ss) {
  var today = todayStr_();
  return Math.round(readTable_(ss, 'api_calls').reduce(function (sum, c) {
    return String(c.ts).slice(0, 10) === today && c.key !== 'sajat' ? sum + Number(c.cost_usd || 0) : sum;
  }, 0) * 1e4) / 1e4;
}""")
rep("""  if (type === 'melyfuras' || type === 'forditas') {
    var dd = deepLatest_(ss, id);""", """  if (type === 'melyfuras' || type === 'forditas') {
    var dd = deepLatest_(ss, id, REQ.sess ? visibility_(ss, REQ.sess, '') : null);""")
open(p, 'w', encoding='utf-8').write(s)
print('kod patched')
