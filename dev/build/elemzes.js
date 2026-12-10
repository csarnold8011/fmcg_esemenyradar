/* ---------- 2.0: Elemzés és olvasási javaslat (és a Kutatási terv közös segédfüggvényei) ---------- */
var AN = { meta: null, list: [], cur: null, data: null, busy: false, readonly: false, timer: null };
var FLT = {}, FLT_T = {}, FLT_ON = {};
var AN_KIND = { hir: ['Hír', 't-topic'], mely: ['Hír (mély keresés)', 't-topic'], tud: ['Tudományos cikk', 't-ok'] };
var AN_CATS = { elso: ['Először ezt', 'A doktori témához legközelebb álló, legtöbbet adó anyag, ebben a sorrendben érdemes elolvasni.'],
  modszertani: ['Módszertani háttér', 'Tudományos cikkek, amelyekből az adatot, a modellt vagy a mérést érdemes megtanulni.'],
  figyelendo: ['Figyelendő hírek', 'Hírek, amelyek folytatását követni érdemes.'], kesobb: ['Később', 'Hasznos, de nem sürgős.'] };

function anTopics(){ return (AN.meta && AN.meta.tpl && AN.meta.tpl.topics) || []; }
function anFmtCost(c){ return Number(c || 0).toFixed(3) + ' USD'; }
function anRefs(sources, ns){
  return (ns || []).map(function(n){ var s = sources[n - 1]; return s ? '<a class="ref" href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer" title="' + esc(s.title) + '">[' + n + ']</a>' : ''; }).join('');
}
function anMetaLine(x){
  return esc(x.model || '') + (x.ms ? ' · ' + Math.round(x.ms / 1000) + ' mp' : '') + (x.cost_usd != null ? ' · ' + anFmtCost(x.cost_usd) : '') + (x.prompt_ver !== undefined && x.prompt_ver !== '' ? ' · prompt v' + esc(x.prompt_ver) : '');
}
function anLoadMeta(){
  return call('anMeta').then(function(m){ AN.meta = m; AN.readonly = !!m.readonly; return call('anList'); }).then(function(l){ AN.list = l.items || []; });
}
function anNoPlan(prefix){
  var m = AN.meta, tpl = m && m.tpl, el = $(prefix + '-empty');
  if (!tpl || !tpl.has_plan) {
    show(prefix + '-main', false); show(prefix + '-empty', true);
    el.innerHTML = (!tpl ? 'Még nincs aktív sablonod.' : 'Az aktív sablonhoz még nincs témakörterv.') + ' Az elemzés és a kutatási terv a sablon témakörtervéből dolgozik. <button class="btn sm" type="button" data-goto="tpl">Ugrás a Kiinduló sablon oldalra</button>';
    $(prefix + '-active').textContent = '';
    return true;
  }
  show(prefix + '-empty', false); show(prefix + '-main', true);
  $(prefix + '-active').innerHTML = 'Aktív sablon: <b>' + esc(tpl.name) + '</b>' + (AN.readonly ? ' · <span class="tag t-lo">egy hallgató anyagát nézed, csak olvasásra</span>' : '');
  return false;
}

/** Az előnézeti ablak (Mit kap a modell?) közös megjelenítése. */
function anPvOpen(title, promise, extra){
  $('tp-pv-body').innerHTML = '<span class="spin"></span>Előnézet...';
  show('tp-pv', true);
  promise.then(function(d){
    $('tp-pv-title').textContent = 'Mit kap a modell? · ' + title + ' (v' + d.version + ')';
    $('tp-pv-body').innerHTML = '<p class="small muted" style="margin-top:0">Pontosan ez a szöveg megy a modellnek. ' + (extra || '') + 'A prompt részei: ' +
      d.parts.map(function(x){ return esc(x.label) + (x.role === 'user' ? ' (felhasználói üzenet)' : '') + (x.locked ? ' (zárolt)' : ''); }).join(', ') + '.' +
      (d.learned_on ? ' A tanult irányelvek be vannak kapcsolva.' : '') + (isAdmin() ? ' A részeket a Promptok fülön szerkesztheted.' : '') + '</p>' +
      (d.note ? '<div class="notice xs">' + esc(d.note) + '</div>' : '') +
      '<label class="f">Rendszerüzenet</label><textarea class="pt" readonly rows="14">' + esc(d.system) + '</textarea>' +
      '<label class="f" style="margin-top:10px">Felhasználói üzenet</label><textarea class="pt" readonly rows="16">' + esc(d.user) + '</textarea>';
  }).catch(function(e){ $('tp-pv-body').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
}

/* ----- közös szűrő: mit használjon az elemzés vagy a terv ----- */

function fltState(k){
  if (!FLT[k]) { var d = AN.meta.defaults; FLT[k] = { sel: null, minRel: d.minRel, days: d.days, feed: true, sci: true, deep: false, onlyRead: false, max: d.max, dives: true, runs: {}, stats: null, err: '', seq: 0 }; }
  var f = FLT[k];
  if (k === 'dv' && !f.init) { f.init = true; f.days = 30; f.deep = true; f.max = AN.meta.defaults.maxCap; }
  if (!f.sel) { f.sel = {}; anTopics().forEach(function(t){ f.sel[t.id] = !t.ki; }); }
  return f;
}
function fltArgs(k){
  var f = fltState(k);
  return { tpl_id: AN.meta.tpl.tpl_id, topic_ids: anTopics().filter(function(t){ return f.sel[t.id] && !t.ki; }).map(function(t){ return t.id; }),
    min_rel: f.minRel, days: f.days, use_feed: f.feed, use_sci: f.sci, use_deep: f.deep, only_read: f.onlyRead, use_dives: f.dives, run_ids: Object.keys(f.runs).filter(function(id){ return f.runs[id]; }), max_items: f.max };
}
function fltRender(k){
  var f = fltState(k), m = AN.meta, cap = m.defaults.maxCap;
  var chk = function(key, label, help){
    return '<label class="small" style="display:flex;gap:6px;align-items:center" title="' + esc(help || '') + '"><input type="checkbox" data-fk="' + key + '"' + (f[key] ? ' checked' : '') + '> ' + label + '</label>';
  };
  $(k + '-flt').innerHTML = '<div class="flt" data-flt="' + k + '">' +
    '<div class="rb-lbl" style="margin-top:0">Témakörök</div><div class="row" style="gap:6px 18px">' + anTopics().map(function(t){
      return '<label class="small" style="display:flex;gap:6px;align-items:center' + (t.ki ? ';opacity:.55' : '') + '"><input type="checkbox" data-fk="topic" data-tid="' + esc(t.id) + '"' + (f.sel[t.id] && !t.ki ? ' checked' : '') + (t.ki ? ' disabled data-ki="1"' : '') + '> ' + esc(t.nev) + (t.ki ? ' (kikapcsolva)' : '') + '</label>';
    }).join('') + '</div>' +
    '<div class="rb-lbl">Források</div><div class="row" style="gap:6px 18px">' + chk('feed', 'Napi hírfolyam (AI-val értékelt hírek)') + chk('sci', 'Tudományos források (AI-val értékelt cikkek)') + chk('deep', 'AI mély keresés találatai') +
    chk('onlyRead', 'A hírfolyamból csak az elolvasottak', 'Csak azok a hírek, amelyeknek a szövegét a rendszer beolvasta és összefoglalta') +
    (k === 'an' ? chk('dives', 'Mélyfúrások eredményeinek felhasználása', 'A Mélyfúrás fülön készült elemzések (változók, összevetés, nyitott kérdések) is bekerülnek') : '') + '</div>' +
    fltRunsHtml(k) +
    '<div class="grid2" style="margin-top:8px">' +
    '<div><label class="f" for="' + k + '-minrel">Legalább ennyi AI-relevancia</label><select id="' + k + '-minrel" data-fk="minRel">' +
      [1, 2, 3, 4, 5].map(function(n){ return '<option value="' + n + '"' + (f.minRel === n ? ' selected' : '') + '>' + n + (n === 3 ? ' (ajánlott)' : (n === 1 ? ' (minden értékelt)' : (n === 5 ? ' (csak a legjobbak)' : ''))) + '</option>'; }).join('') + '</select>' +
      '<div class="mhelp">Csak az AI-val már értékelt tétel kerül be, az értékeletlent a rendszer kihagyja és megszámolja.</div></div>' +
    '<div><label class="f" for="' + k + '-days">Hírek időablaka (napok)</label><input type="number" id="' + k + '-days" data-fk="days" min="1" max="90" step="1" value="' + f.days + '">' +
      '<div class="mhelp">A tudományos cikkeket az időablak nem szűri.</div></div>' +
    '<div><label class="f" for="' + k + '-max">Legfeljebb ennyi forrás</label><input type="number" id="' + k + '-max" data-fk="max" min="10" max="' + cap + '" step="1" value="' + f.max + '">' +
      '<div class="mhelp">10 és ' + cap + ' között. Ha több a jelölt, a témakörök között váltogatva a legjobbak maradnak.</div></div></div>' +
    '<div class="flt-stats" id="' + k + '-stats" aria-live="polite"></div></div>';
  fltStatsRender(k);
  fltStats(k);
}
var RUN_KIND = { hir: 'Napi hírfolyam', mely: 'AI mély keresés', tud: 'Tudományos keresés' };
function fltRunsCount(k){ var f = fltState(k); return Object.keys(f.runs).filter(function(id){ return f.runs[id]; }).length; }
function fltRunsHtml(k){
  var f = fltState(k), runs = AN.meta.runs || [];
  if (!runs.length) return '';
  var n = fltRunsCount(k);
  return '<details class="flt-runs" style="margin-top:10px"' + (n ? ' open' : '') + '><summary class="rb-lbl" style="display:inline-block;cursor:pointer;margin:0">Gyűjtési körök <span class="muted" id="' + k + '-runs-sum">' + fltRunsSum(k) + '</span></summary>' +
    '<div class="mhelp">Alapból minden kör anyaga bekerül. Ha kijelölsz egy vagy több kört, csak azok tételei számítanak. Egy tétel annak a körnek számít, amelyik először megtalálta.</div>' +
    '<div class="flt-items" style="max-height:220px">' + runs.map(function(r){
      return '<label class="it" style="grid-template-columns:26px 1fr;cursor:pointer"><input type="checkbox" data-fk="run" data-rid="' + esc(r.run_id) + '"' + (f.runs[r.run_id] ? ' checked' : '') + '><span>' +
        esc(huDate(r.started_at) + ' ' + String(r.started_at).slice(11, 16)) + ' · <b>' + esc(RUN_KIND[r.kind] || r.kind) + '</b> · ' + esc(r.what) + ' <span class="xs muted">· ' + r.added + ' új tétel</span></span></label>';
    }).join('') + '</div><button type="button" class="btn sec sm" data-fk="runsclear" style="margin-top:6px">Kijelölés törlése (minden kör)</button></details>';
}
function fltRunsSum(k){ var n = fltRunsCount(k); return n ? '(' + n + ' kijelölve)' : '(mind)'; }
function fltDisable(k, on){
  var el = $(k + '-flt'); if (!el) return;
  Array.prototype.forEach.call(el.querySelectorAll('input,select'), function(x){ x.disabled = on || !!x.getAttribute('data-ki'); });
}
function fltStats(k){
  var f = fltState(k); clearTimeout(FLT_T[k]);
  if (!$(k + '-stats')) return;
  $(k + '-stats').innerHTML = '<span class="spin"></span>A forrásbázis számolása...';
  FLT_T[k] = setTimeout(function(){
    var seq = ++f.seq;
    call('anStats', fltArgs(k)).then(function(s){ if (seq !== f.seq) return; f.stats = s; f.err = ''; fltStatsRender(k); })
      .catch(function(e){ if (seq !== f.seq) return; f.stats = null; f.err = e.message; fltStatsRender(k); });
  }, 350);
}
function fltStatsRender(k){
  var f = fltState(k), el = $(k + '-stats'), s = f.stats, min = AN.meta.minSources;
  if (!el) return;
  if (f.err) { el.className = 'flt-stats bad'; el.textContent = f.err; if (FLT_ON[k]) FLT_ON[k](); return; }
  if (!s) { el.className = 'flt-stats'; if (FLT_ON[k]) FLT_ON[k](); return; }
  var low = s.used < min, n = { hir: 0, mely: 0, tud: 0 };
  s.items.forEach(function(x){ n[x.kind]++; });
  var wait = s.feed.unrated + s.sci.unrated;
  var skipped = [];
  if (s.feed.unrated) skipped.push(s.feed.unrated + ' hír még nincs AI-val értékelve');
  if (s.sci.unrated) skipped.push(s.sci.unrated + ' tudományos cikk még nincs AI-val értékelve');
  var lowN = s.feed.low + s.sci.low + s.news.low; if (lowN) skipped.push(lowN + ' tétel a relevanciaküszöb alatt van');
  var oldN = s.feed.old + s.news.old; if (oldN) skipped.push(oldN + ' hír az időablakon kívül esik');
  if (s.feed.unread) skipped.push(s.feed.unread + ' hír nincs elolvasva');
  if (s.cut) skipped.push(s.cut + ' tétel kimaradt a felső korlát miatt');
  el.className = 'flt-stats' + (low ? ' bad' : '');
  el.innerHTML = '<b>' + s.used + ' forrás kerül be</b>: ' + n.hir + ' hír (napi hírfolyam), ' + n.mely + ' hír (AI mély keresés), ' + n.tud + ' tudományos cikk.' +
    (low ? ' <b>Legalább ' + min + ' kell.</b>' : '') +
    (skipped.length ? '<ul class="small">' + skipped.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
    (wait ? '<div class="small">Az AI-val még nem értékelt tételeket a <a href="#" data-goto="news">Hírek és szakmai források</a> oldalon értékelheted (AI-válogatás, Elolvasás), utána újra bekerülhetnek.</div>' : '') +
    (k === 'an' ? '<div class="small" style="margin-top:6px">' + (f.dives ? (s.dives ? s.dives + ' mélyfúrás eredménye is bekerül az elemzésbe.' : 'Még nincs mélyfúrás (a Mélyfúrás fülön készíthető), ezért ez most nem számít.') : 'A mélyfúrások nem kerülnek be.') + '</div>' : '') +
    (s.items.length && k !== 'dv' ? '<details style="margin-top:6px"><summary class="small">A bekerülő források listája</summary><div class="flt-items">' + s.items.map(function(x){
      return '<div class="it"><span class="muted">[' + x.n + ']</span><span class="tag ' + AN_KIND[x.kind][1] + '">' + esc(AN_KIND[x.kind][0]) + '</span><span>' + esc(x.title) +
        ' <span class="xs muted">· ' + esc(x.topic) + ' · ' + x.rel + '/5' + (x.date ? ' · ' + esc(x.date) : '') + ' · ' + esc(x.basis) + '</span></span></div>';
    }).join('') + '</div></details>' : '');
  if (FLT_ON[k]) FLT_ON[k]();
}
function fltChange(k, ev){
  var t = ev.target, key = t.getAttribute && t.getAttribute('data-fk'), f = fltState(k);
  if (!key) return;
  if (key === 'topic') f.sel[t.getAttribute('data-tid')] = t.checked;
  else if (key === 'run') { f.runs[t.getAttribute('data-rid')] = t.checked; var sm = $(k + '-runs-sum'); if (sm) sm.textContent = fltRunsSum(k); }
  else if (key === 'runsclear') { f.runs = {}; Array.prototype.forEach.call($(k + '-flt').querySelectorAll('input[data-rid]'), function(x){ x.checked = false; }); var sm2 = $(k + '-runs-sum'); if (sm2) sm2.textContent = fltRunsSum(k); }
  else if (key === 'minRel') f.minRel = Number(t.value) || 3;
  else if (key === 'days') { var d = Math.round(Number(t.value)); if (!isFinite(d)) return; f.days = Math.max(1, Math.min(90, d)); }
  else if (key === 'max') { var x = Math.round(Number(t.value)); if (!isFinite(x)) return; f.max = Math.max(10, Math.min(AN.meta.defaults.maxCap, x)); }
  else if (t.type === 'checkbox') f[key] = t.checked;
  fltStats(k);
}

/* ----- az Elemzés fül ----- */

function anEnter(){
  $('an-err').textContent = '';
  return anLoadMeta().then(function(){
    if (anNoPlan('an')) return;
    show('an-setup', !AN.readonly);
    if (!AN.readonly) {
      FLT_ON.an = anBtns; fltRender('an'); fltDisable('an', AN.busy);
      modelSelect('an-model', AN.meta.defaultModel);
    }
    anBtns(); anHist();
    if (!AN.cur && AN.list.length) return anOpen(AN.list[0].an_id, true);
    anRenderOut();
  }).catch(function(e){ $('an-err').textContent = e.message; });
}
function anBtns(){
  var f = FLT.an, ok = !!(f && f.stats && f.stats.used >= AN.meta.minSources);
  $('an-run').disabled = AN.busy || AN.readonly || !ok;
  $('an-preview').disabled = AN.busy || AN.readonly || !ok;
}
function anHist(){
  $('an-hist').innerHTML = AN.list.length ? AN.list.map(function(x){
    return '<div class="tp-item' + (x.an_id === AN.cur ? ' on' : '') + '" data-anopen="' + esc(x.an_id) + '" tabindex="0" role="button"><div class="tp-name">' + esc(x.cim || 'Elemzés') + '</div><div class="xs muted">' +
      esc(huDate(x.created_at) + ' ' + String(x.created_at).slice(11, 16)) + ' · ' + x.item_count + ' forrás · ' + esc(x.model) + ' · ' + anFmtCost(x.cost_usd) + '</div></div>';
  }).join('') : '<p class="small muted">Még nincs elemzés ezzel a sablonnal.</p>';
}
function anOpen(id, quiet){
  if (!quiet) $('an-err').textContent = '';
  return call('anGet', { an_id: id }).then(function(d){ AN.cur = id; AN.data = d; anRenderOut(); anHist(); })
    .catch(function(e){ $('an-err').textContent = e.message; });
}
function anRun(){
  if (AN.busy || AN.readonly) return;
  $('an-err').textContent = '';
  AN.busy = true; fltDisable('an', true); anBtns();
  var t0 = Date.now();
  var tick = function(){ $('an-run-o').innerHTML = '<span class="spin"></span>Az elemzés készül (általában 1-2 perc)... ' + Math.round((Date.now() - t0) / 1000) + ' mp'; };
  tick(); AN.timer = setInterval(tick, 1000);
  call('anRun', Object.assign(fltArgs('an'), { model: $('an-model').value })).then(function(d){
    AN.cur = d.an.an_id; AN.data = d;
    AN.list.unshift({ an_id: d.an.an_id, created_at: d.an.created_at, cim: d.report.cim, item_count: d.an.item_count, model: d.an.model, cost_usd: d.an.cost_usd });
    anRenderOut(); anHist();
    $('an-run-o').textContent = 'Kész: ' + anFmtCost(d.an.cost_usd) + ', ' + Math.round(d.an.ms / 1000) + ' mp.';
  }).catch(function(e){ $('an-err').textContent = e.message; $('an-run-o').textContent = ''; })
    .then(function(){ clearInterval(AN.timer); AN.busy = false; fltDisable('an', false); anBtns(); });
}
function anPreview(){
  anPvOpen('Elemzés', call('anPreview', fltArgs('an')), 'A forráslista a fent számolt, AI-val értékelt tételekből áll; a modell nem keres a weben. ');
}

function anReportHtml(){
  var d = AN.data, r = d.report, src = d.sources, a = d.an, p = a.params || {}, refs = function(ns){ return anRefs(src, ns); };
  var cnt = { hir: 0, mely: 0, tud: 0 }; src.forEach(function(x){ cnt[x.kind]++; });
  var h = '<article class="card brief an-doc">';
  h += '<div class="profile"><b>' + esc(AN.meta.tpl.name) + '</b> · ' + cnt.hir + ' hír' + (cnt.mely ? ', ' + cnt.mely + ' mély keresésből' : '') + ', ' + cnt.tud + ' tudományos cikk · AI-relevancia legalább ' + esc(p.min_rel) + '/5' +
    (p.use_feed || p.use_deep ? ' · hírek az elmúlt ' + esc(p.days) + ' napból' : '') + (p.only_read ? ' · csak elolvasott hírek' : '') +
    '<br>' + (p.run_ids && p.run_ids.length ? p.run_ids.length + ' kijelölt gyűjtési körből · ' : '') + esc(huDate(a.created_at) + ' ' + String(a.created_at).slice(11, 16)) + ' · ' + anMetaLine(a) + '</div>';
  h += '<h2>' + esc(r.cim) + '</h2><p class="lead">' + esc(r.helyzetkep) + '</p>';
  if (r._csonka) h += '<div class="kt-warn">A modell válasza hossza miatt megszakadt, ezért az elemzés hiányos lehet. Szűkítsd a forrásokat (kevesebb témakör, magasabb küszöb), és készítsd el újra.</div>';
  h += '<h3>Megállapítások és trendek témakörönként</h3>';
  (r.temakorok || []).forEach(function(t){
    h += '<div class="an-th"><h4>' + esc(t.temakor) + '</h4>' + ((t.megallapitasok || []).length ? '<ul>' + t.megallapitasok.map(function(m){ return '<li>' + esc(m.megallapitas) + ' ' + refs(m.forrasok) + '</li>'; }).join('') + '</ul>' : '<p class="small muted">Ehhez a témakörhöz nincs megállapítás a forrásokban.</p>') +
      (t.trend ? '<p class="small"><b>Trend:</b> ' + esc(t.trend) + ' ' + refs(t.trend_forrasok) + '</p>' : '') +
      (t._trend_elvetve ? '<p class="xs muted">A modell jelzett egy trendet, de legalább két alátámasztó forrás nélkül a rendszer nem fogadta el.</p>' : '') + '</div>';
  });
  var sk = r.szakirodalmi_kep || {}, anyLit = (sk.konszenzus || []).length || (sk.vitak || []).length || (sk.kutatasi_res || []).length;
  h += '<h3>Szakirodalmi kép</h3>';
  if (!anyLit) h += '<p class="small muted">' + (cnt.tud ? 'A tudományos cikkekből a modell nem rajzolt ki konszenzust, vitát vagy rést.' : 'Nincs tudományos forrás az elemzésben, ezért szakirodalmi kép sem készült.') + '</p>';
  else {
    h += '<div class="an-two">' +
      '<div><div class="rb-lbl">Konszenzus</div>' + ((sk.konszenzus || []).length ? '<ul>' + sk.konszenzus.map(function(x){ return '<li>' + esc(x.allitas) + ' ' + refs(x.forrasok) + '</li>'; }).join('') + '</ul>' : '<p class="xs muted">nincs</p>') + '</div>' +
      '<div><div class="rb-lbl">Viták, ellentmondások</div>' + ((sk.vitak || []).length ? '<ul>' + sk.vitak.map(function(x){ return '<li>' + esc(x.vita) + ' ' + refs(x.forrasok) + '</li>'; }).join('') + '</ul>' : '<p class="xs muted">nincs</p>') + '</div>' +
      '<div><div class="rb-lbl">Kutatási rés</div>' + ((sk.kutatasi_res || []).length ? '<ul>' + sk.kutatasi_res.map(function(x){ return '<li><b>' + esc(x.res) + '</b> ' + esc(x.indoklas) + ' ' + refs(x.forrasok) + '</li>'; }).join('') + '</ul>' : '<p class="xs muted">nincs</p>') + '</div></div>';
  }
  h += '<h3>Mit jelent a doktori témának?</h3>' + ((r.doktori_temanak || []).length ? '<ul>' + r.doktori_temanak.map(function(x){
    return '<li><b>' + esc(x.szempont) + '.</b> ' + esc(x.jelentes) + ((x.hir_forrasok || []).length || (x.tud_forrasok || []).length ? '<br><span class="xs muted">Fejlemények: </span>' + (refs(x.hir_forrasok) || '<span class="xs muted">nincs</span>') +
      ' <span class="xs muted">Kutatás: </span>' + (refs(x.tud_forrasok) || '<span class="xs muted">nincs</span>') : '') + '</li>'; }).join('') + '</ul>' : '<p class="small muted">Nincs külön kapcsolódási szempont.</p>');
  if ((r.melyfuras || []).length) {
    h += '<h3>Mélyfúrások eredménye</h3>' + r.melyfuras.map(function(m){
      return '<div class="an-th"><h4>' + esc(m.cim) + ' <span class="xs muted">' + esc(huDate(m.created_at)) + '</span></h4><p class="small">' + esc(m.osszegzes) + '</p>' +
        '<p class="xs muted">Érintett tételek: ' + m.tetelek.map(function(t){ return t.n ? '<a class="ref" href="' + esc(safeUrl(t.url)) + '" target="_blank" rel="noopener noreferrer">[' + t.n + ']</a>' : esc(t.title) + ' (nincs a forráslistán)'; }).join(' ') + '</p>' +
        (m.valtozok.length ? '<p class="small"><b>Kutatási változók:</b> ' + m.valtozok.map(function(v){ return esc(v.valtozo) + ' (' + esc(DV_ROLE[v.szerep] || v.szerep) + ')'; }).join('; ') + '</p>' : '') +
        (m.nyitott_kerdesek.length ? '<p class="small"><b>Nyitott kérdések:</b> ' + m.nyitott_kerdesek.map(esc).join(' | ') + '</p>' : '') + '</div>';
    }).join('');
  }
  h += '<h3>Olvasási javaslat</h3>';
  AN.meta.readCats.forEach(function(c){
    var items = (r.olvasasi_javaslat || {})[c.id] || [], cat = AN_CATS[c.id];
    if (!items.length) return;
    h += '<div class="an-cat"><div class="rb-lbl">' + esc(cat[0]) + '</div><div class="xs muted">' + esc(cat[1]) + '</div><ol>' + items.map(function(it){
      var s = src[it.forras - 1]; if (!s) return '';
      return '<li><a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer"><b>' + esc(s.title) + '</b></a> <span class="tag ' + AN_KIND[s.kind][1] + '">' + esc(AN_KIND[s.kind][0]) + '</span> <span class="xs muted">[' + it.forras + '] ' + esc(s.org) + (s.date ? ' · ' + esc(s.date) : '') + '</span>' +
        (it.indoklas ? '<div class="small">' + esc(it.indoklas) + '</div>' : '') + (it.mit_keress ? '<div class="small"><b>Mit keress benne:</b> ' + esc(it.mit_keress) + '</div>' : '') + '</li>';
    }).join('') + '</ol></div>';
  });
  if (!AN.meta.readCats.some(function(c){ return ((r.olvasasi_javaslat || {})[c.id] || []).length; })) h += '<p class="small muted">A modell nem adott érvényes olvasási javaslatot.</p>';
  if (r._elvetett_olvasasi) h += '<p class="xs muted">A modell ' + r._elvetett_olvasasi + ' olvasási javaslatát a rendszer elvetette (nem létező forrás, nem a kategóriába illő forrástípus vagy ismétlés).</p>';
  h += '<h3>Korlátok és forráskritika</h3><p class="small">' + esc(r.korlatok) + '</p>';
  h += '<h3>Forráslista</h3>' + anSourceList(src);
  h += '<div class="row noprint" style="margin-top:12px"><button class="btn sec sm" type="button" data-anact="print">Nyomtatás vagy PDF</button>' +
    (AN.readonly ? '' : '<button class="btn sm" type="button" data-anact="mkplan">Kutatási terv készítése ebből</button>') + '</div></article>';
  return h;
}
function anSourceList(src){
  return '<div>' + src.map(function(s){
    return '<div class="an-src"><span class="n">[' + s.n + ']</span><div><a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + '</a> <span class="tag ' + AN_KIND[s.kind][1] + '">' + esc(AN_KIND[s.kind][0]) + '</span> ' + sigDots(s.rel) +
      '<div class="xs muted">' + esc(s.org || 'nincs megadva') + (s.date ? ' · ' + esc(s.date) : '') + ' · ' + esc(s.topic) + ' · ' + esc(s.basis) + (s.title_orig && s.title_orig !== s.title ? ' · eredeti cím: ' + esc(s.title_orig) : '') + '</div></div></div>';
  }).join('') + '</div>';
}
function anRenderOut(){
  $('an-out').innerHTML = AN.data && AN.data.report ? anReportHtml() : '';
}

$('t-an').addEventListener('click', function(ev){
  var g = ev.target.closest('[data-goto]');
  if (g) { ev.preventDefault(); var tb = document.querySelector('[data-tab="' + g.getAttribute('data-goto') + '"]'); if (tb) tb.click(); return; }
  var o = ev.target.closest('[data-anopen]');
  if (o) { if (!AN.busy) anOpen(o.getAttribute('data-anopen')); return; }
  var b = ev.target.closest('[data-anact]');
  if (!b) return;
  var act = b.getAttribute('data-anact');
  if (act === 'run') anRun();
  else if (act === 'preview') anPreview();
  else if (act === 'print') window.print();
  else if (act === 'mkplan' && AN.cur) ktFromAnalysis(AN.cur);
});
$('t-an').addEventListener('keydown', function(ev){
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  var o = ev.target.closest && ev.target.closest('[data-anopen]');
  if (o) { ev.preventDefault(); if (!AN.busy) anOpen(o.getAttribute('data-anopen')); }
});
$('an-flt').addEventListener('change', function(ev){ fltChange('an', ev); });
$('an-flt').addEventListener('click', function(ev){ if (ev.target.getAttribute && ev.target.getAttribute('data-fk') === 'runsclear') fltChange('an', ev); });
$('an-flt').addEventListener('input', function(ev){ if (ev.target.type === 'number') fltChange('an', ev); });
