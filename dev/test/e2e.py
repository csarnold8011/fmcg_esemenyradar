import json, urllib.request, sys, os, re
from playwright.sync_api import sync_playwright
LEAK = []
def fwd(route, path):
    body = route.request.post_data or ''
    if 'sk-ant-STUDENT' in body and path == '/api': LEAK.append(body[:200])
    req = urllib.request.Request('http://127.0.0.1:8787' + path, data=body.encode(), headers={'content-type': 'application/json', 'x-api-key': route.request.headers.get('x-api-key', '')}, method='POST')
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=urllib.request.urlopen(req).read())
def stats(): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8787/stats', data=b'{}', method='POST')).read())
# Az index-dev.html másolata teszt /exec címmel (a képek és a lap a /tmp mappába kerülnek)
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PAGE = '/tmp/udp_e2e_page.html'
open(PAGE, 'w', encoding='utf-8').write(re.sub(r"var API_URL = '[^']*';", "var API_URL = 'https://script.google.com/macros/s/TEST/exec';", open(os.path.join(ROOT, 'index-dev.html'), encoding='utf-8').read()))
os.chdir('/tmp')
errs = []
with sync_playwright() as p:
    b = p.chromium.launch()
    pg = b.new_page(viewport={'width': 1400, 'height': 1000})
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.on('dialog', lambda d: d.accept())
    pg.route('https://script.google.com/**', lambda r: fwd(r, '/api'))
    pg.route('https://api.anthropic.com/**', lambda r: fwd(r, '/claude'))
    pg.goto('file://' + PAGE)
    pg.fill('#l-user', 'hal1'); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login')
    pg.wait_for_selector('#v-app:not(.hidden)')
    pg.click('#nav-keys'); pg.fill('#k-anth', 'sk-ant-STUDENT-123'); pg.click('#f-keys button[type=submit]')
    pg.click('#nav button[data-tab=tpl]')
    pg.wait_for_selector('#tp-list')
    pg.wait_for_timeout(400)
    pg.click('#tp-new')
    pg.fill('#tpf-nev', 'Doktori téma')
    pg.fill('#tpf-terulet', 'élelmiszer-kiskereskedelem')
    pg.fill('#tpf-szerep', 'kategóriamenedzser egy hazai kereskedelmi hálózatnál')
    pg.fill('#tpf-tema', 'A saját márkás termékek árazása és a fogyasztói árérzékenység infláció idején')
    pg.fill('#tpf-kulcsfogalmak', 'saját márka\nárérzékenység\ninfláció\npromóció')
    pg.fill('#tpf-nem_erdekli', 'e-kereskedelmi logisztika')
    pg.click('#tpf-nyelvek label:has-text("német")')
    pg.screenshot(path='s1_form.png', full_page=True)
    pg.click('#tp-save')
    pg.wait_for_selector('[data-tpact=run]')
    assert 'Aktív sablon' in pg.inner_text('#tp-active'), pg.inner_text('#tp-active')
    pg.click('[data-tpact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    pv = pg.input_value('#tp-pv textarea >> nth=1')
    assert 'Kulcsfogalmak: saját márka; árérzékenység; infláció; promóció' in pv and 'magyar, angol, német' in pv, pv
    pg.screenshot(path='s2_preview.png'); pg.click('#tp-pv-close')
    pg.click('[data-tpact=run]'); pg.wait_for_selector('.tp-topic')
    assert pg.locator('.tp-topic').count() == 6
    pg.screenshot(path='s3_plan.png', full_page=True)
    # kézi szerkesztés + mentés
    pg.fill('#tpt-0-nev', 'Árszabályozás és árrésstop')
    pg.fill('#tpt-0-n', '15')
    assert 'El nem mentett' in pg.inner_text('#tp-dirty')
    pg.click('[data-tpi="1"] [data-tpact=up]')
    pg.click('#tp-plan-save'); pg.wait_for_timeout(500)
    assert pg.input_value('#tpt-1-nev') == 'Árszabályozás és árrésstop', pg.input_value('#tpt-1-nev')
    assert pg.input_value('#tpt-1-n') == '15'
    # egy témakör újragenerálása indoklással
    pg.click('[data-tpi="1"] [data-tpact=regen1]'); pg.fill('#tpt-1-why', 'legyen benne az uniós szabályozás is')
    pg.click('[data-tpi="1"] [data-tpact=preview1]'); pg.wait_for_selector('#tp-pv textarea')
    assert 'uniós szabályozás is' in pg.input_value('#tp-pv textarea >> nth=1'); pg.click('#tp-pv-close')
    pg.click('[data-tpi="1"] [data-tpact=regen1go]'); pg.wait_for_function("document.querySelector('#tpt-1-nev') && document.querySelector('#tpt-1-nev').value === 'Uniós árszabályozás'")
    assert pg.input_value('#tpt-1-n') == '15', 'a forrásszám megmarad'
    # teljes újragenerálás indoklással
    pg.click('.tp-regen summary'); pg.fill('#tp-why', 'kevésbé hírszerű')
    pg.click('.tp-regen [data-tpact=run]'); pg.wait_for_function("document.querySelector('#tp-msg').textContent.indexOf('Kész') >= 0")
    assert '2 korábbi változat' in pg.inner_text('#tp-plan') or 'korábbi változat' in pg.inner_text('#tp-plan')
    # második sablon, aktiválás
    pg.click('[data-tpact=copy]'); pg.wait_for_timeout(400)
    assert pg.locator('.tp-item').count() == 2
    pg.click('[data-tpact=activate]'); pg.wait_for_timeout(400)
    assert '(másolat)' in pg.inner_text('#tp-active')
    pg.screenshot(path='s4_two.png', full_page=True)
    # --- Hírek és szakmai források (a másolat sablon aktív, a terv a másolatban is megvan)
    pg.click('#nav button[data-tab=news]'); pg.wait_for_selector('#fd-topics .nw-topic'); pg.wait_for_timeout(300)
    assert '(másolat)' in pg.inner_text('#nw-active')
    # --- Napi hírfolyam (alapértelmezett nézet): ingyenes gyűjtés, szerver oldali RSS, AI nélkül
    assert pg.is_visible('#fd-root') and not pg.is_visible('#nw-deep')
    assert pg.locator('#fd-topics .nw-topic').count() == 6
    assert 'még nincs bekapcsolva' in pg.inner_text('#fd-s-info')
    pg.select_option('#fd-days', '2')
    pg.click('#fd-collect'); pg.wait_for_function("document.querySelector('#fd-run-o').textContent.indexOf('Kész') >= 0", timeout=20000)
    assert pg.locator('.fd-item').count() >= 2 and 'Saját márka árak emelkednek' in pg.inner_text('#fd-res')
    assert 'Webáruház akció' not in pg.inner_text('#fd-res'), 'a kizárás működik'
    assert pg.is_visible('#fd-log table'); assert 'nincs' in pg.inner_text('#fd-log')
    pg.click('#fd-runs summary >> nth=0') if False else None
    pg.click('#fd-main details.card summary'); assert 'kézi' in pg.inner_text('#fd-runs')
    # ütemezés mentése
    pg.check('#fd-s-on'); pg.select_option('#fd-s-freq', 'hetente'); assert pg.is_visible('#fd-s-wd'); pg.select_option('#fd-s-hour', '6'); pg.click('#fd-s-save')
    pg.wait_for_function("document.querySelector('#fd-s-info').textContent.indexOf('be van kapcsolva') >= 0")
    # AI-válogatás egy témakörre (a böngészőből, a hallgató kulcsával)
    pg.click('#fd-topics .nw-topic >> nth=0 >> [data-fdact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    assert 'Jelöltek (azonosító | cím | kiadó | dátum)' in pg.input_value('#tp-pv textarea >> nth=1'); pg.click('#tp-pv-close')
    pg.click('#fd-topics .nw-topic >> nth=0 >> [data-fdact=rankone]')
    pg.wait_for_function("document.querySelector('#fd-ai-o').textContent.indexOf('értékelve') >= 0", timeout=20000)
    assert 'AI-relevancia 5/5' in pg.inner_text('#fd-res') and 'Fontos a témához' in pg.inner_text('#fd-res')
    assert 'Magyar cím a találathoz' in pg.inner_text('#fd-res'), 'magyar címfordítás az eredeti alatt'
    # elolvasás: Bing-eredetű találat (közvetlen link): előnézet, szöveg letöltése AI nélkül, összefoglalás a böngészőből
    B = '.fd-item:has([data-fdact=deep])'
    assert pg.locator(B).count() >= 1 and 'Bing' in pg.inner_text('#fd-res') and 'Google' in pg.inner_text('#fd-res')
    pg.click(B + ' >> nth=0 >> [data-fdact=deeppv]'); pg.wait_for_selector('#tp-pv textarea')
    assert 'A hírgyűjtő kivonata:' in pg.input_value('#tp-pv textarea >> nth=1'); pg.click('#tp-pv-close')
    pg.click(B + ' >> nth=0 >> [data-fdact=deep]')
    pg.wait_for_function("document.querySelector('#fd-deep-o').textContent.indexOf('elolvasva') >= 0", timeout=20000)
    assert 'Magyar összefoglaló a szövegből.' in pg.inner_text('#fd-res') and pg.locator('#fd-res a:has-text("Eredeti cikk")').count() == 1
    # külön nézet az elolvasott cikkeknek
    pg.click('#nw-mode-read'); assert pg.is_visible('#rd-root') and not pg.is_visible('#fd-root')
    assert 'Magyar összefoglaló a szövegből.' in pg.inner_text('#rd-res') and 'Eredeti cikk megnyitása' in pg.inner_text('#rd-res')
    with pg.expect_download() as dl1: pg.click('[data-fdact=rdcsv]')
    assert dl1.value.suggested_filename == 'elolvasott_cikkek.csv'
    pg.click('#nw-mode-feed')
    pg.click('.fd-item >> nth=1 >> [data-fdact=discard]'); pg.wait_for_timeout(400)
    assert '1 elvetett' in pg.inner_text('#fd-count')
    with pg.expect_download() as dl0: pg.click('[data-fdact=csv]')
    assert dl0.value.suggested_filename == 'hirfolyam.csv'
    pg.screenshot(path='s7_feed.png', full_page=True)
    # --- AI mély keresés
    pg.click('#nw-mode-deep'); assert pg.is_visible('#nw-deep') and not pg.is_visible('#fd-root')
    assert pg.locator('#nw-deep .nw-topic').count() == 6
    pg.click('#nw-deep .nw-topic >> nth=0 >> [data-nwact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    npv = pg.input_value('#tp-pv textarea >> nth=1')
    assert 'Időablak: csak a' in npv and 'Kiinduló keresőkifejezések' in npv, npv
    assert not re.search(r'Kiinduló keresőkifejezések[^\n]*20\d\d', npv)
    pg.click('#tp-pv-close')
    pg.click('#nw-deep .nw-topic >> nth=0 >> [data-nwact=runone]')
    pg.wait_for_function("document.querySelector('#nw-run-o').textContent.indexOf('Kész') >= 0", timeout=20000)
    assert pg.locator('.nw-item').count() == 3 and pg.locator('.nw-item:visible').count() == 2, pg.locator('.nw-item').count()   # kettő látszik; a dátum nélküli összecsukott blokkban van, az 1-es rejtett
    txt = pg.inner_text('#nw-res')
    assert 'Dátum bizonytalan (1)' in txt and 'rejtett az 1-es relevancia miatt' in pg.inner_text('#nw-count')
    assert 'a forrás nem szerepelt a keresési eredményekben' in pg.inner_text('#nw-log') or pg.locator('#nw-log details').count() == 1
    pg.click('#nw-log summary'); assert 'a forrás nem szerepelt' in pg.inner_text('#nw-log')
    pg.check('#nw-f-rel1'); assert 'Hír 4' in pg.inner_text('#nw-res')
    pg.click('.nw-item >> nth=0 >> [data-nwact=discard]'); pg.wait_for_timeout(400)
    assert '1 elvetett' in pg.inner_text('#nw-count')
    pg.screenshot(path='s6_news.png', full_page=True)
    with pg.expect_download() as dl: pg.click('[data-nwact=csv]')
    csv = open(dl.value.path(), encoding='utf-8-sig').read(); assert csv.startswith('"Témakör";"Cím"') and 'Hír 2' in csv
    pg.click('#nw-runs-d summary'); assert 'Megnézem' in pg.inner_text('#nw-runs')
    st = stats()
    # admin nézet: a hallgató sablonjai csak olvasásra
    pg.click('#b-logout'); pg.fill('#l-user', 'admin'); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login')
    pg.wait_for_selector('#v-app:not(.hidden)'); pg.wait_for_timeout(500)
    pg.click('#nav button[data-tab=tpl]'); pg.wait_for_timeout(400)
    assert 'Még nincs sablonod' in pg.inner_text('#tp-list')
    pg.select_option('#viewSel', 'u:hal1'); pg.wait_for_timeout(800)
    assert pg.locator('.tp-item').count() == 2 and pg.is_visible('#tp-ro') and not pg.is_visible('#tp-new')
    assert pg.locator('#tp-save').count() == 0 and pg.locator('#tpt-0-nev').is_disabled()
    pg.click('[data-tpact=preview]'); pg.wait_for_selector('#tp-pv textarea'); pg.click('#tp-pv-close')
    pg.click('#nav button[data-tab=news]'); pg.click('#nw-mode-feed'); pg.wait_for_selector('.fd-item'); pg.wait_for_timeout(300)
    assert 'csak olvasásra' in pg.inner_text('#fd-topics') and pg.locator('[data-fdact=collect]').is_disabled() and pg.locator('[data-fdact=discard]').count() == 0
    pg.click('#nw-mode-deep'); pg.wait_for_selector('.nw-item'); pg.wait_for_timeout(300)
    assert 'csak olvasásra' in pg.inner_text('#nw-topics') and pg.locator('[data-nwact=runone]').count() == 0 and pg.locator('[data-nwact=discard]').count() == 0
    assert pg.is_disabled('#nw-runall')
    pg.screenshot(path='s5_admin.png', full_page=True)
    b.close()
print('stats', st, 'leak', LEAK, 'errors', errs)
assert st['serverCalls'] == 0 and st['browserClaude'] == 6 and set(st['keysSeen']) == {'sk-ant-STUDENT-123'} and not LEAK and not errs
print('E2E OK')
