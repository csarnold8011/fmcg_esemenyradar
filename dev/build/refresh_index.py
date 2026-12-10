import sys, os, subprocess
# Az index-dev.html frissítése a build/ forrásblokkjaival (az alap-index nincs a repóban, ezért a már beillesztett blokkokat cseréli).
# Használat: python3 refresh_index.py <index.html> <régi git revízió> [kimenet]
# A régi blokkot a megadott revízió fájljaiból állítja össze, és pontosan egyszer keresi meg az indexben; az újat a munkakönyvtárból.
p = sys.argv[1]; rev = sys.argv[2]; out = sys.argv[3] if len(sys.argv) > 3 else p
D = os.path.dirname(os.path.abspath(__file__))
REPO = subprocess.check_output(['git', '-C', D, 'rev-parse', '--show-toplevel'], text=True).strip()
def R_new(f):
    fp = os.path.join(D, f)
    return open(fp, encoding='utf-8').read() if os.path.exists(fp) else ''
def R_old(f):
    r = subprocess.run(['git', '-C', REPO, 'show', rev + ':dev/build/' + f], capture_output=True, text=True)
    return r.stdout if r.returncode == 0 else ''
def blocks(R):
    return {
        'css': R('news.css') + R('feed.css') + R('sci.css'),
        'html': R('news.html').replace('<!--FEED-->', R('feed.html')).replace('<!--SCI-->', R('sci.html')),
        'js': R('news.js') + R('feed.js') + R('sci.js'),
    }
SW_OLD = "if (S.tab === 'news') { NW.sel = null; FD.sel = null; nwEnter(); }"
SW_NEW = "if (S.tab === 'news') { NW.sel = null; FD.sel = null; SC.sel = null; SC.terms = {}; SC.log = null; nwEnter(); }"
s = open(p, encoding='utf-8').read()
old, new = blocks(R_old), blocks(R_new)
for k in ('css', 'html', 'js'):
    if old[k] == new[k]: print(k, 'változatlan'); continue
    n = s.count(old[k]); assert n == 1, (k, n)
    s = s.replace(old[k], new[k]); print(k, 'cserélve')
if SW_NEW not in s:
    assert s.count(SW_OLD) == 1; s = s.replace(SW_OLD, SW_NEW); print('nézetváltás frissítve')
open(out, 'w', encoding='utf-8').write(s)
print('kész ->', out)
