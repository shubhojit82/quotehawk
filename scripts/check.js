import { execFileSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
for (const dir of ['public', 'public/admin', 'public/account', 'lib', 'netlify/functions']) {
  for (const f of readdirSync(dir)) {
    if (/\.m?js$/.test(f)) execFileSync(process.execPath, ['--check', `${dir}/${f}`]);
  }
}
console.log('Syntax OK');
