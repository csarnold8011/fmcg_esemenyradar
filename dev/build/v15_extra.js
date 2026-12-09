
/* =========================================================================
 * 1.5: saját kulcsos (delegált) hívások és láthatóság
 * ========================================================================= */

/** Kéréskörnyezet: a munkamenet és a böngésző által visszaküldött külső válaszok (doPost tölti fel). */
var REQ = { sess: null, resp: [], i: 0 };

/** Nem admin munkamenetben minden külső hívás a böngészőből, a felhasználó saját kulcsával megy. */
function delegated_() { return !!(REQ.sess && REQ.sess.r !== 'admin'); }

/**
 * Delegált Claude-hívás. Ha a soron következő lépés válasza még nincs meg, a művelet egy {__need} jelzéssel áll meg:
 * a böngésző lefuttatja a kérést a saját kulcsával, és a válasszal együtt újraindítja ugyanazt a műveletet.
 * A műveletek a külső hívásaik előtt nem írnak az adatbázisba, így az újrafuttatás biztonságos.
 */
function claudeDelegated_(ss, cfg, user, purpose, payload) {
  var i = REQ.i++;
  var r = REQ.resp[i];
  if (!r) throw { __need: { kind: 'claude', i: i, purpose: purpose, payload: payload } };
  if (r.kind !== 'claude') throw new Error('A lépések sorrendje nem egyezik. Indítsd újra a műveletet.');
  var body = r.body || {}, ms = Math.max(0, Math.round(Number(r.ms) || 0));
  if (Number(r.status) !== 200 || body.type === 'error') {
    var msg = maskKeys_(String((body.error && body.error.message) || r.error || ('HTTP ' + r.status))).slice(0, 300);
    logCall_(ss, user, purpose, payload.model, 0, 0, 0, false, ms, msg, 'sajat');
    throw new Error('A Claude API hívás nem sikerült (saját kulcs): ' + msg);
  }
  var inTok = body.usage ? Number(body.usage.input_tokens) || 0 : 0;
  var outTok = body.usage ? Number(body.usage.output_tokens) || 0 : 0;
  var searches = (body.usage && body.usage.server_tool_use && Number(body.usage.server_tool_use.web_search_requests)) || 0;
  var cost = Math.round((priceOf_(cfg, payload.model, inTok, outTok) + searches * 0.01) * 1e5) / 1e5;
  logCall_(ss, user, purpose, payload.model, inTok, outTok, cost, true, ms,
           (body.stop_reason && body.stop_reason !== 'end_turn' ? body.stop_reason : '') + (searches ? ' keresés:' + searches : ''), 'sajat');
  var text = (body.content || []).filter(function (c) { return c && c.type === 'text'; }).map(function (c) { return String(c.text || ''); }).join('');
  return { text: text, ms: ms, cost: cost, stop: body.stop_reason, body: body };
}

/** OpenAlex-kulcs a szerveroldali lekérdezéshez: csak admin munkamenetben; saját kulcsos módban a böngésző teszi hozzá. */
function oaKeyFor_() {
  return delegated_() ? '' : (PropertiesService.getScriptProperties().getProperty('OPENALEX_API_KEY') || '');
}
function oaKeyHint_() {
  return delegated_() ? 'Ellenőrizd a saját OpenAlex-kulcsodat a Kulcsaim oldalon.' :
    (oaKeyFor_() ? 'Ellenőrizd az OpenAlex API-kulcsot.' : 'Állíts be OpenAlex API-kulcsot az Admin fülön.');
}

/** OpenAlex-lekérdezések: adminnál a szerver futtatja, egyébként a böngésző (delegált lépés). */
function oaFetchAll_(reqs) {
  if (delegated_()) {
    var i = REQ.i++;
    var r = REQ.resp[i];
    if (!r) throw { __need: { kind: 'openalex', i: i, urls: reqs.map(function (q) { return q.url; }) } };
    if (r.kind !== 'openalex' || !Array.isArray(r.items) || r.items.length !== reqs.length) throw new Error('A lépések sorrendje nem egyezik. Indítsd újra a műveletet.');
    return r.items.map(function (x) {
      x = x || {};
      return { getResponseCode: function () { return Number(x.status) || 0; }, getContentText: function () { return String(x.text || ''); } };
    });
  }
  try {
    return UrlFetchApp.fetchAll(reqs);
  } catch (e) {
    throw new Error('Az OpenAlex-lekérdezés nem indult el: ' + maskKeys_(String((e && e.message) || e)).slice(0, 300));
  }
}

/** Kulcsszerű részletek kitakarása hibaüzenetekből. */
function maskKeys_(t) {
  return String(t || '').replace(/sk-ant-[A-Za-z0-9_\-]+/g, 'sk-ant-***').replace(/api_key=[^&\s]+/g, 'api_key=***');
}

/** Tulajdonos-e: a tulajdonos nélküli (1.5 előtti) rekordok az admin tulajdonában vannak. */
function isOwner_(s, owner) {
  owner = String(owner || '');
  return owner ? owner === s.u : s.r === 'admin';
}

function adminNames_(ss) {
  var out = {};
  readTable_(ss, 'users').forEach(function (u) { if (u.role === 'admin') out[String(u.username)] = true; });
  return out;
}

function peopleList_(ss) {
  return readTable_(ss, 'users').filter(function (u) { return u.active === true || String(u.active).toUpperCase() === 'TRUE'; })
    .map(function (u) { return { u: String(u.username), d: u.display_name, r: u.role }; });
}

/** Aktív megosztások: elem -> címzettek. */
function shareRows_(ss) {
  return readTable_(ss, 'shares').filter(function (r) { return r.active === true || String(r.active).toUpperCase() === 'TRUE'; });
}
function shareMap_(ss) {
  var out = {};
  shareRows_(ss).forEach(function (r) { (out[r.item_type + ':' + r.item_id] = out[r.item_type + ':' + r.item_id] || []).push(String(r.to_user)); });
  return out;
}

/**
 * Láthatóság egy munkamenetre.
 *  - Hallgató: a saját tételei, plusz amit az admin megosztott vele (vagy mindenkivel).
 *  - Admin: nézet szerint: 'sajat' (alapérték, a tulajdonos nélküli régi rekordokkal), 'hallgatok', 'u:<név>', 'mind'.
 * owner: a tétel tulajdonosa (események: owner oszlop; briefing, mélyfúrás, kutatói briefing: created_by).
 */
function visibility_(ss, s, view) {
  var ownerFn, sharedTo = {}, sharedBy = {}, v = 'sajat';
  if (s.r === 'admin') {
    v = String(view || 'sajat');
    var admins = adminNames_(ss);
    if (v === 'mind') ownerFn = function () { return true; };
    else if (v === 'hallgatok') ownerFn = function (o) { return !!o && !admins[o]; };
    else if (v.indexOf('u:') === 0) { var n = v.slice(2); ownerFn = function (o) { return o === n; }; }
    else { v = 'sajat'; ownerFn = function (o) { return !o || o === s.u; }; }
  } else {
    ownerFn = function (o) { return !!o && o === s.u; };
    shareRows_(ss).forEach(function (r) {
      if (String(r.to_user) !== s.u && String(r.to_user) !== '*') return;
      var k = r.item_type + ':' + r.item_id;
      sharedTo[k] = true;
      (sharedBy[k] = sharedBy[k] || {})[String(r.by)] = true;
    });
  }
  function evOwner(e) { return String(e.owner || ''); }
  function sharedEvent(e) {
    if (s.r === 'admin') return false;
    return !!(sharedTo['esemeny:' + e.event_id] || sharedTo['kor:' + e.batch_id]) && evOwner(e) !== s.u;
  }
  return {
    view: v,
    event: function (e) { return ownerFn(evOwner(e)) || sharedEvent(e); },
    sharedEvent: sharedEvent,
    batch: function (b) { return ownerFn(String(b.user || '')) || !!sharedTo['kor:' + b.id]; },
    /** Briefing, kutatói briefing, mélyfúrás-rész: saját (vagy a nézet szerinti), illetve a megosztó által készített megosztott. */
    item: function (type, id, createdBy) {
      createdBy = String(createdBy || '');
      if (ownerFn(createdBy)) return true;
      var by = sharedBy[type + ':' + id];
      return !!(by && by[createdBy]);
    }
  };
}

/**
 * Megosztás (csak admin, csak a saját tétele). args: {item_type, item_id, to: [felhasználónév] vagy ['*']}
 * A címzettlista felülírja a korábbit; üres lista = visszavonás.
 */
var SHARE_TYPES = ['kor', 'esemeny', 'briefing', 'melyfuras', 'kutatoi'];
function share_(token, a) {
  var s = requireAdmin_(token);
  var ss = db_();
  ensureSchema_(ss);
  var type = String(a.item_type || ''), id = String(a.item_id || '').slice(0, 60);
  if (SHARE_TYPES.indexOf(type) < 0 || !id) throw new Error('Ismeretlen megosztási cél.');
  var people = {};
  peopleList_(ss).forEach(function (p) { if (p.r !== 'admin') people[p.u] = true; });
  var to = (Array.isArray(a.to) ? a.to : []).map(String).filter(function (u, i, all) { return (u === '*' || people[u]) && all.indexOf(u) === i; });
  if (to.indexOf('*') >= 0) to = ['*'];
  // A tétel létezik-e, és az adminé-e.
  var ok = false;
  if (type === 'esemeny') ok = readTable_(ss, 'events').some(function (e) { return String(e.event_id) === id && isOwner_(s, e.owner); });
  else if (type === 'kor') { var b = batchInfo_(ss).map[id]; ok = !!b && (!b.user || b.user === s.u); }
  else if (type === 'briefing') ok = readTable_(ss, 'briefs').some(function (b) { return String(b.brief_id) === id && b.created_by === s.u; });
  else if (type === 'melyfuras') ok = readTable_(ss, 'deepdives').some(function (d) { return String(d.event_id) === id && d.created_by === s.u; });
  else if (type === 'kutatoi') ok = readTable_(ss, 'rbriefs').some(function (r) { return String(r.rb_id) === id && r.created_by === s.u; });
  if (!ok) throw new Error('Csak a saját, létező tételedet oszthatod meg.');
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var sh = ss.getSheetByName('shares');
    var values = sh.getDataRange().getValues(), head = SCHEMA.shares;
    for (var i = 1; i < values.length; i++) {
      if (values[i][head.indexOf('item_type')] === type && String(values[i][head.indexOf('item_id')]) === id &&
          (values[i][head.indexOf('active')] === true || String(values[i][head.indexOf('active')]).toUpperCase() === 'TRUE')) {
        sh.getRange(i + 1, head.indexOf('active') + 1).setValue(false);
      }
    }
    to.forEach(function (u) {
      appendRow_(ss, 'shares', { share_id: 'S' + Date.now() + Math.floor(Math.random() * 1000), ts: nowStr_(), by: s.u,
        item_type: type, item_id: id, to_user: u, active: true });
    });
  } finally {
    lock.releaseLock();
  }
  return { item: type + ':' + id, to: to, shares: shareMap_(ss) };
}
