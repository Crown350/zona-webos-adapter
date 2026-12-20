'use strict';
const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const dns = require('dns');
const net = require('net');
const nativeSources = require('./native-sources');
const WWW = path.join(__dirname, 'www');
const blockedHosts = /(^|\.)(mc\.yandex\.ru|metrika\.yandex\.ru|an\.yandex\.ru|adfox\.ru|doubleclick\.net|googlesyndication\.com|googletagmanager\.com|google-analytics\.com)$/i;
const diagnostics = [];
const staticCSP = "default-src 'self' https: data: blob:; script-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'self' 'unsafe-inline'; connect-src 'self' https:; frame-src 'self'; media-src 'self' https: http: blob: data:; object-src 'none'";
const types = {'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2'};
function note(event, host, status) {
  diagnostics.push({event:event,host:host,status:status,time:Date.now()});
  if (diagnostics.length > 100) diagnostics.shift();
}
function publicIPv4(ip) {
  if(net.isIP(ip)!==4) return false;
  const n=ip.split('.').map(Number);
  return !(n[0]===0 || n[0]===10 || n[0]===127 || n[0]>=224 ||
    (n[0]===169 && n[1]===254) || (n[0]===172 && n[1]>=16 && n[1]<=31) ||
    (n[0]===192 && n[1]===168) || (n[0]===100 && n[1]>=64 && n[1]<=127) ||
    (n[0]===198 && (n[1]===18 || n[1]===19)));
}
function lookupPublic(host, opts, callback) {
  dns.lookup(host,{family:4},function(error,address,family){
    if(error)return callback(error);
    if(!publicIPv4(address))return callback(new Error('Private network target refused'));
    if(opts&&opts.all)callback(null,[{address:address,family:family}]);
    else callback(null,address,family);
  });
}
function upstream(target, req, res, client, redirects) {
  let url;
  try { url=new URL(target); } catch(e) { res.writeHead(400);res.end('Invalid URL');return; }
  if(url.protocol!=='https:' || url.username || url.password || (url.port && url.port!=='443') ||
     url.hostname==='localhost' || (net.isIP(url.hostname) && !publicIPv4(url.hostname))) {
    res.writeHead(403);res.end('Unsupported target');return;
  }
  if(blockedHosts.test(url.hostname) || /\/(getVast2?|vast)(\/|\?|$)/i.test(url.pathname)) {
    note('blocked-ad',url.hostname,200);res.writeHead(200,{'Content-Type':'application/xml'});res.end('<VAST version="3.0"></VAST>');return;
  }
  const headers={'User-Agent':req.headers['user-agent'] || 'Mozilla/5.0 webOS Zona',
    'Accept':req.headers.accept || '*/*','Accept-Encoding':'identity',
    'Origin':client==='player'?'https://kinoserial.online':'https://msx.zona.ms',
    'Referer':client==='player'?'https://kinoserial.online/':'https://msx.zona.ms/'};
  ['content-type','range'].forEach(function(k){if(req.headers[k])headers[k]=req.headers[k];});
  let finished=false;
  function onFinish(){finished=true;}
  function onClose(){if(!finished)remote.destroy();}
  const remote=https.request(url,{method:req.method,headers:headers,lookup:lookupPublic},function(response){
    if(response.statusCode>=300 && response.statusCode<400 && response.headers.location) {
      response.resume();
      res.removeListener('finish',onFinish);
      res.removeListener('close',onClose);
      if(req.method==='POST'){res.writeHead(502);res.end('Redirect not supported for POST');return;}
      if(redirects>=4){res.writeHead(502);res.end('Redirect limit');return;}
      let next;
      try{next=new URL(response.headers.location,url).href;}catch(e){res.writeHead(502);res.end('Invalid redirect');return;}
      upstream(next,req,res,client,redirects+1);return;
    }
    note('response',url.hostname,response.statusCode);
    const out={};
    ['content-type','content-length','content-range','accept-ranges','cache-control','content-encoding','content-disposition','last-modified','etag'].forEach(function(k){if(response.headers[k])out[k]=response.headers[k];});
    out['X-Zona-Final-URL']=url.href;
    out['X-Content-Type-Options']='nosniff';
    res.writeHead(response.statusCode,out);
    response.pipe(res);
    response.on('error',function(){res.destroy();});
  });
  remote.setTimeout(20000,function(){remote.destroy(new Error('Upstream timeout'));});
  remote.on('error',function(e){note('upstream-error',url.hostname,e.code||e.message);if(!res.headersSent){res.writeHead(502);res.end('Upstream unavailable');}else{res.destroy();}});
  if(req.method==='POST') {
    let size=0;req.on('data',function(b){size+=b.length;if(size>65536){remote.destroy(new Error('Request size limit'));}else remote.write(b);});
    req.on('end',function(){remote.end();});
  } else remote.end();
  res.once('finish',onFinish);
  res.once('close',onClose);
}
function createServer(port,callback) {
  const extra=nativeSources.createAdapter(lookupPublic,{note:note});
  const server=http.createServer(function(req,res){
    if(req.headers.host!=='127.0.0.1:'+server.address().port){res.writeHead(403);res.end('Unexpected host');return;}
    if(!/^(GET|HEAD|POST)$/.test(req.method)){res.writeHead(405);res.end();return;}
    if(req.headers.origin && req.headers.origin!=='http://'+req.headers.host && req.headers.origin!=='null') {
      res.writeHead(403);res.end('Cross-origin request refused');return;
    }
    let url;
    try{url=new URL(req.url,'http://127.0.0.1');}catch(e){res.writeHead(400);res.end();return;}
    if(extra.handle(url,req,res))return;
    if(url.pathname==='/__diag'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify(diagnostics));return;}
    if(url.pathname==='/__blocked'){res.writeHead(200,{'Content-Type':'application/xml'});res.end('<VAST version="3.0"></VAST>');return;}
    if(url.pathname==='/__exit'){res.writeHead(200,{'Content-Type':'text/html'});res.end('<script>parent.postMessage({type:"codex-zona-exit"},"*")</script>');return;}
    if(url.pathname==='/__proxy'){upstream(url.searchParams.get('url'),req,res,url.searchParams.get('client'),0);return;}
    if(url.pathname.indexOf('/api/')===0){upstream('https://msx.zona.ms'+url.pathname+url.search,req,res,'catalog',0);return;}
    let pathname;
    try{pathname=decodeURIComponent(url.pathname);}catch(e){res.writeHead(400);res.end();return;}
    const file=path.resolve(WWW,'.'+pathname);
    if(file!==WWW && file.indexOf(WWW+path.sep)!==0){res.writeHead(403);res.end();return;}
    let selected=file;
    if(pathname==='/player/' || pathname==='/player')selected=path.join(WWW,'player/index.html');
    else if(pathname==='/')selected=path.join(WWW,'index.html');
    if(fs.existsSync(selected) && fs.statSync(selected).isFile()) {
      res.writeHead(200,{'Content-Type':types[path.extname(selected)]||'application/octet-stream',
        'Content-Security-Policy':staticCSP,'X-Content-Type-Options':'nosniff'});
      if(req.method==='HEAD'){res.end();return;}
      const stream=fs.createReadStream(selected);
      stream.on('error',function(){if(!res.headersSent){res.writeHead(500);res.end('Read error');}else{res.destroy();}});
      stream.pipe(res);return;
    }
    if(/^\/(assets\/|fonts\/|icons\.svg$|version\.json$)/.test(pathname)) {
      upstream('https://msx.zona.ms'+pathname+url.search,req,res,'catalog',0);return;
    }
    if(/^\/(movies|tvseries|find|favorites|profile)(\/|$)/.test(pathname)) {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8',
        'Content-Security-Policy':staticCSP,'X-Content-Type-Options':'nosniff'});
      if(req.method==='HEAD'){res.end();return;}
      const stream=fs.createReadStream(path.join(WWW,'index.html'));
      stream.on('error',function(){if(!res.headersSent){res.writeHead(500);res.end('Read error');}else{res.destroy();}});
      stream.pipe(res);return;
    }
    res.writeHead(404);res.end('Not found');
  });
  server.on('error',callback);
  server.listen(port,'127.0.0.1',function(){callback(null,server);});
  return server;
}
module.exports={createServer:createServer,publicIPv4:publicIPv4};
if(require.main===module)createServer(Number(process.env.ZONA_TEST_PORT||38291),function(error,server){if(error)throw error;console.log('ZONA_LISTENING '+server.address().port);});
