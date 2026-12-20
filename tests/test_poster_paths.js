'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert'),path=require('path'),child=require('child_process');
const window={location:new URL('http://127.0.0.1:38291/')};
function XHR(){}XHR.prototype.open=function(){};
vm.runInNewContext(fs.readFileSync(path.join(__dirname,'../src/guard.js'),'utf8'),{window,URL,XMLHttpRequest:XHR});
const rewrite=window.__codexPosterURL;
for(const url of ['https://img2.zonapic.com/images/film_240/1234/1234567.jpg','https://img2.zonapic.com/images/backdrop_1920/1234/1234567.jpg','https://img1.zonafilm.ru/images/film_240/1/123.jpg']){
 const next=rewrite(url),parsed=new URL(next);assert.strictEqual(parsed.origin,window.location.origin);assert.strictEqual(parsed.pathname,'/__proxy');assert.strictEqual(parsed.searchParams.get('client'),'catalog');assert.strictEqual(parsed.searchParams.get('url'),url);assert.strictEqual(rewrite(next),next);
}
for(const url of [null,undefined,'','/assets/logoForCover.png','data:image/png;base64,AA==','https://zonapic.com.evil.example/images/a.jpg','https://example.com/images/a.jpg','https://img1.zonapic.com/api/1','http://img1.zonapic.com/images/a.jpg'])assert.strictEqual(rewrite(url),url);
if(!fs.existsSync(path.join(__dirname,'../build/service/www/assets'))){if(process.argv.includes('--require-build'))throw new Error('Pinned build required');console.log('SKIP_PINNED_FRONTEND: build not staged');}
else for(const file of ['index-Cpjlhl1y.js','index-legacy-CuxpQadQ.js']){const text=fs.readFileSync(path.join(__dirname,'../build/service/www/assets',file),'utf8');assert.strictEqual(text.split('e=window.__codexPosterURL(e);t=window.__codexPosterURL(t);').length-1,1,file);const check=child.spawnSync(process.execPath,['--check','--input-type=module'],{input:text,encoding:'utf8'});assert.strictEqual(check.status,0,(check.stderr||'').slice(-1200));}
console.log('POSTER_PATHS_OK: poster/backdrop scope, fallback, idempotency, both frontend builds');
