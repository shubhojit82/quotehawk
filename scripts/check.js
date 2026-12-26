const fs = require('fs');
const html = fs.readFileSync('public/index.html', 'utf8');
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
if (!scripts.length) throw new Error('No script found in public/index.html');
scripts.forEach((m) => new Function(m[1])); // throws on a syntax error
console.log('JavaScript syntax OK');
