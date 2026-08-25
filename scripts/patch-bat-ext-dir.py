import io, os
os.chdir(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
p = os.path.join('scripts', 'start-debug-chrome.bat')
raw = open(p, 'rb').read()
old = ('set "EXT_DIR=C:\\Users\\86135\\Desktop\\' + '简历一键填入插件' + '\\dist"').encode('gbk')
new = b'set "EXT_DIR=C:\\resume-ext-dist"'
assert old in raw, 'old EXT_DIR line not found'
raw = raw.replace(old, new)
open(p, 'wb').write(raw)
print('patched ok')
