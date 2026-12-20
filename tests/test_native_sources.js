'use strict';
const assert=require('assert'),events=require('events'),stream=require('stream'),fs=require('fs'),vm=require('vm');
const api=require('../src/native-sources');
async function backend(){
 let calls=0;
 function request(url,opts,callback){
  calls++;assert.strictEqual(new URL(url).hostname,'plapi.cdnvideohub.com');
  const req=new events.EventEmitter();req.setTimeout=function(){};req.destroy=function(e){req.emit('error',e);};
  req.end=function(){process.nextTick(function(){let body;
   if(new URL(url).pathname.endsWith('/playlist'))body={isSerial:true,items:[{vkId:'1',season:1,episode:1,voiceStudio:'A'},{vkId:'2',season:1,episode:2,voiceStudio:'B'},{vkId:'1',season:1,episode:1,voiceStudio:'A'}]};
   else body={sources:{hlsUrl:'https://vd1.okcdn.ru/video.m3u8?sig=test'}};
   const res=new stream.PassThrough();res.statusCode=200;callback(res);res.end(JSON.stringify(body));
  });};return req;
 }
 const adapter=api.createAdapter(null,{request:request});
 const r=await adapter.collect('10',1,1);assert.strictEqual(r.source.videoStreams.length,1);assert.strictEqual(r.source.videoStreams[0].translation,'A');
 assert(r.source.videoStreams[0].source.url.startsWith('/__cvh/media?'));assert.strictEqual(calls,2);
 await adapter.collect('10',1,1);assert.strictEqual(calls,2,'metadata cache');
 ['https://127.0.0.1/a','https://okcdn.ru.evil.test/a','http://vd1.okcdn.ru/a','https://user:pass@vd1.okcdn.ru/a'].forEach(u=>assert.strictEqual(api.mediaURL(u),null));
 const text='#EXTM3U\n#EXT-X-MEDIA:TYPE=AUDIO,URI="audio.m3u8?x=1&y=2"\n#EXT-X-MAP:URI="https://vd1.okcdn.ru/init.mp4"\n../video.m3u8?type=7&sig=test\n';
 const out=api.rewritePlaylist(text,'https://vd1.okcdn.ru/dir/master.m3u8');
 assert(out.includes('URI="/__cvh/media?url='));assert(!out.includes('\n../'));
 const relative=out.split('\n').find(s=>s.startsWith('/__cvh/'));
 assert.strictEqual(new URL('http://localhost'+relative).searchParams.get('url'),'https://vd1.okcdn.ru/video.m3u8?type=7&sig=test');
 assert.throws(()=>api.rewritePlaylist('#EXTM3U\nhttps://127.0.0.1/private','https://vd1.okcdn.ru/a'));
 const muxed=api.rewritePlaylist('#EXTM3U\r\n#EXT-X-STREAM-INF:BANDWIDTH=5000000,AVERAGE-BANDWIDTH=2500000,RESOLUTION=3840x2160\r\nvideo.m3u8\r\n','https://vd1.okcdn.ru/master.m3u8');
 assert(muxed.includes('TYPE=AUDIO,GROUP-ID="codex-inband"'));
 assert(muxed.includes('AUDIO="codex-inband"'));
 assert(!/TYPE=AUDIO[^\n]*URI=/.test(muxed),'in-band audio must not create a separate media request');
 assert(muxed.includes('BANDWIDTH=5000000'));assert(!muxed.includes('AVERAGE-BANDWIDTH='),'quality selection must use the same peak bitrate as VHS');
 await new Promise(function(resolve,reject){
  function mediaReq(target,opts,cb){
   const req=new events.EventEmitter();req.setTimeout=function(){};req.destroy=function(){};
   req.end=function(){process.nextTick(function(){
    const upstreamRes=new stream.PassThrough();upstreamRes.statusCode=200;upstreamRes.headers={'content-type':'video/mp2t'};
    cb(upstreamRes);upstreamRes.write(Buffer.from('chunk'));
    process.nextTick(function(){upstreamRes.emit('error',new Error('reset'));});
   });};return req;
  }
  const proxyAdapter=api.createAdapter(null,{request:mediaReq});
  const res=new events.EventEmitter();res.headersSent=false;res.writable=true;
  res.writeHead=function(){res.headersSent=true;};res.write=function(){return true;};
  res.end=function(b){if(b)reject(new Error('mid-stream error appended body: '+b));else reject(new Error('mid-stream error called end instead of destroy'));};
  res.destroy=function(){resolve();};
  const u=new URL('http://127.0.0.1/__cvh/media?url='+encodeURIComponent('https://vd1.okcdn.ru/seg.ts'));
  proxyAdapter.handle(u,{method:'GET',headers:{}},res);
 });
 console.log('NATIVE_BACKEND_OK: episode filtering, duplicate removal, cache, playlist URI rewriting and target restrictions');
}
async function bridge(fail){
 let end=0,received=[],resolveFetch;
 function Provider(){}Provider.prototype.getStreams=function(k,s,e,c){c.onStreamsReceived('{"original":true}');c.onCompletion();return 7;};
 const fetchResult=new Promise(resolve=>{resolveFetch=resolve;});
 const window={location:{origin:'http://127.0.0.1:12345'},'ru.zona.stream.site':{StreamsProvider:Provider}};
 const ctx={window:window,URL:URL,AbortController:AbortController,setTimeout:setTimeout,clearTimeout:clearTimeout,fetch:function(){return fail?Promise.reject(new Error('offline')):fetchResult;}};
 vm.runInNewContext(fs.readFileSync(require('path').join(__dirname,'../src/native-bridge.js'),'utf8'),ctx);
 const result=new Provider().getStreams('10',null,null,{onStreamsReceived:s=>received.push(JSON.parse(s)),onCompletion:()=>end++});
 assert.strictEqual(result,7);assert.strictEqual(end,0,'wait for both providers');
 if(!fail)resolveFetch({ok:true,json:()=>Promise.resolve({source:{extractorType:{id:33,name:'CDNVIDEOHUB'},videoStreams:[{source:{url:'/__cvh/media?url=x'},resolution:'HLS'}]}})});
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.strictEqual(end,1);assert.strictEqual(received.length,fail?1:2);
 if(!fail)assert.strictEqual(received[1].videoStreams[0].source.url,'http://127.0.0.1:12345/__cvh/media?url=x');
}
function voiceMatching(){
 const base=require('path').join(__dirname,'../build/service/www/player/assets/');
 if(!fs.existsSync(base)){if(process.argv.includes('--require-build'))throw new Error('Pinned build required');console.log('SKIP_PINNED_PLAYER: build not staged');return;}
 ['index-CVDnxLq-.js','index-legacy-BGj0QWnX.js'].forEach(function(name){
  const s=fs.readFileSync(base+name,'utf8'),m=s.match(/e=>e\.resolution===(?:ed|gh)\.DASH[\s\S]{0,700}?:e\.streamId===t\.streamId&&e\.resolution===t\.resolution&&e\.translation===t\.name/);
  assert(m,'stream selector missing');const choose=vm.runInNewContext('('+m[0]+')',{ed:{DASH:'DASH',DASHA:'DASHA',HLS:'HLS'},gh:{DASH:'DASH',DASHA:'DASHA',HLS:'HLS'},t:{streamId:33,resolution:'HLS',name:'Second'}});
  const streams=[{streamId:33,resolution:'HLS',translation:'First'},{streamId:33,resolution:'HLS',translation:'Second'}];
  assert.strictEqual(streams.find(choose),streams[1],name+' must select the chosen voice');
  const q=s.match(/e=>e\.resolution===(?:ed|gh)\.HLS&&e\.streamId===r\.streamId&&\(e\.streamId!==33\|\|e\.translation===r\.name\)/);
  assert(q,'HLS quality selector missing');
  const quality=vm.runInNewContext('('+q[0]+')',{ed:{HLS:'HLS'},gh:{HLS:'HLS'},r:{streamId:33,name:'Second'}});
  assert.strictEqual(streams.find(quality),streams[1],name+' must use the chosen voice bitrate');
  const selection=s.match(/t\.filter\(e=>e\.resolution===(?:ed|gh)\.HLS&&e\.streamId===r\.streamId&&\(e\.streamId!==33\|\|e\.translation===r\.name\)\)\.sort\(\(e,t\)=>r\.streamId===33\?t\.height-e\.height:0\)\[0\]/);
  assert(selection,'highest native quality selection missing');
  const qualities=[{streamId:33,resolution:'HLS',translation:'Second',height:1440},{streamId:33,resolution:'HLS',translation:'Second',height:2160}];
  const best=vm.runInNewContext(selection[0],{ed:{HLS:'HLS'},gh:{HLS:'HLS'},r:{streamId:33,name:'Second'},t:qualities});
  assert.strictEqual(best.height,2160,name+' must choose actual 2160p, not the first 1440p entry');
 });
 console.log('NATIVE_VOICE_SELECTION_OK: both player builds select the chosen HLS voice');
}
(async function(){await backend();await bridge(false);await bridge(true);voiceMatching();console.log('NATIVE_BRIDGE_OK: original callbacks preserved, absolute media URLs, completion once, fallback when extra API fails');})().catch(e=>{console.error(e);process.exitCode=1;});
