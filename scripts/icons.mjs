// Builds public/icons/<SYMBOL>.svg from two open icon sets:
//   @web3icons/core (MIT)  — primary, ~1,800 tokens
//   cryptocurrency-icons (CC0) — fills the gaps
import { readdirSync, readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const out = 'public/icons';
if (existsSync(out)) rmSync(out, { recursive: true });
mkdirSync(out, { recursive: true });

const w3 = 'node_modules/@web3icons/core/dist/svgs/tokens/background';
let n = 0;
for (const f of readdirSync(w3).filter(f => f.endsWith('.svg.js'))) {
  const mod = await import(pathToFileURL(join(process.cwd(), w3, f)).href);
  const sym = f.replace('.svg.js', '').toUpperCase();
  writeFileSync(join(out, sym + '.svg'), mod.default.replace(/ class="web3icons"/, ''));
  n++;
}
const ci = 'node_modules/cryptocurrency-icons/svg/color';
let m = 0;
for (const f of readdirSync(ci).filter(f => f.endsWith('.svg'))) {
  const sym = f.replace('.svg', '').toUpperCase();
  if (!/^[A-Z0-9]+$/.test(sym) || existsSync(join(out, sym + '.svg'))) continue;
  writeFileSync(join(out, sym + '.svg'), readFileSync(join(ci, f)));
  m++;
}
writeFileSync(join(out, 'LICENSES.txt'),
  'Token icons from @web3icons/core (MIT License, https://github.com/0xa3k5/web3icons)\n' +
  'and cryptocurrency-icons (CC0 1.0, https://github.com/spothq/cryptocurrency-icons).\n');
console.log(`icons: ${n} from web3icons, ${m} from cryptocurrency-icons`);
