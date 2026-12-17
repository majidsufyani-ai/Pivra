"""Type-check, bundle and inline the app into docs/index.html (served by GitHub Pages)."""
import subprocess
subprocess.run(['npx', 'tsc', '-p', '.'], check=True)
subprocess.run(['npx', 'esbuild', 'src/main.ts', '--bundle', '--minify', '--format=iife', '--target=es2019', '--outfile=dist/app.js'], check=True)
html = open('src/index.html').read()
js = open('dist/app.js').read()
assert '/*APP*/' in html
import time
html = html.replace('__BUILD__', str(int(time.time())))
open('docs/index.html', 'w').write(html.replace('/*APP*/', js.replace('</script', '<\\/script')))
print('built docs/index.html', len(js), 'bytes of JS')
