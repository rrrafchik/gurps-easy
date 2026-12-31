#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export function searchCorpus(corpusDir, query, { limit = 20, context = 180 } = {}) {
 const textDir = path.join(corpusDir, "text");
 if (!query.trim()) throw new Error("Укажите поисковый запрос");
 if (!fs.existsSync(textDir)) throw new Error(`Каталог корпуса не найден: ${textDir}`);
 const terms = query.toLocaleLowerCase("ru-RU").split(/\s+/).filter(Boolean);
 const files = fs.readdirSync(textDir).filter(name => name.endsWith(".txt")).sort();
 const results = [];
 for (const filename of files) {
  const pages = fs.readFileSync(path.join(textDir, filename), "utf8").split("\f");
  for (let i = 0; i < pages.length; i++) {
   const page = pages[i].replace(/\r/g, "");
   const lower = page.toLocaleLowerCase("ru-RU");
   const positions = terms.map(term => lower.indexOf(term));
   const matched = positions.filter(pos => pos >= 0).length;
   if (!matched) continue;
   const first = Math.min(...positions.filter(pos => pos >= 0));
   const start = Math.max(0, first - context);
   const end = Math.min(page.length, first + context + query.length);
   results.push({ filename, pdfPage: i + 1, matched, total: terms.length, excerpt: page.slice(start, end).replace(/\s+/g, " ").trim() });
  }
 }
 return results.sort((a,b) => b.matched-a.matched || a.filename.localeCompare(b.filename) || a.pdfPage-b.pdfPage).slice(0, Math.max(1,Math.min(100,limit)));
}

function main() {
 const here=path.dirname(fileURLToPath(import.meta.url));
 const root=path.resolve(here,"..");
 const args=process.argv.slice(2);
 const query=args.filter(x=>!x.startsWith("--")).join(" ").trim();
 const corpusDir=path.resolve(process.env.GURPS_SOURCE_CORPUS || path.join(root,"source-corpus"));
 const limit=Number(args.find(x=>x.startsWith("--limit="))?.split("=")[1] || 20);
 const context=Number(args.find(x=>x.startsWith("--context="))?.split("=")[1] || 180);
 if(!query){console.error('Использование: node scripts/search-gurps-sources.mjs "запрос" [--limit=20] [--context=180]');process.exitCode=2;return;}
 try {
  const results=searchCorpus(corpusDir,query,{limit,context});
  console.log(`Запрос: ${query}\nСовпадений среди выбранных страниц: ${results.length}\n`);
  for(const item of results){console.log(`[${item.matched}/${item.total}] ${item.filename} — PDF p.${item.pdfPage}`);console.log(item.excerpt || "(совпадение без извлекаемого контекста)");console.log("");}
  if(!results.length) process.exitCode=1;
 } catch(error){console.error(error.message);process.exitCode=2;}
}
if(process.argv[1] && import.meta.url===pathToFileURL(path.resolve(process.argv[1])).href) main();
