# Tudományos források: böngészős végponttól végpontig (hamis Anthropic- és OpenAlex-végponttal). Előtte: node dev/test/server.js (friss indítással).
import json, urllib.request, os, re
from playwright.sync_api import sync_playwright
LEAK = []
def fwd(route, path):
    body = route.request.post_data or ''
    if path == '/api' and ('sk-ant-STUDENT' in body or 'oa-student-key' in body): LEAK.append(body[:200])
    req = urllib.request.Request('http://127.0.0.1:8787' + path, data=body.encode(), headers={'content-type': 'application/json', 'x-api-key': route.request.headers.get('x-api-key', '')}, method='POST')
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=urllib.request.urlopen(req).read())
def oa(route):
    url = route.request.url
    r = urllib.request.urlopen('http://127.0.0.1:8787/openalex?u=' + urllib.parse.quote(url, safe=''))
    route.fulfill(status=200, content_type='application/json', headers={'access-control-allow-origin': '*'}, body=r.read())
import urllib.parse
def stats(): return json.loads(urllib.request.urlopen(urllib.request.Request('http://127.0.0.1:8787/stats', data=b'{}', method='POST')).read())
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
PAGE = '/tmp/udp_e2e_sci_page.html'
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
    pg.route('https://api.openalex.org/**', oa)
    pg.goto('file://' + PAGE)
    pg.fill('#l-user', 'hal1'); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login')
    pg.wait_for_selector('#v-app:not(.hidden)')
    pg.click('#nav-keys'); pg.fill('#k-anth', 'sk-ant-STUDENT-123'); pg.fill('#k-oa', 'oa-student-key'); pg.click('#f-keys button[type=submit]')
    # sablon és témakörterv
    pg.click('#nav button[data-tab=tpl]'); pg.wait_for_selector('#tp-list'); pg.wait_for_timeout(300)
    pg.click('#tp-new'); pg.fill('#tpf-nev', 'Doktori téma'); pg.fill('#tpf-terulet', 'élelmiszer-kiskereskedelem'); pg.fill('#tpf-szerep', 'kategóriamenedzser')
    pg.fill('#tpf-tema', 'A saját márkás termékek árazása'); pg.fill('#tpf-kulcsfogalmak', 'saját márka\nárérzékenység\ninfláció')
    pg.click('#tp-save'); pg.wait_for_selector('[data-tpact=run]'); pg.click('[data-tpact=run]'); pg.wait_for_selector('.tp-topic')
    # Hírek és szakmai források > Tudományos források
    pg.click('#nav button[data-tab=news]'); pg.wait_for_selector('#nw-mode-sci')
    pg.click('#nw-mode-sci'); pg.wait_for_selector('#sci-main:not(.hidden)')
    assert pg.is_visible('#sci-root') and not pg.is_visible('#fd-root') and not pg.is_visible('#nw-deep')
    assert pg.locator('#sci-topics .nw-topic').count() == 6
    assert pg.input_value('#sci-per') == '25' and pg.input_value('#sci-years') == '5' and pg.input_value('#sci-minc') == '0'
    assert pg.is_checked('[data-scty=article]') and pg.is_checked('[data-scty=review]') and not pg.is_checked('[data-scty=preprint]')
    assert 'saját OpenAlex-kulcsoddal' in pg.inner_text('#sci-key-h'), pg.inner_text('#sci-key-h')
    assert pg.input_value('#sci-t-' + pg.get_attribute('#sci-topics .nw-topic >> nth=0', 'data-sctid')) == 'private label pricing'
    tid0 = pg.get_attribute('#sci-topics .nw-topic >> nth=0', 'data-sctid')
    # kifejezések szerkesztése, szűrők
    pg.fill('#sci-t-' + tid0, 'private label pricing\nconsumer price sensitivity\n\n  ')
    pg.fill('#sci-per', '5'); pg.select_option('#sci-years', '3'); pg.fill('#sci-minc', '4'); pg.check('#sci-oa'); pg.uncheck('[data-scty=review]'); pg.check('[data-scty=preprint]')
    pg.click('#sci-topics .nw-topic >> nth=0 >> [data-sciact=searchone]')
    pg.wait_for_function("document.querySelector('#sci-run-o').textContent.indexOf('Kész') >= 0", timeout=20000)
    assert pg.input_value('#sci-per') == '20', 'a darabszám legalább 20'
    n = pg.locator('.sci-item').count(); assert n == 20, n
    st = stats()
    assert st['oaServer'] == 0, 'a szerver nem hívott OpenAlexet'
    q = {x['q'] for x in st['oaBrowser']}; assert q == {'private label pricing', 'consumer price sensitivity'}, q
    assert all(x['key'] == 'oa-student-key' for x in st['oaBrowser']), st['oaBrowser']
    f = urllib.parse.unquote(st['oaBrowser'][-1]['filter'])
    assert 'type:article|preprint' in f and 'is_oa:true' in f and 'cited_by_count:>3' in f, f
    assert st['oaBrowser'][-1]['per'] == 28
    log = pg.inner_text('#sci-log'); assert 'private label pricing (12)' in log and 'consumer price sensitivity (12)' in log, log
    first = pg.inner_text('.sci-item >> nth=0'); assert 'Kovács Anna; John Smith' in first and 'Journal of Retailing' in first and 'hivatkozás' in first and 'még nincs AI-értékelve' in first, first
    assert pg.locator('.sci-item a[href^="https://doi.org/10.5555/"]').count() == 20
    pg.click('.sci-item >> nth=0 >> summary'); assert 'scanner data' in pg.inner_text('.sci-item >> nth=0')
    pg.screenshot(path='s8_sci_search.png', full_page=True)
    # ismételt keresés: nincs új
    pg.click('#sci-topics .nw-topic >> nth=0 >> [data-sciact=searchone]')
    pg.wait_for_function("document.querySelector('#sci-run-o').textContent.indexOf('0 új cikk') >= 0", timeout=20000)
    assert pg.locator('.sci-item').count() == 20
    # előnézet: mit kap a modell
    pg.click('#sci-topics .nw-topic >> nth=0 >> [data-sciact=preview]'); pg.wait_for_selector('#tp-pv textarea')
    pv = pg.input_value('#tp-pv textarea >> nth=1'); assert re.search(r'\[S\d+\] Cím: Private label price study', pv) and 'Absztrakt: We study private label pricing' in pv, pv[:600]
    assert 'nem találj ki' in pg.input_value('#tp-pv textarea >> nth=0').lower() or 'Ne találj ki' in pg.input_value('#tp-pv textarea >> nth=0')
    pg.click('#tp-pv-close')
    # AI-válogatás a saját kulccsal, 8 cikk egy hívásban
    cl0 = stats()['browserClaude']
    pg.select_option('#sci-aimax', '16')
    pg.click('#sci-topics .nw-topic >> nth=0 >> [data-sciact=rankone]')
    pg.wait_for_function("document.querySelector('#sci-ai-o').textContent.indexOf('értékelve') >= 0", timeout=30000)
    assert 'cikk értékelve' in pg.inner_text('#sci-ai-o') and pg.inner_text('#sci-ai-o').startswith('16 cikk'), pg.inner_text('#sci-ai-o')
    st = stats(); assert st['browserClaude'] - cl0 == 2, st['browserClaude'] - cl0
    assert set(st['keysSeen']) == {'sk-ant-STUDENT-123'}
    t = pg.inner_text('#sci-res'); assert 'Összefoglaló:' in t and 'Kutatási kérdések, hipotézisek' in t and 'Mennyire árérzékeny a vásárló?' in t and 'Heti eladási adatok' in t, t[:800]
    assert 'nem derül ki az absztraktból' in t
    assert pg.locator('.sci-ai').count() == 12 and '4 rejtett az 1-es relevancia miatt' in pg.inner_text('#sci-count'), pg.inner_text('#sci-count')
    # AI szerinti rendezés: az 5-ös relevanciájúak elöl
    assert pg.locator('.sci-item >> nth=0 >> .sci-ai').inner_text().find('AI-relevancia 5/5') >= 0 or 'AI-relevancia 4/5' in pg.inner_text('.sci-item >> nth=0')
    pg.screenshot(path='s9_sci_ai.png', full_page=True)
    # absztrakt nélküli cikk: óvatos értékelés, üres mezők
    noabs = pg.locator('.sci-item', has_text='Nincs absztrakt az OpenAlexben')
    assert noabs.count() >= 1
    # szűrés és elvetés
    pg.select_option('#sci-f-sort', 'cited'); pg.select_option('#sci-f-ai', 'unrated'); assert pg.locator('.sci-item').count() == 4, pg.locator('.sci-item').count()
    pg.select_option('#sci-f-ai', ''); pg.fill('#sci-f-q', 'study 1 '); pg.wait_for_timeout(200); assert pg.locator('.sci-item').count() >= 1; pg.fill('#sci-f-q', '')
    pg.click('.sci-item >> nth=0 >> [data-sciact=discard]'); pg.wait_for_timeout(500); assert '1 elvetett' in pg.inner_text('#sci-count'), pg.inner_text('#sci-count')
    pg.check('#sci-f-dis'); assert pg.locator('.sci-item.dis').count() == 1
    # egy cikk újraértékelése
    pg.locator('.sci-item >> nth=1 >> [data-sciact=rankitem]').click()
    pg.wait_for_function("document.querySelector('#sci-ai-o').textContent.indexOf('1 cikk értékelve') >= 0", timeout=20000)
    with pg.expect_download() as dl: pg.click('[data-sciact=csv]')
    assert dl.value.suggested_filename == 'tudomanyos_forrasok.csv'
    csv = open(dl.value.path(), encoding='utf-8-sig').read()
    assert csv.startswith('"Témakör";"Cím";"Magyar cím"') and 'Kutatási kérdések, hipotézisek' in csv and 'nem derül ki az absztraktból' in csv, csv[:400]
    pg.click('#sci-main > details > summary'); pg.click('#sci-runs details >> nth=0 >> summary'); assert 'Kifejezések: private label pricing; consumer price sensitivity' in pg.inner_text('#sci-runs'), pg.inner_text('#sci-runs')
    # nézetváltás: a mód nem akasztja meg a többit
    pg.click('#nw-mode-feed'); assert pg.is_visible('#fd-root') and not pg.is_visible('#sci-root')
    pg.click('#nw-mode-sci'); pg.wait_for_selector('#sci-main:not(.hidden)'); assert pg.locator('.sci-item').count() >= 15
    # admin nézet: csak olvasásra
    pg.click('#b-logout'); pg.fill('#l-user', 'admin'); pg.fill('#l-pass', 'jelszo123456'); pg.click('#b-login')
    pg.wait_for_selector('#v-app:not(.hidden)'); pg.wait_for_timeout(400)
    pg.select_option('#viewSel', 'u:hal1'); pg.wait_for_timeout(600)
    pg.click('#nav button[data-tab=news]'); pg.click('#nw-mode-sci'); pg.wait_for_selector('.sci-item')
    assert 'csak olvasásra' in pg.inner_text('#sci-topics') and pg.locator('[data-sciact=discard]').count() == 0 and pg.locator('[data-sciact=rankitem]').count() == 0
    assert pg.is_disabled('#sci-searchall') and pg.is_disabled('#sci-rankall')
    pg.screenshot(path='s10_sci_admin.png', full_page=True)
    b.close()
st = stats()
print('stats', {k: v for k, v in st.items() if k != 'oaBrowser'}, 'oa kérések', len(st['oaBrowser']), 'leak', LEAK, 'errors', errs)
assert st['serverCalls'] == 0 and not LEAK and not errs
print('E2E SCI OK')
