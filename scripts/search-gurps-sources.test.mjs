import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { searchCorpus } from "./search-gurps-sources.mjs";

test("searches terms case-insensitively and reports physical PDF page boundaries",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gurps-corpus-"));
 try {
  fs.mkdirSync(path.join(dir,"text"));
  fs.writeFileSync(path.join(dir,"text","book.txt"),"Первая страница\fDanger Sense — Чувство опасности\fТретья страница","utf8");
  const results=searchCorpus(dir,"danger sense",{context:20});
  assert.equal(results.length,1);
  assert.equal(results[0].pdfPage,2);
  assert.equal(results[0].matched,2);
  assert.match(results[0].excerpt,/Чувство опасности/);
 } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test("returns no results when terms do not occur",()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gurps-corpus-"));
 try {
  fs.mkdirSync(path.join(dir,"text"));
  fs.writeFileSync(path.join(dir,"text","book.txt"),"Одна страница\fДругая страница","utf8");
  assert.deepEqual(searchCorpus(dir,"несуществующий термин"),[]);
 } finally { fs.rmSync(dir,{recursive:true,force:true}); }
});

test("rejects an empty query and a missing corpus",()=>{
 assert.throws(()=>searchCorpus("/path/that/does/not/exist","тест"),/Каталог корпуса не найден/);
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),"gurps-corpus-"));
 try { fs.mkdirSync(path.join(dir,"text")); assert.throws(()=>searchCorpus(dir,"   "),/Укажите поисковый запрос/); }
 finally { fs.rmSync(dir,{recursive:true,force:true}); }
});
