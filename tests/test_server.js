'use strict';
const assert=require('assert');
const http=require('http');
const fs=require('fs'),os=require('os'),path=require('path');
const fixture=fs.mkdtempSync(path.join(os.tmpdir(),'zona-http-test-'));
for(const name of ['server.js','native-sources.js'])fs.copyFileSync(path.join(__dirname,'../src',name),path.join(fixture,name));
fs.mkdirSync(path.join(fixture,'www/player'),{recursive:true});
fs.writeFileSync(path.join(fixture,'www/index.html'),'<script src="/guard.js"></script>');
fs.writeFileSync(path.join(fixture,'www/player/index.html'),'<script src="/player/loader.js"></script>');
const api=require(path.join(fixture,'server.js'));
async function get(port,path,headers,method) {
  return new Promise(function(resolve,reject){
    http.request({host:'127.0.0.1',port:port,path:path,method:method||'GET',headers:headers||{}},function(r){
      const b=[];r.on('data',function(c){b.push(c);});r.on('end',function(){resolve({status:r.statusCode,headers:r.headers,body:Buffer.concat(b).toString()});});
    }).on('error',reject).end();
  });
}
api.createServer(0,async function(error,server){
  if(error)throw error;
  try {
    const port=server.address().port;
    const home=await get(port,'/');assert.strictEqual(home.status,200);assert(home.body.includes('/guard.js'));assert(!home.body.includes('mc.yandex.ru'));
    const spa=await get(port,'/movies');assert.strictEqual(spa.status,200);assert.strictEqual(spa.headers['x-content-type-options'],'nosniff');assert(spa.headers['content-security-policy']);
    const spaHead=await get(port,'/movies',{},'HEAD');assert.strictEqual(spaHead.status,200);assert.strictEqual(spaHead.body,'');
    const player=await get(port,'/player/');assert.strictEqual(player.status,200);assert(player.body.includes('/player/loader.js'));
    assert.strictEqual((await get(port,'/__proxy?url='+encodeURIComponent('https://127.0.0.1/private'))).status,403);
    assert.strictEqual((await get(port,'/__proxy?url='+encodeURIComponent('https://169.254.169.254/latest/meta-data'))).status,403);
    assert.strictEqual((await get(port,'/__proxy?url='+encodeURIComponent('http://example.com'))).status,403);
    assert.strictEqual((await get(port,'/%2e%2e%2fserver.js')).status,403);
    assert.strictEqual((await get(port,'/',{Host:'other.example'})).status,403);
    assert.strictEqual((await get(port,'/',{Origin:'https://other.example'})).status,403);
    const ad=await get(port,'/__proxy?url='+encodeURIComponent('https://mc.yandex.ru/watch/123'));assert.strictEqual(ad.status,200);assert(ad.body.includes('<VAST'));
    [ '10.0.0.1','127.0.0.1','192.168.1.1','172.16.1.1','169.254.169.254','100.64.1.1','224.0.0.1','::1' ].forEach(function(ip){assert(!api.publicIPv4(ip),ip);});
    assert(api.publicIPv4('8.8.8.8'));
    console.log('LOCAL_CHECKS_OK: frontend/player assets; telemetry removed; ad request empty; private targets, traversal and hostile origins refused');
  }catch(e){console.error(e);process.exitCode=1;}finally{server.close(function(){fs.rmSync(fixture,{recursive:true,force:true});});}
});
