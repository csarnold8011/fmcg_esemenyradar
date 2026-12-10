
/* ---------- 2.0: Mélyfúrás ---------- */
var DV = { sel: {}, list: [], cur: null, data: null, busy: false, readonly: false, timer: null, web: false, focus: '' };
var DV_MAX = 6;
var DV_ROLE = { fuggo: 'függő', magyarazo: 'magyarázó', kontroll: 'kontroll', moderator: 'moderátor', mediator: 'mediátor', egyeb: 'egyéb' };

function dvEnter(){
  $('dv-err').textContent = '';
  return anLoadMeta().then(function(){ return call('dvList'); }).then(function(l){
    DV.list = l.items || []; DV.readonly = AN.readonly;
    if (anNoPlan('dv')) return;
    show('dv-setup', !DV.readonly);
    if (!DV.readonly) {
      FLT_ON.dv = dvListRender; fltRender('dv'); fltDisable('dv', DV.busy);
      modelSelect('dv-model', AN.meta.defaultModel);
      $('dv-focus').value = DV.focus; $('dv-web').checked = DV.web;
    }
    dvListRender(); dvHist();
    if (!DV.cur && DV.list.length) return dvOpen(DV.list[0].dv_id, true);
    dvRenderOut();
  }).catch(function(e){ $('dv-err').textContent = e.message; });
}
function dvKeys(){ return Object.keys(DV.sel); }
function dvListRender(){
  var f = FLT.dv, items = (f && f.stats && f.stats.items) || [], n = dvKeys().length;
  $('dv-selcount').textContent = '(' + n + ' / ' + DV_MAX + ')';
  $('dv-sel').innerHTML = n ? dvKeys().map(function(k){
    return '<span class="tag t-topic" style="margin:0 6px 4px 0">' + esc(DV.sel[k].title) + ' <a href="#" data-dvdrop="' + esc(k) + '" aria-label="Kijelölés törlése" style="text-decoration:none">×</a></span>';
  }).join('') : '<span class="muted">Még nincs kijelölt tétel. Jelölj ki a lenti listából.</span>';
  $('dv-list').innerHTML = items.length ? items.map(function(x){
    var k = x.kind + ':' + x.ref, on = !!DV.sel[k], full = !on && n >= DV_MAX;
    return '<label class="it" style="grid-template-columns:26px auto 1fr;cursor:pointer' + (full ? ';opacity:.5' : '') + '"><input type="checkbox" data-dvk="' + esc(k) + '"' + (on ? ' checked' : '') + (full ? ' disabled' : '') + '><span class="tag ' + AN_KIND[x.kind][1] + '">' + esc(AN_KIND[x.kind][0]) + '</span><span>' + esc(x.title) +
      ' <span class="xs muted">· ' + esc(x.topic) + ' · ' + x.rel + '/5' + (x.date ? ' · ' + esc(x.date) : '') + ' · ' + esc(x.basis) + '</span></span></label>';
  }).join('') : '<p class="small muted">A beállított szűrőkkel nincs AI-val értékelt tétel. Értékelj a Hírek és szakmai források fülön, vagy lazíts a szűrőn.</p>';
  dvBtns();
}
function dvBtns(){
  var ok = dvKeys().length >= 1;
  $('dv-run').disabled = DV.busy || DV.readonly || !ok;
  $('dv-preview').disabled = DV.busy || DV.readonly || !ok;
}
function dvArgs(){
  return { tpl_id: AN.meta.tpl.tpl_id, items: dvKeys().map(function(k){ return { kind: DV.sel[k].kind, ref: DV.sel[k].ref }; }),
    focus: $('dv-focus').value, use_web: $('dv-web').checked, model: $('dv-model').value };
}
function dvHist(){
  $('dv-hist').innerHTML = DV.list.length ? DV.list.map(function(x){
    return '<div class="tp-item' + (x.dv_id === DV.cur ? ' on' : '') + '" data-dvopen="' + esc(x.dv_id) + '" tabindex="0" role="button"><div class="tp-name">' + esc(x.cim || 'Mélyfúrás') + '</div><div class="xs muted">' +
      esc(huDate(x.created_at) + ' ' + String(x.created_at).slice(11, 16)) + ' · ' + x.item_count + ' tétel' + (x.params && x.params.use_web ? ', webkereséssel' : '') + ' · ' + x.valtozok + ' változó · ' + esc(x.model) + ' · ' + anFmtCost(x.cost_usd) + '</div></div>';
  }).join('') : '<p class="small muted">Még nincs mélyfúrás ezzel a sablonnal.</p>';
}
function dvOpen(id, quiet){
  if (!quiet) $('dv-err').textContent = '';
  return call('dvGet', { dv_id: id }).then(function(d){ DV.cur = id; DV.data = d; dvRenderOut(); dvHist(); })
    .catch(function(e){ $('dv-err').textContent = e.message; });
}
function dvRun(){
  if (DV.busy || DV.readonly || !dvKeys().length) return;
  $('dv-err').textContent = '';
  DV.busy = true; fltDisable('dv', true); dvBtns();
  var t0 = Date.now(), web = $('dv-web').checked;
  var tick = function(){ $('dv-run-o').innerHTML = '<span class="spin"></span>A mélyfúrás készül (' + (web ? 'webkereséssel általában 2-4 perc' : 'általában 1-2 perc') + ')... ' + Math.round((Date.now() - t0) / 1000) + ' mp'; };
  tick(); DV.timer = setInterval(tick, 1000);
  call('dvRun', dvArgs()).then(function(d){
    DV.cur = d.dv.dv_id; DV.data = d;
    DV.list.unshift({ dv_id: d.dv.dv_id, created_at: d.dv.created_at, cim: d.content.cim, item_count: d.dv.item_count, params: d.dv.params, valtozok: d.content.kutatasi_valtozok.length, model: d.dv.model, cost_usd: d.dv.cost_usd });
    dvRenderOut(); dvHist();
    $('dv-run-o').textContent = 'Kész: ' + anFmtCost(d.dv.cost_usd) + ', ' + Math.round(d.dv.ms / 1000) + ' mp.';
  }).catch(function(e){ $('dv-err').textContent = e.message; $('dv-run-o').textContent = ''; })
    .then(function(){ clearInterval(DV.timer); DV.busy = false; fltDisable('dv', false); dvBtns(); });
}
function dvPreview(){ anPvOpen('Mélyfúrás', call('dvPreview', dvArgs()), 'A kijelölt tételek szövege (cikkszöveg vagy absztrakt) kerül a modellhez. '); }

function dvDocHtml(){
  var d = DV.data, c = d.content, src = d.sources, p = d.dv.params || {};
  var h = '<article class="card brief an-doc">';
  h += '<div class="profile"><b>' + esc(AN.meta.tpl.name) + '</b> · ' + d.dv.item_count + ' tétel · ' + (p.use_web ? 'webkereséssel' : 'webkeresés nélkül') + (p.focus ? ' · fókusz: ' + esc(p.focus) : '') +
    '<br>' + esc(huDate(d.dv.created_at) + ' ' + String(d.dv.created_at).slice(11, 16)) + ' · ' + anMetaLine(d.dv) + '</div>';
  h += '<h2>' + esc(c.cim) + '</h2><p class="lead">' + esc(c.osszegzes) + '</p>';
  if (c._csonka) h += '<div class="kt-warn">A modell válasza hossza miatt megszakadt, ezért a mélyfúrás hiányos lehet. Jelölj ki kevesebb tételt, és futtasd újra.</div>';
  if (c._hianyzo_tetel) h += '<p class="xs muted">A modell ' + c._hianyzo_tetel + ' kijelölt tételhez nem adott érvényes kivonatot.</p>';
  h += '<h3>Tételek</h3>' + c.tetelek.map(function(t){
    var s = src[t.forras - 1]; if (!s) return '';
    return '<div class="an-th"><h4><span class="muted">[' + t.forras + ']</span> <a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + '</a> <span class="tag ' + AN_KIND[s.kind][1] + '">' + esc(AN_KIND[s.kind][0]) + '</span></h4>' +
      '<p class="small">' + esc(t.kivonat) + '</p>' + (t.kulcsallitasok.length ? '<ul class="small">' + t.kulcsallitasok.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
      (t.miert_fontos ? '<p class="small"><b>Miért fontos:</b> ' + esc(t.miert_fontos) + '</p>' : '') + (t.bizonyitek ? '<p class="xs muted">Alap: ' + esc(t.bizonyitek) + '</p>' : '') + '</div>';
  }).join('');
  var ov = c.osszevetes;
  if (ov.egyezesek.length || ov.ellentmondasok.length) h += '<h3>Összevetés</h3><div class="an-two small"><div><div class="rb-lbl">Miben egyeznek</div><ul>' + (ov.egyezesek.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') || '<li class="muted">nincs</li>') +
    '</ul></div><div><div class="rb-lbl">Miben mondanak ellent</div><ul>' + (ov.ellentmondasok.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') || '<li class="muted">nincs</li>') + '</ul></div></div>';
  if (c.kapcsolodo_forrasok.length) h += '<h3>Kapcsolódó források (webkereséssel találta a modell)</h3><ul class="small">' + c.kapcsolodo_forrasok.map(function(w){
    return '<li><a href="' + esc(safeUrl(w.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(w.cim) + '</a> <span class="xs muted">' + esc(w.kiado) + (w.datum ? ' · ' + esc(w.datum) : '') + '</span>' + (w.mire_jo ? '<div class="xs">' + esc(w.mire_jo) + '</div>' : '') + '</li>'; }).join('') + '</ul>' +
    '<p class="xs muted">Ezeket a modell találta meg a keresésben, de nem szerepelnek a gyűjtött listán: a felhasználás előtt nyisd meg és ellenőrizd őket.</p>';
  else if (p.use_web) h += '<h3>Kapcsolódó források</h3><p class="small muted">A webkeresés nem hozott ellenőrizhető, új forrást.' + (c._elvetett_web ? ' (' + c._elvetett_web + ' jelzett oldalt a rendszer elvetett, mert nem szerepelt a keresési eredményekben, vagy már a kijelölt tételek között volt.)' : '') + '</p>';
  h += '<h3>Kutatási változók</h3>' + (c.kutatasi_valtozok.length ? '<div class="tablewrap"><table><thead><tr><th>Változó</th><th>Szerep</th><th>Mérés</th><th>Tételek</th></tr></thead><tbody>' + c.kutatasi_valtozok.map(function(v){
    return '<tr><td><b>' + esc(v.valtozo) + '</b></td><td>' + esc(DV_ROLE[v.szerep] || v.szerep) + '</td><td>' + esc(v.meres) + '</td><td>' + anRefs(src, v.forras) + '</td></tr>'; }).join('') + '</tbody></table></div>' : '<p class="small muted">A tételek alapján a modell nem javasolt változót.</p>');
  if (c.nyitott_kerdesek.length) h += '<h3>Nyitott kérdések</h3><ul class="small">' + c.nyitott_kerdesek.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>';
  h += '<h3>Korlátok</h3><p class="small">' + esc(c.korlatok) + '</p><h3>Forráslista</h3>' + anSourceList(src.map(function(x){ return Object.assign({ title_orig: '' }, x); }));
  h += '<div class="row noprint" style="margin-top:12px"><button class="btn sec sm" type="button" data-dvact="print">Nyomtatás vagy PDF</button>' +
    (DV.readonly ? '' : '<button class="btn sm" type="button" data-dvact="toan">Tovább az Elemzéshez (ez a mélyfúrás bekerül)</button>') + '</div></article>';
  return h;
}
function dvRenderOut(){ $('dv-out').innerHTML = DV.data && DV.data.content ? dvDocHtml() : ''; }

$('t-dv').addEventListener('click', function(ev){
  var g = ev.target.closest('[data-goto]');
  if (g) { ev.preventDefault(); var tb = document.querySelector('[data-tab="' + g.getAttribute('data-goto') + '"]'); if (tb) tb.click(); return; }
  var dr = ev.target.closest('[data-dvdrop]');
  if (dr) { ev.preventDefault(); delete DV.sel[dr.getAttribute('data-dvdrop')]; dvListRender(); return; }
  var o = ev.target.closest('[data-dvopen]');
  if (o) { if (!DV.busy) dvOpen(o.getAttribute('data-dvopen')); return; }
  var b = ev.target.closest('[data-dvact]');
  if (!b) return;
  var act = b.getAttribute('data-dvact');
  if (act === 'run') dvRun(); else if (act === 'preview') dvPreview(); else if (act === 'print') window.print();
  else if (act === 'toan') { var tb2 = document.querySelector('[data-tab="an"]'); if (tb2) tb2.click(); }
});
$('t-dv').addEventListener('change', function(ev){
  var t = ev.target, k = t.getAttribute && t.getAttribute('data-dvk');
  if (k) {
    if (t.checked) { var x = ((FLT.dv && FLT.dv.stats && FLT.dv.stats.items) || []).filter(function(i){ return i.kind + ':' + i.ref === k; })[0]; if (x && dvKeys().length < DV_MAX) DV.sel[k] = { kind: x.kind, ref: x.ref, title: x.title }; }
    else delete DV.sel[k];
    dvListRender(); return;
  }
  if (t.id === 'dv-web') DV.web = t.checked;
});
$('dv-focus').addEventListener('input', function(){ DV.focus = $('dv-focus').value; });
$('dv-flt').addEventListener('change', function(ev){ fltChange('dv', ev); });
$('dv-flt').addEventListener('click', function(ev){ if (ev.target.getAttribute && ev.target.getAttribute('data-fk') === 'runsclear') fltChange('dv', ev); });
$('dv-flt').addEventListener('input', function(ev){ if (ev.target.type === 'number') fltChange('dv', ev); });
