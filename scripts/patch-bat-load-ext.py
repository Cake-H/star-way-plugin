import os
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
p = os.path.join('scripts', 'start-debug-chrome.bat')
raw = open(p, 'rb').read()
old = b'--no-first-run --no-default-browser-check'
new = (b'--disable-features=DisableLoadExtensionCommandLineSwitch '
       b'--no-first-run --no-default-browser-check')
if new in raw:
    print('already patched')
elif old in raw:
    open(p, 'wb').write(raw.replace(old, new))
    print('patched ok')
else:
    raise SystemExit('anchor not found')
