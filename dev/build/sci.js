/* ---------- 2.0: Tudományos források (OpenAlex) ---------- */
var SC = { meta: null, items: [], runs: [], readonly: false, busy: false, sel: null, terms: {}, log: null,
  o: { per: 25, years: 5, minc: 0, lang: '', types: null, oa: false, hasabs: false },
  f: { topic: '', q: '', ai: '', sort: 'ai', dis: false, rel1: false } };

function scTopics(){ return (SC.meta && SC.meta.tpl && SC.meta.tpl.topics) || []; }

function scEnter(){
  return call('sciMeta').then(function(m){
    SC.meta = m; SC.readonly = !!m.readonly;
    if (!SC.o.types) SC.o.types = m.typesDefault.slice();
    return call('sciList').then(function(d){ SC.items = d.items; SC.runs = d.runs; });
  }).then(function(){ scRender(); }).catch(function(e){ $('nw-err').textContent = e.message; });
}

function scTermsOf(t){ if (!SC.terms[t.id]) SC.terms[t.id] = t.openalex.slice(); return SC.terms[t.id]; }

function scRender(){
  var m = SC.meta, tpl = m.tpl, empty = $('sci-empty');
  if (!tpl || !tpl.has_plan) {
    show('sci-main', false); show('sci-empty', true);
    empty.innerHTML = (!tpl ? 'Még nincs aktív sablonod.' : 'Az aktív sablonhoz még nincs témakörterv.') + ' A tudományos keresés a sablon témakörtervéből dolgozik. <button class="btn sm" type="button" data-nwact="gotpl">Ugrás a Kiinduló sablon oldalra</button>';
    return;
  }
  show('sci-empty', false); show('sci-main', true);
  if (!SC.sel) { SC.sel = {}; tpl.topics.forEach(function(t){ SC.sel[t.id] = !t.ki; }); }
  $('sci-per').min = m.perMin; $('sci-per').max = m.perMax; $('sci-per').value = SC.o.per;
  fdOpts('sci-years', [1, 2, 3, 4, 5].filter(function(y){ return y <= m.yearsMax; }), SC.o.years, function(y){ return y + (y === 1 ? ' év' : ' év'); });
  $('sci-minc').value = SC.o.minc;
  $('sci-lang').innerHTML = m.langs.map(function(l){ return '<option value="' + esc(l.id) + '"' + (l.id === SC.o.lang ? ' selected' : '') + '>' + esc(l.label) + '</option>'; }).join('');
  $('sci-types').innerHTML = '<span class="small"><b>Cikktípus:</b></span>' + m.types.map(function(t){
    return '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-scty="' + esc(t.id) + '"' + (SC.o.types.indexOf(t.id) >= 0 ? ' checked' : '') + '> ' + esc(t.label) + '</label>';
  }).join('');
  $('sci-oa').checked = SC.o.oa; $('sci-hasabs').checked = SC.o.hasabs;
  var ownMode = typeof ownKeyMode === 'function' && ownKeyMode();
  $('sci-key-h').textContent = m.serverKey ? 'A lekérdezést a szerver futtatja az admin OpenAlex-kulcsával, neked nem kell kulcs.' : ownMode ? (KEYS.get('openalex') ? 'A lekérdezést a böngésződ futtatja, a saját OpenAlex-kulcsoddal.' :
    'A lekérdezést a böngésződ futtatja, kulcs nélkül. Az OpenAlex a kulcs nélküli használatot napi keretre korlátozza; ha elfogy, a Kulcsaim oldalon megadott ingyenes saját kulccsal a keret tízszeres.') :
    (m.serverKey ? 'A lekérdezést a szerver futtatja az admin OpenAlex-kulcsával.' : 'A lekérdezést a szerver futtatja, OpenAlex-kulcs nélkül (az Admin fülön adható meg).');
  ['sci-per', 'sci-years', 'sci-minc', 'sci-lang', 'sci-oa', 'sci-hasabs', 'sci-searchall', 'sci-model', 'sci-aimax', 'sci-rankall'].forEach(function(id){ $(id).disabled = SC.readonly; });
  modelSelect('sci-model', m.defaultModel);
  scTopicsRender(); scFilters(); scResults(); scRuns(); scLog();
}

function scSetBusy(on, msg){
  SC.busy = on;
  ['sci-searchall', 'sci-rankall', 'sci-per', 'sci-years', 'sci-minc', 'sci-lang', 'sci-oa', 'sci-hasabs', 'sci-model', 'sci-aimax'].forEach(function(id){ $(id).disabled = on || SC.readonly; });
  $('sci-run-o').innerHTML = on && msg ? '<span class="spin"></span>' + msg : (msg || '');
  scTopicsRender();
}

function scTopicsRender(){
  var focus = document.activeElement && document.activeElement.getAttribute && document.activeElement.getAttribute('data-scterms');
  $('sci-topics').innerHTML = (SC.readonly ? '<div class="notice xs">Egy hallgató találatait nézed, csak olvasásra.</div>' : '') + scTopics().map(function(t){
    var all = SC.items.filter(function(x){ return x.topic_id === t.id && x.status !== 'elvetett'; }), wait = all.filter(function(x){ return !x.ai_rel; }).length;
    var terms = scTermsOf(t), dis = SC.busy || SC.readonly;
    return '<div class="nw-topic' + (t.ki ? ' off' : '') + '" data-sctid="' + esc(t.id) + '">' +
      '<input type="checkbox" data-scsel="' + esc(t.id) + '"' + (SC.sel[t.id] && !t.ki ? ' checked' : '') + (t.ki || dis ? ' disabled' : '') + ' aria-label="Kijelölés: ' + esc(t.nev) + '">' +
      '<div><span class="nm">' + esc(t.nev) + '</span>' + (t.ki ? ' <span class="tag t-lo">kikapcsolva</span>' : '') +
      '<div class="xs muted">' + all.length + ' cikk a listában, ebből ' + wait + ' még nincs AI-értékelve</div>' +
      '<label class="xs muted" for="sci-t-' + esc(t.id) + '">Keresőkifejezések (soronként egy, legfeljebb ' + 6 + ', angolul)</label>' +
      '<textarea class="sci-terms" id="sci-t-' + esc(t.id) + '" data-scterms="' + esc(t.id) + '" rows="3"' + (dis || t.ki ? ' disabled' : '') + '>' + esc(terms.join('\n')) + '</textarea></div>' +
      '<div class="row acts"><button class="btn sm sec" type="button" data-sciact="preview">Mit kap a modell?</button>' +
      (SC.readonly || t.ki ? '' : '<button class="btn sm sec" type="button" data-sciact="searchone"' + (SC.busy ? ' disabled' : '') + '>Keresés</button>' +
        '<button class="btn sm sec" type="button" data-sciact="rankone"' + (SC.busy ? ' disabled' : '') + '>AI-válogatás</button>') + '</div></div>';
  }).join('');
  if (focus) { var el = document.querySelector('[data-scterms="' + focus + '"]'); if (el) el.focus(); }
}

function scOpts(){
  var per = Math.round(Number($('sci-per').value)); if (!isFinite(per)) per = SC.meta.perDefault;
  per = Math.max(SC.meta.perMin, Math.min(SC.meta.perMax, per)); $('sci-per').value = per;
  SC.o.per = per; SC.o.years = Number($('sci-years').value) || SC.o.years;
  SC.o.minc = Math.max(0, Math.round(Number($('sci-minc').value)) || 0); $('sci-minc').value = SC.o.minc;
  SC.o.lang = $('sci-lang').value; SC.o.oa = $('sci-oa').checked; SC.o.hasabs = $('sci-hasabs').checked;
  return { per_topic: per, years: SC.o.years, min_cited: SC.o.minc, lang: SC.o.lang, oa: SC.o.oa, has_abstract: SC.o.hasabs, types: SC.o.types.slice() };
}

function scMerge(items){
  var by = {};
  SC.items.forEach(function(x, i){ by[x.sci_id] = i; });
  items.forEach(function(it){ if (by[it.sci_id] === undefined) { by[it.sci_id] = SC.items.length; SC.items.push(it); } else SC.items[by[it.sci_id]] = it; });
}

/** A megadott témakörök keresése egymás után (témakörönként egy hívás; hallgatóként a böngésző kérdezi az OpenAlex-et). */
function scSearch(ids){
  if (SC.busy || SC.readonly) return;
  if (!ids.length) { $('nw-err').textContent = 'Jelölj ki legalább egy bekapcsolt témakört.'; return; }
  $('nw-err').textContent = '';
  var o = scOpts(), errs = [], rows = [], seq = Promise.resolve(), n = 0;
  if (!o.types.length) { $('nw-err').textContent = 'Jelölj ki legalább egy cikktípust.'; return; }
  scSetBusy(true, '');
  ids.forEach(function(id){
    var t = scTopics().filter(function(x){ return x.id === id; })[0];
    seq = seq.then(function(){
      n++; $('sci-run-o').innerHTML = '<span class="spin"></span>' + n + '/' + ids.length + '. témakör: ' + esc(t.nev) + '...';
      return call('sciSearch', Object.assign({ tpl_id: SC.meta.tpl.tpl_id, topic_id: id, terms: scTermsOf(t) }, o)).then(function(d){
        scMerge(d.items); rows.push({ nev: t.nev, d: d });
        scResults(); scTopicsRender();
      });
    }).catch(function(e){ errs.push(t.nev + ': ' + e.message); rows.push({ nev: t.nev, err: e.message }); });
  });
  seq.then(function(){
    SC.log = rows;
    return call('sciList').then(function(l){ SC.runs = l.runs; });
  }).catch(function(){}).then(function(){
    var add = rows.reduce(function(s, r){ return s + (r.d ? r.d.added : 0); }, 0);
    scSetBusy(false, 'Kész. ' + add + ' új cikk.');
    if (errs.length) $('nw-err').textContent = errs.join(' | ');
    scTopicsRender(); scFilters(); scResults(); scRuns(); scLog();
  });
}

function scLog(){
  var rows = SC.log;
  if (!rows) { $('sci-log').innerHTML = ''; return; }
  $('sci-log').innerHTML = '<h3 style="margin:0 0 6px">A keresés jelentése</h3><table class="nw-rep"><thead><tr><th>Témakör</th><th>Kifejezés (találat)</th><th class="n">Összefésült</th><th class="n">Új</th><th class="n">Már ismert</th><th>Hiba</th></tr></thead><tbody>' +
    rows.map(function(r){
      if (r.err) return '<tr><td>' + esc(r.nev) + '</td><td colspan="4" class="muted">a keresés nem futott le</td><td class="small" style="color:#a33">' + esc(r.err) + '</td></tr>';
      var d = r.d;
      return '<tr><td>' + esc(r.nev) + '</td><td class="small">' + d.detail.map(function(x){ return esc(x.term) + ' <b>(' + x.n + ')</b>' + (x.err ? ' <span style="color:#a33">' + esc(x.err) + '</span>' : ''); }).join('<br>') + '</td>' +
        '<td class="n">' + d.merged + '</td><td class="n"><b>' + d.added + '</b></td><td class="n">' + d.dup + '</td><td class="small">' + (d.errors.length ? esc(d.errors.join('; ')) : '<span class="muted">nincs</span>') + '</td></tr>';
    }).join('') + '</tbody></table>';
}

function scRuns(){
  var runs = SC.runs || [], tn = { 'article': 'folyóiratcikk', 'review': 'review', 'preprint': 'preprint', 'book-chapter': 'könyvfejezet', 'book': 'könyv', 'dissertation': 'disszertáció' };
  $('sci-runs').innerHTML = runs.length ? runs.map(function(r){
    var f = r.filters || {};
    return '<details style="margin:6px 0"><summary>' + esc(String(r.started_at).slice(0, 16)) + ' · ' + esc(r.topic_name) + ' · <b>' + r.added + ' új</b> / ' + r.fetched + ' letöltött' +
      (r.errors ? ' · <span style="color:#a33">' + r.errors + ' hiba</span>' : '') + '</summary>' +
      '<div class="xs muted">Kifejezések: ' + esc((r.terms || []).join('; ')) + '</div>' +
      '<div class="xs muted">Szűrők: ' + (f.from ? 'megjelenés ' + esc(f.from) + ' után' : '') + (f.types && f.types.length ? ', ' + f.types.map(function(t){ return tn[t] || t; }).join('/') : '') +
      (f.oa ? ', csak szabadon hozzáférhető' : '') + (f.min_cited ? ', legalább ' + f.min_cited + ' hivatkozás' : '') + (f.lang ? ', nyelv: ' + esc(f.lang) : '') + (f.has_abstract ? ', csak absztraktos' : '') + ', ' + r.per_topic + ' darab</div>' +
      (r.note ? '<div class="xs" style="color:#a33">' + esc(r.note) + '</div>' : '') + '</details>';
  }).join('') : '<p class="small muted">Még nem volt keresés ezzel a sablonnal.</p>';
}

function scFilters(){
  var f = SC.f;
  $('sci-filters').innerHTML =
    '<div><label class="f" for="sci-f-topic">Témakör</label><select id="sci-f-topic"><option value="">Mind</option>' +
    scTopics().map(function(t){ return '<option value="' + esc(t.id) + '"' + (f.topic === t.id ? ' selected' : '') + '>' + esc(t.nev) + '</option>'; }).join('') + '</select></div>' +
    '<div><label class="f" for="sci-f-ai">AI-értékelés</label><select id="sci-f-ai"><option value="">Mind</option><option value="rated"' + (f.ai === 'rated' ? ' selected' : '') + '>Csak értékelt</option><option value="unrated"' + (f.ai === 'unrated' ? ' selected' : '') + '>Még nem értékelt</option></select></div>' +
    '<div><label class="f" for="sci-f-sort">Rendezés</label><select id="sci-f-sort"><option value="ai"' + (f.sort === 'ai' ? ' selected' : '') + '>AI-relevancia, majd találati sorrend</option><option value="rank"' + (f.sort === 'rank' ? ' selected' : '') + '>Találati sorrend (OpenAlex-relevancia)</option><option value="cited"' + (f.sort === 'cited' ? ' selected' : '') + '>Hivatkozások száma</option><option value="year"' + (f.sort === 'year' ? ' selected' : '') + '>Megjelenés, legújabb elöl</option></select></div>' +
    '<div style="flex:1;min-width:180px"><label class="f" for="sci-f-q">Keresés a címekben, szerzőkben, absztraktokban</label><input type="text" id="sci-f-q" value="' + esc(f.q) + '"></div>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="sci-f-rel1"' + (f.rel1 ? ' checked' : '') + '> Az 1-es relevanciájúakat is</label>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="sci-f-dis"' + (f.dis ? ' checked' : '') + '> Az elvetetteket is</label>' +
    '<button class="btn sm sec" type="button" data-sciact="csv">Letöltés CSV-ben</button>';
}

function scVisible(){
  var f = SC.f, q = f.q.trim().toLowerCase(), hiddenRel = 0, disc = 0;
  var list = SC.items.filter(function(x){
    if (f.topic && x.topic_id !== f.topic) return false;
    if (q && (x.title + ' ' + x.authors + ' ' + x.venue + ' ' + x.abstract + ' ' + (x.ai ? x.ai.cim_hu + ' ' + x.ai.osszefoglalo : '')).toLowerCase().indexOf(q) < 0) return false;
    if (f.ai === 'rated' && !x.ai_rel) return false;
    if (f.ai === 'unrated' && x.ai_rel) return false;
    if (x.status === 'elvetett' && !f.dis) { disc++; return false; }
    if (x.ai_rel === 1 && !f.rel1) { hiddenRel++; return false; }
    return true;
  });
  list.sort(function(a, b){
    if (f.sort === 'cited') return b.cited - a.cited || a.rank - b.rank;
    if (f.sort === 'year') return (b.pub_date < a.pub_date ? -1 : (b.pub_date > a.pub_date ? 1 : 0)) || a.rank - b.rank;
    if (f.sort === 'rank') return a.rank - b.rank || b.cited - a.cited;
    return b.ai_rel - a.ai_rel || a.rank - b.rank || b.cited - a.cited;
  });
  return { list: list, hiddenRel: hiddenRel, disc: disc };
}

var SC_TYPE_HU = { 'article': 'folyóiratcikk', 'review': 'áttekintő cikk', 'preprint': 'preprint', 'book-chapter': 'könyvfejezet', 'book': 'könyv', 'dissertation': 'disszertáció' };
var SC_FIELD_HU = { kutatasi_cel: 'Kutatási cél', kutatasi_kerdesek: 'Kutatási kérdések, hipotézisek', minta: 'Minta', foldrajzi_scope: 'Földrajzi kör', adat_modszertan: 'Adat és módszertan', fobb_megallapitasok: 'Főbb megállapítások' };
var SC_FIELD_ORDER = ['kutatasi_cel', 'kutatasi_kerdesek', 'minta', 'foldrajzi_scope', 'adat_modszertan', 'fobb_megallapitasok'];

function scAiHtml(x){
  var a = x.ai;
  if (!a) return '';
  var h = '<div class="sci-ai"><div class="xs muted">' + sigDots(x.ai_rel) + ' AI-relevancia ' + x.ai_rel + '/5 · az absztrakt alapján' + (x.ai_model ? ' · ' + esc(x.ai_model) : '') + '</div>';
  if (a.absztrakt_nelkul) h += '<div class="small">Ehhez a cikkhez nincs absztrakt az OpenAlexben, ezért az értékelés csak a címen alapul, a kivonatolt mezők üresek.</div>';
  if (a.indok) h += '<div class="xs muted">Indok: ' + esc(a.indok) + '</div>';
  if (a.osszefoglalo) h += '<div class="small" style="margin-top:4px"><b>Összefoglaló:</b> ' + esc(a.osszefoglalo) + '</div>';
  if (a.miert_fontos) h += '<div class="small"><b>Miért fontos:</b> ' + esc(a.miert_fontos) + '</div>';
  if (!a.absztrakt_nelkul) {
    h += '<dl>' + SC_FIELD_ORDER.map(function(k){
      var miss = (a.nem_derul_ki || []).indexOf(k) >= 0, v = a[k];
      var body = miss ? '<span class="miss">nem derül ki az absztraktból</span>' : (k === 'kutatasi_kerdesek' ? '<ul>' + v.map(function(q){ return '<li>' + esc(q) + '</li>'; }).join('') + '</ul>' : esc(v));
      return '<dt>' + esc(SC_FIELD_HU[k]) + '</dt><dd>' + body + '</dd>';
    }).join('') + '</dl>';
  }
  return h + '</div>';
}

function scItemHtml(x){
  var link = /^https?:\/\//i.test(x.link) ? '<a href="' + esc(x.link) + '" target="_blank" rel="noopener noreferrer">' + esc(x.title) + '</a>' : esc(x.title);
  var ai = x.ai;
  return '<div class="sci-item r' + (x.ai_rel || 0) + (x.status === 'elvetett' ? ' dis' : '') + '" data-scnid="' + esc(x.sci_id) + '">' +
    '<div class="ttl">' + link + '</div>' +
    (ai && ai.cim_hu ? '<div class="small" style="font-style:italic">' + esc(ai.cim_hu) + '</div>' : '') +
    '<div class="xs muted meta">' + esc(x.authors || 'szerző nélkül') + ' · ' + esc(x.venue || 'ismeretlen folyóirat') + ' · ' + (x.year || 'év nélkül') + ' · ' + esc(SC_TYPE_HU[x.type] || x.type) +
    ' · ' + x.cited + ' hivatkozás · ' + (x.is_oa ? (/^https?:\/\//i.test(x.oa_url) ? '<a href="' + esc(x.oa_url) + '" target="_blank" rel="noopener noreferrer">szabad hozzáférés</a>' : 'szabad hozzáférés') : 'nem szabad hozzáférésű') +
    (x.doi ? ' · DOI ' + esc(x.doi) : '') + ' · ' + esc(x.topic_name) + (x.lang ? ' · ' + esc(x.lang) : '') +
    (x.ai_rel ? '' : ' · <span class="tag t-mid">még nincs AI-értékelve</span>') + (x.status === 'elvetett' ? ' · <span class="tag t-lo">elvetve</span>' : '') + '</div>' +
    (x.terms && x.terms.length ? '<div class="xs muted">Találat erre: ' + x.terms.map(esc).join('; ') + '</div>' : '') +
    scAiHtml(x) +
    (x.has_abstract ? '<details style="margin-top:4px"><summary class="xs">Absztrakt (kivonat)</summary><div class="small">' + esc(x.abstract) + '</div></details>' : '<div class="xs muted">Nincs absztrakt az OpenAlexben.</div>') +
    (SC.readonly ? '' : '<div style="margin-top:4px"><button class="btn sm sec" type="button" data-sciact="rankitem">' + (x.ai_rel ? 'AI-értékelés újra' : 'AI-értékelés') + '</button> ' +
      '<button class="btn sm sec" type="button" data-sciact="' + (x.status === 'elvetett' ? 'restore' : 'discard') + '">' + (x.status === 'elvetett' ? 'Visszavétel' : 'Elvetés') + '</button></div>') + '</div>';
}

function scResults(){
  var v = scVisible();
  if (!SC.items.length) { $('sci-count').textContent = ''; $('sci-res').innerHTML = '<p class="small muted">Még nincs cikk. Indítsd el a keresést.</p>'; return; }
  var cap = 200;
  $('sci-count').textContent = v.list.length + ' cikk látszik' + (v.list.length > cap ? ' (az első ' + cap + ' jelenik meg, szűkíts vagy tölts le CSV-t)' : '') +
    (v.hiddenRel ? ', ' + v.hiddenRel + ' rejtett az 1-es relevancia miatt' : '') + (v.disc ? ', ' + v.disc + ' elvetett' : '') + '.';
  $('sci-res').innerHTML = v.list.slice(0, cap).map(scItemHtml).join('') || '<p class="small muted">A szűrés szerint nincs találat.</p>';
}

function scCsv(){
  var list = scVisible().list;
  var cols = [['Témakör', function(x){ return x.topic_name; }], ['Cím', function(x){ return x.title; }], ['Magyar cím', function(x){ return x.ai ? x.ai.cim_hu : ''; }], ['Szerzők', function(x){ return x.authors; }],
    ['Folyóirat', function(x){ return x.venue; }], ['Év', function(x){ return x.year; }], ['Típus', function(x){ return SC_TYPE_HU[x.type] || x.type; }], ['Hivatkozások', function(x){ return x.cited; }],
    ['Szabad hozzáférés', function(x){ return x.is_oa ? 'igen' : 'nem'; }], ['DOI', function(x){ return x.doi; }], ['Link', function(x){ return x.link; }], ['AI-relevancia', function(x){ return x.ai_rel || ''; }],
    ['Összefoglaló', function(x){ return x.ai ? x.ai.osszefoglalo : ''; }], ['Miért fontos', function(x){ return x.ai ? x.ai.miert_fontos : ''; }]]
    .concat(SC_FIELD_ORDER.map(function(k){ return [SC_FIELD_HU[k], function(x){
      if (!x.ai) return ''; if ((x.ai.nem_derul_ki || []).indexOf(k) >= 0) return 'nem derül ki az absztraktból';
      return k === 'kutatasi_kerdesek' ? x.ai[k].join(' | ') : x.ai[k]; }]; }))
    .concat([['Absztrakt (kivonat)', function(x){ return x.abstract; }]]);
  var q = function(v){ v = String(v == null ? '' : v); if (/^[=+\-@]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };
  var csv = '﻿' + cols.map(function(c){ return q(c[0]); }).join(';') + '\r\n' + list.map(function(x){ return cols.map(function(c){ return q(c[1](x)); }).join(';'); }).join('\r\n');
  var a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = 'tudomanyos_forrasok.csv';
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(function(){ URL.revokeObjectURL(a.href); }, 2000);
}

function scPreview(topicId){
  $('tp-pv-body').innerHTML = '<span class="spin"></span>Előnézet...';
  show('tp-pv', true);
  call('sciPreview', { tpl_id: SC.meta.tpl.tpl_id, topic_id: topicId, limit: SC.meta.rankBatch }).then(function(d){
    $('tp-pv-title').textContent = 'Mit kap a modell? (tudományos források) · ' + d.topic.nev;
    $('tp-pv-body').innerHTML = '<p class="small muted" style="margin-top:0">Pontosan ez a szöveg megy a modellnek. Nem keres a weben, csak a felsorolt cikkek megadott adataiból (köztük az absztraktból) dolgozik. Most ' + d.candidates + ' cikk kerülne beküldésre (' + d.waiting + ' vár értékelésre; egy hívásban legfeljebb ' + d.batch + '). A prompt részei: ' +
      d.parts.map(function(x){ return esc(x.label) + (x.locked ? ' (zárolt)' : ''); }).join(', ') + '. ' + (isAdmin() ? 'A részeket a Promptok fülön szerkesztheted.' : '') + '</p>' +
      '<label class="f">Rendszerüzenet</label><textarea class="pt" readonly rows="14">' + esc(d.system) + '</textarea>' +
      '<label class="f" style="margin-top:10px">Felhasználói üzenet</label><textarea class="pt" readonly rows="16">' + esc(d.user) + '</textarea>';
  }).catch(function(e){ $('tp-pv-body').innerHTML = '<div class="err">' + esc(e.message) + '</div>'; });
}

/** AI-válogatás témakörönként egymás után; körönként 8 cikk, a megadott felső korlátig. ids: egy kiválasztott cikk újraértékelése. */
function scRank(topicIds, ids){
  if (SC.busy || SC.readonly) return;
  if (!topicIds.length) { $('nw-err').textContent = 'Jelölj ki legalább egy bekapcsolt témakört.'; return; }
  $('nw-err').textContent = ''; $('sci-ai-o').textContent = '';
  var model = $('sci-model').value, maxN = Number($('sci-aimax').value) || 16, batch = SC.meta.rankBatch, cost = 0, rated = 0, errs = [], seq = Promise.resolve();
  scSetBusy(true, '');
  topicIds.forEach(function(id){
    var t = scTopics().filter(function(x){ return x.id === id; })[0], done = 0;
    var step = function(){
      $('sci-ai-o').innerHTML = '<span class="spin"></span>' + esc(t.nev) + ' értékelése (' + done + '/' + (ids ? ids.length : maxN) + ')...';
      var args = { tpl_id: SC.meta.tpl.tpl_id, topic_id: id, limit: Math.min(batch, (ids ? ids.length : maxN) - done), model: model };
      if (ids) args.ids = ids;
      return call('sciRank', args).then(function(d){
        cost += Number(d.cost_usd || 0); rated += d.ranked; done += d.requested;
        scMerge(d.items); scResults(); scTopicsRender();
        if (!ids && d.remaining > 0 && d.ranked > 0 && done < maxN) return step();
      });
    };
    seq = seq.then(step).catch(function(e){ errs.push(t.nev + ': ' + e.message); });
  });
  seq.then(function(){
    scSetBusy(false, '');
    $('sci-ai-o').textContent = rated + ' cikk értékelve, ' + cost.toFixed(3) + ' USD' + (rated ? ' (átlag ' + (cost / rated).toFixed(4) + ' USD cikkenként)' : '') + '.';
    if (errs.length) $('nw-err').textContent = errs.join(' | ');
    scTopicsRender(); scResults();
  });
}

function scSet(id, status){
  $('nw-err').textContent = '';
  call('sciSet', { sci_id: id, status: status }).then(function(){
    SC.items.forEach(function(x){ if (x.sci_id === id) x.status = status; });
    scResults(); scTopicsRender();
  }).catch(function(e){ $('nw-err').textContent = e.message; });
}

$('sci-root').addEventListener('click', function(ev){
  var sel = ev.target.closest('[data-scsel]');
  if (sel) { SC.sel[sel.getAttribute('data-scsel')] = sel.checked; return; }
  var b = ev.target.closest('[data-sciact]');
  if (!b) return;
  var act = b.getAttribute('data-sciact'), top = b.closest('[data-sctid]'), it = b.closest('[data-scnid]');
  if (act === 'csv') return scCsv();
  if (act === 'preview' && top) return scPreview(top.getAttribute('data-sctid'));
  if (SC.busy) return;
  var chosen = function(){ return scTopics().filter(function(t){ return SC.sel[t.id] && !t.ki; }).map(function(t){ return t.id; }); };
  if (act === 'searchall') return scSearch(chosen());
  if (act === 'searchone' && top) return scSearch([top.getAttribute('data-sctid')]);
  if (act === 'rankall') return scRank(chosen());
  if (act === 'rankone' && top) return scRank([top.getAttribute('data-sctid')]);
  if (act === 'rankitem' && it) { var x = SC.items.filter(function(y){ return y.sci_id === it.getAttribute('data-scnid'); })[0]; return scRank([x.topic_id], [x.sci_id]); }
  if (act === 'discard' && it) return scSet(it.getAttribute('data-scnid'), 'elvetett');
  if (act === 'restore' && it) return scSet(it.getAttribute('data-scnid'), 'aktiv');
});
$('sci-root').addEventListener('input', function(ev){
  var tid = ev.target.getAttribute && ev.target.getAttribute('data-scterms');
  if (tid) { SC.terms[tid] = ev.target.value.split('\n').map(function(l){ return l.trim(); }).filter(String); return; }
  if (ev.target.id === 'sci-f-q') { SC.f.q = ev.target.value; scResults(); }
});
$('sci-root').addEventListener('change', function(ev){
  var id = ev.target.id, ty = ev.target.getAttribute && ev.target.getAttribute('data-scty');
  if (ty) { var i = SC.o.types.indexOf(ty); if (ev.target.checked && i < 0) SC.o.types.push(ty); if (!ev.target.checked && i >= 0) SC.o.types.splice(i, 1); return; }
  if (id === 'sci-f-topic') { SC.f.topic = ev.target.value; scResults(); }
  else if (id === 'sci-f-ai') { SC.f.ai = ev.target.value; scResults(); }
  else if (id === 'sci-f-sort') { SC.f.sort = ev.target.value; scResults(); }
  else if (id === 'sci-f-rel1') { SC.f.rel1 = ev.target.checked; scResults(); }
  else if (id === 'sci-f-dis') { SC.f.dis = ev.target.checked; scResults(); }
});
