/* ---------- 2.0: Kutatási terv ---------- */
var KT = { src: 'an', anId: '', cons: '', list: [], cur: null, data: null, busy: false, run: {}, err: {}, readonly: false, timer: null };
var KT_CODES = ['A', 'B', 'C'];
var KT_FEAS = { jo: ['Jól megvalósítható', 't-ok'], kozepes: ['Közepesen megvalósítható', 't-mid'], nehez: ['Nehezen megvalósítható', 't-hi'] };
var KT_PH = ['Az A opció kidolgozása', 'A B opció kidolgozása', 'A C opció kidolgozása'];

function ktEnter(){
  $('kt-err').textContent = '';
  return anLoadMeta().then(function(){ return call('plList'); }).then(function(l){
    KT.list = l.items || []; KT.readonly = AN.readonly;
    if (anNoPlan('kt')) return;
    if (!AN.list.length) KT.src = 'direct';
    if (KT.src === 'an' && (!KT.anId || !AN.list.some(function(x){ return x.an_id === KT.anId; }))) KT.anId = AN.list.length ? AN.list[0].an_id : '';
    show('kt-setup', !KT.readonly);
    if (!KT.readonly) {
      FLT_ON.kt = ktBtns; ktRenderSetup();
      modelSelect('kt-model', AN.meta.defaultModel);
      $('kt-cons').value = KT.cons;
    }
    ktHist(); ktBtns();
    if (!KT.cur && KT.list.length) return ktOpen(KT.list[0].pl_id, true);
    ktRenderOut();
  }).catch(function(e){ $('kt-err').textContent = e.message; });
}
function ktFromAnalysis(anId){
  KT.src = 'an'; KT.anId = anId; KT.cur = null; KT.data = null; KT.run = {}; KT.err = {};
  var tb = document.querySelector('[data-tab="kt"]'); if (tb) tb.click();
}
function ktRenderSetup(){
  var hasAn = AN.list.length > 0;
  $('kt-srcsel').innerHTML = '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="radio" name="kt-src" value="an"' + (KT.src === 'an' ? ' checked' : '') + (hasAn ? '' : ' disabled') + '> Kész elemzésből (ajánlott)</label>' +
    '<label class="small" style="display:flex;gap:6px;align-items:center"><input type="radio" name="kt-src" value="direct"' + (KT.src === 'direct' ? ' checked' : '') + '> Közvetlenül a gyűjtött anyagból</label>' +
    (hasAn ? '' : '<span class="xs muted">Még nincs elemzésed, ezért a terv közvetlenül a gyűjtésből készül. Az elemzés külön fülön készíthető.</span>');
  show('kt-an-box', KT.src === 'an'); show('kt-flt', KT.src === 'direct');
  if (KT.src === 'an') {
    var cur = AN.list.filter(function(x){ return x.an_id === KT.anId; })[0], p = (cur && cur.params) || {};
    $('kt-an-box').innerHTML = '<label class="f" for="kt-an">Az elemzés</label><select id="kt-an">' + AN.list.map(function(x){
      return '<option value="' + esc(x.an_id) + '"' + (x.an_id === KT.anId ? ' selected' : '') + '>' + esc(huDate(x.created_at) + ' ' + String(x.created_at).slice(11, 16) + ' · ' + (x.cim || 'Elemzés') + ' · ' + x.item_count + ' forrás') + '</option>';
    }).join('') + '</select><div class="mhelp">A terv ennek az elemzésnek a forráslistáját és számozását használja, így a hivatkozások a két oldalon egyeznek.' +
      (cur ? ' Az elemzés ' + cur.item_count + ' forrásból készült, AI-relevancia legalább ' + esc(p.min_rel) + '/5.' : '') + '</div>';
  } else { fltRender('kt'); fltDisable('kt', KT.busy); }
}
function ktBtns(){
  var ok = KT.src === 'an' ? !!KT.anId : !!(FLT.kt && FLT.kt.stats && FLT.kt.stats.used >= AN.meta.minSources);
  $('kt-create').disabled = KT.busy || KT.readonly || !ok;
  $('kt-preview').disabled = KT.busy || KT.readonly || !ok;
}
function ktArgs(){
  var base = { tpl_id: AN.meta.tpl.tpl_id, constraints: $('kt-cons').value, model: $('kt-model').value };
  return KT.src === 'an' ? Object.assign(base, { an_id: KT.anId }) : Object.assign(fltArgs('kt'), base);
}
function ktHist(){
  $('kt-hist').innerHTML = KT.list.length ? KT.list.map(function(x){
    var n = ['opcioA', 'opcioB', 'opcioC'].filter(function(k){ return x.parts && x.parts[k]; }).length;
    return '<div class="tp-item' + (x.pl_id === KT.cur ? ' on' : '') + '" data-ktopen="' + esc(x.pl_id) + '" tabindex="0" role="button"><div class="tp-name">' + esc(x.cim || 'Kutatási terv') + '</div><div class="xs muted">' +
      esc(huDate(x.created_at) + ' ' + String(x.created_at).slice(11, 16)) + ' · ' + x.item_count + ' forrás · ' + n + '/3 opció' + (x.parts && x.parts.osszehasonlitas ? ', összehasonlítással' : '') + ' · ' + esc(x.model) + ' · ' + anFmtCost(x.cost_usd) + '</div></div>';
  }).join('') : '<p class="small muted">Még nincs kutatási terv ezzel a sablonnal.</p>';
}
function ktOpen(id, quiet){
  if (!quiet) $('kt-err').textContent = '';
  return call('plGet', { pl_id: id }).then(function(d){
    KT.cur = id; KT.data = d; KT.run = {}; KT.err = {}; ktRenderOut(); ktHist();
  }).catch(function(e){ $('kt-err').textContent = e.message; });
}
function ktMine(){ return KT.data && S.user && KT.data.pl.owner === S.user.u && !KT.readonly; }

/** A terv három lépése egymás után: váz, az opciók párhuzamosan, összehasonlítás. Bármelyik lépés külön újraindítható. */
function ktCreate(){
  if (KT.busy || KT.readonly) return;
  $('kt-err').textContent = '';
  KT.busy = true; KT.cur = null; KT.data = null; KT.run = { base: true }; KT.err = {};
  if (KT.src === 'direct') fltDisable('kt', true);
  ktBtns(); ktRenderOut(); ktHist();
  var t0 = Date.now();
  var tick = function(){ $('kt-run-o').innerHTML = '<span class="spin"></span>' + Math.round((Date.now() - t0) / 1000) + ' mp'; };
  tick(); KT.timer = setInterval(tick, 1000);
  call('plBase', ktArgs()).then(function(d){
    KT.data = { pl: d.pl, base: d.base, sources: d.sources, parts: {} }; KT.cur = d.pl.pl_id; KT.run = {};
    KT.list.unshift({ pl_id: d.pl.pl_id, cim: d.base.cim, created_at: d.pl.created_at, item_count: d.pl.item_count, model: d.pl.model, cost_usd: d.pl.cost_usd, parts: {} });
    ktRenderOut(); ktHist();
    return Promise.all([0, 1, 2].map(function(i){ return ktPart(i, false); }));
  }).then(function(){
    if (KT.data && ktAllOptions() && !KT.data.parts.osszehasonlitas) return ktCompare(false);
  }).catch(function(e){ KT.run = {}; $('kt-err').textContent = e.message; ktRenderOut(); })
    .then(function(){ clearInterval(KT.timer); $('kt-run-o').textContent = ''; KT.busy = false; fltDisable('kt', false); ktBtns(); ktRenderOut(); ktRefreshList(); });
}
function ktAllOptions(){ return KT.data && ['opcioA', 'opcioB', 'opcioC'].every(function(k){ return !!KT.data.parts[k]; }); }
function ktPart(i, refresh){
  var part = 'opcio' + KT_CODES[i];
  KT.run[part] = true; delete KT.err[part]; ktRenderOut();
  return call('plOption', { pl_id: KT.cur, idx: i, model: $('kt-model').value, refresh: !!refresh }).then(function(r){
    KT.data.parts[r.part] = r.result;
    if (r.compare_dropped) delete KT.data.parts.osszehasonlitas;
  }).catch(function(e){ KT.err[part] = e.message; }).then(function(){ KT.run[part] = false; ktRenderOut(); });
}
function ktCompare(refresh){
  KT.run.osszehasonlitas = true; delete KT.err.osszehasonlitas; ktRenderOut();
  return call('plCompare', { pl_id: KT.cur, model: $('kt-model').value, refresh: !!refresh }).then(function(r){ KT.data.parts[r.part] = r.result; })
    .catch(function(e){ KT.err.osszehasonlitas = e.message; }).then(function(){ KT.run.osszehasonlitas = false; ktRenderOut(); });
}
function ktRefreshList(){ call('plList').then(function(l){ KT.list = l.items || []; ktHist(); }).catch(function(){}); }
function ktPreview(key, idx){
  var args = { key: key, tpl_id: AN.meta.tpl.tpl_id };
  var title;
  if (key === 'pl_base') { Object.assign(args, ktArgs()); delete args.model; title = 'Kutatási terv: közös rész és az opciók váza'; }
  else { args.pl_id = KT.cur; args.idx = idx; title = key === 'pl_option' ? 'Kutatási terv: ' + KT_CODES[idx] + ' opció kidolgozása' : 'Kutatási terv: összehasonlítás'; }
  anPvOpen(title, call('plPreview', args), key === 'pl_base' ? 'A megszorításaid és a forráslista (vagy a kész elemzés kivonata) kerül bele. ' : '');
}

function ktOptHtml(i){
  var b = KT.data.base, o = b.opciok[i], part = 'opcio' + KT_CODES[i], pp = KT.data.parts[part], d = pp && pp.content, src = KT.data.sources, refs = function(ns){ return anRefs(src, ns); };
  var rec = KT.data.parts.osszehasonlitas && KT.data.parts.osszehasonlitas.content.ajanlas.valasztott_kod === o.kod;
  var h = '<section class="kt-opt' + (rec ? ' rec' : '') + '" id="kt-o-' + o.kod + '"><div class="pp-h" style="justify-content:space-between"><h2 style="margin:0"><span class="kt-badge">' + o.kod + '</span>' + esc(o.nev) + (rec ? ' <span class="tag t-ok">Ajánlott</span>' : '') + '</h2><span class="row noprint">' +
    (d ? '<span class="tag ' + KT_FEAS[d.megvalosithatosag][1] + '">' + KT_FEAS[d.megvalosithatosag][0] + '</span>' : '') +
    (ktMine() && pp && !KT.run[part] && !KT.busy ? '<button type="button" class="btn sm sec" data-ktact="refresh" data-i="' + i + '">Újragenerálás</button>' : '') +
    (KT.data && !KT.readonly ? '<button type="button" class="btn sm sec" data-ktact="pvopt" data-i="' + i + '">Mit kap a modell?</button>' : '') + '</span></div>';
  h += '<p class="small" style="margin:4px 0"><b>Irány:</b> ' + esc(o.irany) + ' <span class="tag t-topic">' + esc(o.modszertani_megkozelites) + '</span> ' + refs(o.forrasok) + '</p>';
  if (KT.run[part]) h += '<p class="dd-run"><span class="spin"></span>' + esc(KT_PH[i]) + ' folyamatban (általában 1-2 perc)</p>';
  if (KT.err[part]) h += '<div class="err">' + esc(KT.err[part]) + ' <button type="button" class="btn sm sec noprint" data-ktact="retry" data-i="' + i + '">Újra</button></div>';
  if (!d) return h + '</section>';
  h += '<dl class="kt-m"><dt>Cél</dt><dd>' + esc(d.cel) + '</dd></dl>';
  h += '<div class="rb-lbl">Kutatási kérdések</div><ol class="small">' + d.kutatasi_kerdesek.map(function(q){ return '<li>' + esc(q) + '</li>'; }).join('') + '</ol>';
  h += '<div class="rb-lbl">Hipotézisek</div>' + (d.hipotezisek.length ? '<ul class="small">' + d.hipotezisek.map(function(x){ return '<li>' + esc(x.hipotezis) + (x.kerdes ? ' <span class="xs muted">(a(z) ' + x.kerdes + '. kérdéshez)</span>' : '') + '</li>'; }).join('') + '</ul>' :
    '<p class="small muted">Ennél az opciónál nincs hipotézis' + (d.hipotezis_megjegyzes ? ': ' + esc(d.hipotezis_megjegyzes) : '.') + '</p>');
  var m = d.modszertan;
  h += '<div class="rb-lbl">Módszertan</div><dl class="kt-m"><dt>Terv</dt><dd>' + esc(m.terv) + '</dd><dt>Minta</dt><dd>' + esc(m.minta) + '</dd><dt>Adat</dt><dd>' + esc(m.adat) + '</dd><dt>Elemzés</dt><dd>' + esc(m.elemzes) + '</dd><dt>Érvényesség</dt><dd>' + esc(m.ervenyesseg) + '</dd></dl>';
  h += '<div class="rb-lbl">Induló források (a gyűjtött listából)</div>' + (d.indulo_forrasok.length ? '<ul class="small">' + d.indulo_forrasok.map(function(x){
    var s = src[x.forras - 1]; return s ? '<li><a href="' + esc(safeUrl(s.url)) + '" target="_blank" rel="noopener noreferrer">' + esc(s.title) + '</a> <span class="xs muted">[' + x.forras + '] ' + esc(AN_KIND[s.kind][0]) + '</span><div class="xs">' + esc(x.mire_jo) + '</div></li>' : ''; }).join('') + '</ul>' :
    '<p class="small muted">Ehhez az opcióhoz a gyűjtött források közül a modell nem jelölt meg induló forrást.</p>');
  h += '<div class="rb-lbl">Keresési irányok (nem források, ezeket neked kell megkeresni és ellenőrizni)</div>' + (d.keresesi_iranyok.length ? d.keresesi_iranyok.map(function(x){
    return '<div class="kt-dir"><b>' + esc(x.kifejezes) + '</b>' + (x.hol ? ' <span class="xs muted">· ' + esc(x.hol) + '</span>' : '') + (x.miert ? '<div class="xs">' + esc(x.miert) + '</div>' : '') + '</div>'; }).join('') : '<p class="small muted">nincs</p>');
  var k = d.varhato_kontribucio;
  h += '<div class="rb-lbl">Várható hozzájárulás</div><div class="an-two small"><div><b>Elméleti</b><br>' + esc(k.elmeleti) + '</div><div><b>Módszertani</b><br>' + esc(k.modszertani) + '</div><div><b>Gyakorlati</b><br>' + esc(k.gyakorlati) + '</div></div>';
  h += '<div class="rb-lbl">Kockázatok és enyhítésük</div><ul class="small">' + d.kockazatok.map(function(x){ return '<li>' + esc(x.kockazat) + (x.enyhites ? ' <span class="muted">Enyhítés:</span> ' + esc(x.enyhites) : '') + '</li>'; }).join('') + '</ul>';
  if (d.megvalosithatosag_indoklas) h += '<p class="xs muted">Megvalósíthatóság: ' + esc(d.megvalosithatosag_indoklas) + '</p>';
  if (d._csonka) h += '<div class="kt-warn">A modell válasza hossza miatt megszakadt, az opció hiányos lehet. Az Újragenerálás gombbal újra kérhető.</div>';
  return h + '<p class="xs muted noprint" style="margin-bottom:0">' + anMetaLine(pp) + '</p></section>';
}
function ktCompareHtml(){
  var pp = KT.data.parts.osszehasonlitas, run = KT.run.osszehasonlitas, err = KT.err.osszehasonlitas, b = KT.data.base;
  var h = '<section class="kt-cmpbox"><div class="pp-h" style="justify-content:space-between"><h2 style="margin:0">Összehasonlítás és ajánlás</h2><span class="row noprint">' +
    (ktMine() && pp && !run && !KT.busy ? '<button type="button" class="btn sm sec" data-ktact="refreshcmp">Újragenerálás</button>' : '') +
    (!KT.readonly && KT.data ? '<button type="button" class="btn sm sec" data-ktact="pvcmp">Mit kap a modell?</button>' : '') + '</span></div>';
  if (run) h += '<p class="dd-run"><span class="spin"></span>Az összehasonlítás készül</p>';
  if (err) h += '<div class="err">' + esc(err) + ' <button type="button" class="btn sm sec noprint" data-ktact="cmp">Újra</button></div>';
  if (!pp) {
    if (!run && !err) h += '<p class="small muted">Az összehasonlítás a három opció kidolgozása után készül el' + (ktAllOptions() && ktMine() && !KT.busy ? '. <button type="button" class="btn sm noprint" data-ktact="cmp">Összehasonlítás indítása</button>' : '.') + '</p>';
    return h + '</section>';
  }
  var c = pp.content, rec = c.ajanlas.valasztott_kod, lead = c.legtobb_pont || [];
  h += '<div class="tablewrap"><table class="kt-cmp"><thead><tr><th>Szempont</th>' + c.ertekelesek.map(function(e, i){
    return '<th class="' + (e.kod === rec ? 'recc' : '') + '">' + e.kod + ' · ' + esc(b.opciok[i].nev) + (e.kod === rec ? ' (ajánlott)' : '') + '</th>'; }).join('') + '</tr></thead><tbody>' +
    c.szempontok.map(function(s){
      return '<tr><th scope="row">' + esc(s.label) + '</th>' + c.ertekelesek.map(function(e){
        var x = e.pontok.filter(function(p){ return p.szempont === s.id; })[0] || { pont: 3, megjegyzes: '', hianyzott: true };
        return '<td class="pt p' + x.pont + (e.kod === rec ? ' recc' : '') + '"><b>' + x.pont + (x.hianyzott ? '*' : '') + '</b><span class="xs">' + esc(x.megjegyzes) + '</span></td>'; }).join('') + '</tr>'; }).join('') +
    '<tr class="tot"><th scope="row">Összpont (6-30)</th>' + c.ertekelesek.map(function(e){ return '<td class="pt' + (e.kod === rec ? ' recc' : '') + '"><b>' + e.osszpont + '</b>' + (lead.indexOf(e.kod) >= 0 ? '<span class="xs">a legtöbb pont</span>' : '') + '</td>'; }).join('') + '</tr></tbody></table></div>';
  h += '<p class="xs muted">A pontszámokat az AI adta (5 = kedvező minden szempontnál, az időigénynél a rövid, a kockázatnál az alacsony kockázat), az összpontot a rendszer számolja egyenlő súllyal.' +
    (c.ertekelesek.some(function(e){ return e.pontok.some(function(p){ return p.hianyzott; }); }) ? ' A *-gal jelölt pont hiányzott vagy érvénytelen volt, 3-asként számolt.' : '') + '</p>';
  h += '<div class="an-two small">' + c.ertekelesek.map(function(e, i){
    return '<div><b>' + e.kod + ' erősségei</b><ul>' + (e.erossegek.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') || '<li class="muted">nincs</li>') + '</ul><b>Gyengeségei</b><ul>' + (e.gyengesegek.map(function(x){ return '<li>' + esc(x) + '</li>'; }).join('') || '<li class="muted">nincs</li>') + '</ul></div>'; }).join('') + '</div>';
  var a = c.ajanlas;
  h += '<div class="kt-rec"><b>Ajánlás: ' + a.valasztott_kod + ' opció (' + esc(b.opciok[KT_CODES.indexOf(a.valasztott_kod)].nev) + ').</b> ' + esc(a.indoklas) +
    (a.mikor_mas ? '<div class="small" style="margin-top:6px"><b>Mikor lehet jobb a másik:</b> ' + esc(a.mikor_mas) + '</div>' : '') +
    (a.kombinacio ? '<div class="small" style="margin-top:6px"><b>Összekapcsolás:</b> ' + esc(a.kombinacio) + '</div>' : '') + '</div>';
  if (a.elter_az_osszponttol) h += '<div class="kt-warn">Az ajánlás nem a legtöbb pontot kapott opcióra esik (' + lead.join(', ') + '). Az indoklás magyarázhatja, de mérlegeld az összpontszámot is.</div>';
  return h + '</section>';
}
function ktRenderOut(){
  var el = $('kt-out');
  if (!KT.data) { el.innerHTML = KT.run.base ? '<div class="card"><p class="dd-run"><span class="spin"></span>A terv váza készül: közös rész és a három opció (általában 1-2 perc)</p></div>' : ''; return; }
  var d = KT.data, b = d.base, pl = d.pl, src = d.sources, refs = function(ns){ return anRefs(src, ns); };
  var h = '<article class="card brief an-doc">';
  h += '<div class="profile"><b>' + esc(AN.meta.tpl.name) + '</b> · ' + (pl.an_id ? 'kész elemzésből' : 'közvetlenül a gyűjtésből') + ' · ' + pl.item_count + ' forrás' +
    '<br>' + esc(huDate(pl.created_at) + ' ' + String(pl.created_at).slice(11, 16)) + ' · ' + anMetaLine(pl) + (pl.constraints ? '<br><b>Megszorítások:</b> ' + esc(pl.constraints) : '<br><b>Megszorítások:</b> nincs megadva') + '</div>';
  h += '<h2>' + esc(b.cim) + '</h2><p class="lead">' + esc(b.bevezetes) + '</p>';
  h += '<h3>Forrásösszefoglaló</h3><p class="small">' + esc(b.forrasosszefoglalo) + ' ' + refs(b.forrasosszefoglalo_forrasok) + '</p>';
  h += '<h3>Kutatási rés</h3>' + ((b.kutatasi_res || []).length ? '<ul>' + b.kutatasi_res.map(function(x){ return '<li><b>' + esc(x.res) + '</b> ' + esc(x.indoklas) + ' ' + refs(x.forrasok) + '</li>'; }).join('') + '</ul>' : '<p class="small muted">nincs</p>');
  if (b._azonos_modszer) h += '<div class="kt-warn">Két opció módszertani megközelítése lényegében megegyezik. Új terv készítésével más irányok kérhetők, vagy a megszorításokban jelezhető, milyen módszertani családot szeretnél.</div>';
  h += '<h3>A három opció röviden</h3><div class="tablewrap"><table><thead><tr><th>Opció</th><th>Irány</th><th>Módszertani megközelítés</th><th>Röviden</th></tr></thead><tbody>' + b.opciok.map(function(o){
    return '<tr><td><b><a href="#kt-o-' + o.kod + '">' + o.kod + '</a></b></td><td>' + esc(o.nev) + '</td><td>' + esc(o.modszertani_megkozelites) + '</td><td>' + esc(o.egy_mondatban) + '</td></tr>'; }).join('') + '</tbody></table></div>';
  [0, 1, 2].forEach(function(i){ h += ktOptHtml(i); });
  h += ktCompareHtml();
  h += '<h3>Korlátok</h3><p class="small">' + esc(b.korlatok) + '</p>';
  h += '<h3>Forráslista</h3>' + anSourceList(src);
  h += '<div class="row noprint" style="margin-top:12px"><button class="btn sec sm" type="button" data-ktact="print">Nyomtatás vagy PDF</button></div></article>';
  el.innerHTML = h;
}

$('t-kt').addEventListener('click', function(ev){
  var g = ev.target.closest('[data-goto]');
  if (g) { ev.preventDefault(); var tb = document.querySelector('[data-tab="' + g.getAttribute('data-goto') + '"]'); if (tb) tb.click(); return; }
  var o = ev.target.closest('[data-ktopen]');
  if (o) { if (!KT.busy) ktOpen(o.getAttribute('data-ktopen')); return; }
  var b = ev.target.closest('[data-ktact]');
  if (!b) return;
  var act = b.getAttribute('data-ktact'), i = Number(b.getAttribute('data-i'));
  if (act === 'create') ktCreate();
  else if (act === 'preview') ktPreview('pl_base');
  else if (act === 'print') window.print();
  else if (act === 'pvopt') ktPreview('pl_option', i);
  else if (act === 'pvcmp') ktPreview('pl_compare');
  else if (act === 'retry') { ktPart(i, false).then(function(){ if (ktAllOptions() && !KT.data.parts.osszehasonlitas && !KT.run.osszehasonlitas) return ktCompare(false); }); }
  else if (act === 'refresh') { if (window.confirm('Biztosan újragenerálod a(z) ' + KT_CODES[i] + ' opciót? Új API-hívás indul, az eredmény felülírja a mostanit, és az összehasonlítás is törlődik.')) ktPart(i, true); }
  else if (act === 'cmp') ktCompare(false);
  else if (act === 'refreshcmp') { if (window.confirm('Biztosan újragenerálod az összehasonlítást? Új API-hívás indul.')) ktCompare(true); }
});
$('t-kt').addEventListener('keydown', function(ev){
  if (ev.key !== 'Enter' && ev.key !== ' ') return;
  var o = ev.target.closest && ev.target.closest('[data-ktopen]');
  if (o) { ev.preventDefault(); if (!KT.busy) ktOpen(o.getAttribute('data-ktopen')); }
});
$('t-kt').addEventListener('change', function(ev){
  var t = ev.target;
  if (t.name === 'kt-src') { KT.src = t.value; ktRenderSetup(); ktBtns(); return; }
  if (t.id === 'kt-an') { KT.anId = t.value; ktRenderSetup(); ktBtns(); }
});
$('kt-cons').addEventListener('input', function(){ KT.cons = $('kt-cons').value; });
$('kt-flt').addEventListener('change', function(ev){ fltChange('kt', ev); });
$('kt-flt').addEventListener('click', function(ev){ if (ev.target.getAttribute && ev.target.getAttribute('data-fk') === 'runsclear') fltChange('kt', ev); });
$('kt-flt').addEventListener('input', function(ev){ if (ev.target.type === 'number') fltChange('kt', ev); });
