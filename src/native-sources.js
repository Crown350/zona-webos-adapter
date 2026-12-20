'use strict';
// Cdnvideohub (extractor 33), adapted from the official Android client.
const https=require('https');
const API='https://plapi.cdnvideohub.com';
const UA='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36';
const agent=new https.Agent({keepAlive:true,maxSockets:8,maxFreeSockets:2,timeout:15000});
function mediaURL(value) {
  let u;try{u=new URL(value);}catch(e){return null;}
  if(u.protocol!=='https:'||u.username||u.password||(u.port&&u.port!=='443')||
     !/(^|\.)(okcdn\.ru|vkuser\.net|mycdn\.me)$/.test(u.hostname))return null;
  return u;
}
function localMedia(value,base) {
  let u;try{u=new URL(value,base);}catch(e){throw new Error('Invalid playlist URI');}
  if(!mediaURL(u.href))throw new Error('Unsupported media host');
  return '/__cvh/media?url='+encodeURIComponent(u.href);
}
function rewritePlaylist(text,base) {
  text=text.replace(/\r\n/g,'\n');
  if(!/^#EXTM3U/.test(text.trim()))throw new Error('Invalid HLS playlist');
  // The original web player expects an AUDIO rendition to mark a voice usable.
  // Cdnvideohub muxes audio into the video variants; RFC 8216 allows no URI here.
  if(/#EXT-X-STREAM-INF:/.test(text)&&!/#EXT-X-MEDIA:[^\n]*TYPE=AUDIO/.test(text)){
    text=text.replace(/(#EXTM3U[^\n]*\n)/,'$1#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="codex-inband",NAME="Основная",DEFAULT=YES,AUTOSELECT=YES\n');
    text=text.replace(/^#EXT-X-STREAM-INF:([^\r\n]+)$/gm,function(line){return /(?:^|,)AUDIO=/.test(line)?line:line+',AUDIO="codex-inband"';});
  }
  // The bundled quality selector compares its bitrate with VHS BANDWIDTH.
  // An optional average value would disable every rendition on manual selection.
  text=text.replace(/^(#EXT-X-STREAM-INF:[^\n]*)$/gm,function(line){return line.replace(/,AVERAGE-BANDWIDTH=\d+/g,'');});
  return text.split(/\r?\n/).map(function(line){
    const value=line.trim();
    if(!value)return line;
    if(value.charAt(0)!=='#')return localMedia(value,base);
    return line.replace(/\bURI="([^"]+)"/g,function(all,uri){return 'URI="'+localMedia(uri,base)+'"';});
  }).join('\n');
}
function createAdapter(lookupPublic,options) {
  options=options||{};
  const request=options.request||https.request;
  const note=options.note||function(){};
  const cache=new Map(),pending=new Map();
  function json(path) {
    return new Promise(function(resolve,reject){
      const remote=request(API+path,{method:'GET',lookup:lookupPublic,agent:agent,
        headers:{'User-Agent':UA,'Accept':'application/json','Accept-Encoding':'identity'}},function(response){
        if(response.statusCode!==200){response.resume();reject(new Error('Source API unavailable'));return;}
        const chunks=[];let size=0;
        response.on('data',function(b){size+=b.length;if(size>2097152)remote.destroy(new Error('API size limit'));else chunks.push(b);});
        response.on('error',reject);
        response.on('end',function(){try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));}catch(e){reject(new Error('Invalid source response'));}});
      });
      remote.setTimeout(8000,function(){remote.destroy(new Error('Source API timeout'));});
      remote.on('error',reject);remote.end();
    });
  }
  async function collect(kp,season,episode) {
    const key=kp+':'+season+':'+episode,now=Date.now(),old=cache.get(key);
    if(old&&now-old.time<90000)return old.value;
    if(pending.has(key))return pending.get(key);
    const job=(async function(){
      const playlist=await json('/api/v1/player/sv/playlist?pub=1&id='+kp+'&aggr=kp');
      let items=Array.isArray(playlist.items)?playlist.items:[];
      if(playlist.isSerial)items=items.filter(function(i){return Number(i.season)===(season||1)&&Number(i.episode)===(episode||1);});
      const seen=new Set();
      items=items.filter(function(i){if(!/^\d{1,20}$/.test(String(i.vkId)))return false;const id=i.vkId+':'+(i.voiceStudio||'')+':'+(i.voiceType||'');if(seen.has(id))return false;seen.add(id);return true;}).slice(0,64);
      const streams=new Array(items.length),deadline=Date.now()+20000;let cursor=0,failures=0;
      async function worker(){
        while(cursor<items.length&&Date.now()<deadline){
          const index=cursor++,item=items[index];
          try{
            const video=await json('/api/v1/player/sv/video/'+item.vkId);
            const hls=video.sources&&video.sources.hlsUrl;
            if(!mediaURL(hls)){failures++;continue;}
            const labels=[item.voiceStudio,item.voiceType].filter(Boolean);
            streams[index]={source:{url:localMedia(hls)},resolution:'HLS',translation:labels.join(' · ')||'Неизвестная озвучка',language:typeof item.language==='string'?item.language:'',isTrailer:false};
          }catch(e){failures++;}
        }
      }
      await Promise.all([worker(),worker(),worker(),worker()]);
      const value={source:{extractorType:{id:33,name:'CDNVIDEOHUB'},videoStreams:streams.filter(Boolean)},
        stats:{voicesFound:items.length,voicesAvailable:streams.filter(Boolean).length,failures:failures}};
      if(cache.size>=8)cache.delete(cache.keys().next().value);
      cache.set(key,{time:Date.now(),value:value});return value;
    })();
    pending.set(key,job);
    try{return await job;}finally{pending.delete(key);}
  }
  function proxy(value,req,res,hops) {
    const target=mediaURL(value);
    if(!target){res.writeHead(403);res.end('Unsupported media target');return;}
    const headers={'User-Agent':UA,'Accept':req.headers.accept||'*/*','Accept-Encoding':'identity'};
    if(req.headers.range)headers.Range=req.headers.range;
    let finished=false;
    function onFinish(){finished=true;}
    function onClose(){if(!finished)remote.destroy();}
    const remote=request(target,{method:req.method==='HEAD'?'HEAD':'GET',lookup:lookupPublic,agent:agent,headers:headers},function(response){
      note('cvh-media',target.hostname,response.statusCode);
      if(response.statusCode>=300&&response.statusCode<400&&response.headers.location){
        response.resume();
        res.removeListener('finish',onFinish);
        res.removeListener('close',onClose);
        if(hops>=3){res.writeHead(502);res.end('Redirect limit');return;}
        let next;try{next=new URL(response.headers.location,target).href;}catch(e){res.writeHead(502);res.end('Invalid redirect');return;}
        proxy(next,req,res,hops+1);return;
      }
      const type=response.headers['content-type']||'';
      const manifest=/mpegurl/i.test(type)||/\.m3u8$/i.test(target.pathname);
      const out={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
      ['content-type','content-range','accept-ranges'].forEach(function(k){if(response.headers[k])out[k]=response.headers[k];});
      if(manifest&&response.statusCode===200&&req.method!=='HEAD'){
        let size=0;const chunks=[];
        response.on('data',function(b){size+=b.length;if(size>524288)remote.destroy(new Error('Playlist size limit'));else chunks.push(b);});
        response.on('end',function(){
          try{
            const text=rewritePlaylist(Buffer.concat(chunks).toString('utf8'),target.href);
            out['Content-Type']='application/vnd.apple.mpegurl';out['Content-Length']=Buffer.byteLength(text);
            res.writeHead(200,out);res.end(text);
          }catch(e){if(!res.headersSent)res.writeHead(502);res.end('Unsupported playlist');}
        });
      }else{
        if(response.headers['content-length'])out['Content-Length']=response.headers['content-length'];
        res.writeHead(response.statusCode,out);response.pipe(res);
      }
      response.on('error',function(){if(!res.headersSent){res.writeHead(502);res.end('Media unavailable');}else{res.destroy();}});
    });
    remote.setTimeout(15000,function(){remote.destroy(new Error('Media timeout'));});
    remote.on('error',function(error){note('cvh-error',target.hostname,error.code||error.message);if(!res.headersSent){res.writeHead(502);res.end('Media unavailable');}else{res.destroy();}});
    remote.end();res.once('finish',onFinish);res.once('close',onClose);
  }
  function handle(url,req,res) {
    if(url.pathname==='/__cvh/media'){
      if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405);res.end();return true;}
      proxy(url.searchParams.get('url'),req,res,0);return true;
    }
    if(url.pathname!=='/__cvh/sources')return false;
    const kp=url.searchParams.get('kpId'),s=url.searchParams.get('season')||'',e=url.searchParams.get('episode')||'';
    if(req.method!=='GET'||!/^\d{1,10}$/.test(kp||'')||Number(kp)<1||
       !/^\d{0,4}$/.test(s)||!/^\d{0,4}$/.test(e)){
      res.writeHead(400);res.end('Invalid source request');return true;
    }
    collect(kp,Number(s),Number(e)).then(function(value){
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(value));
    },function(){res.writeHead(502);res.end('Additional sources unavailable');});
    return true;
  }
  return {handle:handle,collect:collect};
}
module.exports={createAdapter:createAdapter,rewritePlaylist:rewritePlaylist,mediaURL:mediaURL};
