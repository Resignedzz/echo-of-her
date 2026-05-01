import urllib.request, ssl, json

ctx = ssl.create_default_context()

url = 'https://registry.npmmirror.com/three/0.183.2'
req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0'})
resp = urllib.request.urlopen(req, timeout=15, context=ctx)
data = json.loads(resp.read())

dist = data.get('dist', {})
files = data.get('files', {})
print('dist keys:', list(dist.keys()))
print()
print('Top-level files:', list(files.keys())[:20])
print()

# Check build directory
if 'build' in files:
    print('build/ contents:', list(files['build'].keys()))
if 'dist' in files:
    print('dist/ contents:', list(files['dist'].keys()))
