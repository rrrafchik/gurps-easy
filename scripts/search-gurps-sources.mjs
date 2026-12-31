#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');
const corpusDir = path.resolve(process.env.GURPS_SOURCE_CORPUS || path.join(root, 'source-corpus'));
const args = process.argv.slice(2);
const query = args.filter(x => !x.startsWith('--')).join(' ').trim();
const limitArg = args.find(x => x.startsWith('--limit='));
const limit = Math.max(1, Math.min(100, Number(limitArg?.split('=')[1] || 20)));
const contextArg = args.find(x => x.startsWith('--context='));
const context = Math.max(0, Math.min(500, Number(contextArg?.split('=')[1] || 180)));

if (!query || !fs.existsSync(corpusDir)) {
  console.error('Использование: node scripts/search-gurps-sources.mjs "запрос" [--limit=20] [--context=180]');
  console.error(`Каталог корпуса не найден: ${corpusDir}`);
  console.error('Распакуйте архив gurps_source_corpus_batch1.zip в корень проекта как source-corpus/ либо задайте GURPS_SOURCE_CORPUS.');
  process.exit(2);
}

const terms = query.toLocaleLowerCase('ru-RU').split(/\\s+/).filter(Boolean);
const textDir = path.join(corpusDir, 'text');
if (!fs.existsSync(textDir)) {
  console.error(`В каталоге корпуса отсутствует text/: ${textDir}`);
  process.exit(2);
}
const files = fs.readdirSync(textDir).filter(name => name.endsWith('.txt')).sort();
const results = [];
for (const filename of files) {
  const full = path.join(textDir, filename);
  const pages = fs.readFileSync(full, 'utf8').split('\\f');
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i].replace(/\\r/g, '');
    const lower = page.toLocaleLowerCase('ru-RU');
    const positions = terms.map(term => lower.indexOf(term));
    const matched = positions.filter(pos => pos >= 0).length;
    if (!matched) continue;
    const first = Math.min(...positions.filter(pos => pos >= 0));
    const start = Math.max(0, first - context);
    const end = Math.min(page.length, first + context + query.length);
    const excerpt = page.slice(start, end).replace(/\\s+/g, ' ').trim();
    results.push({ filename, pdfPage: i + 1, matched, total: terms.length, excerpt });
  }
}
results.sort((a,b) => b.matched-a.matched || a.filename.localeCompare(b.filename) || a.pdfPage-b.pdfPage);
console.log(`Запрос: ${query}\\nФайлов: ${files.length}; совпадений по страницам: ${results.length}\\n`);
for (const item of results.slice(0, limit)) {
  console.log(`[${item.matched}/${item.total}] ${item.filename} — PDF p.${item.pdfPage}`);
  console.log(item.excerpt || '(совпадение без извлекаемого контекста)');
  console.log('');
}
if (!results.length) process.exitCode = 1;
