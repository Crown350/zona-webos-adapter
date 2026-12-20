(function(){
  'use strict';
  var own=window.location.origin;
  var client=window.location.pathname.indexOf('/player/')===0?'player':'catalog';
  var denied=/(^|\.)(mc\.yandex\.ru|metrika\.yandex\.ru|an\.yandex\.ru|adfox\.ru|doubleclick\.net|googlesyndication\.com|googletagmanager\.com|google-analytics\.com)$/i;
  // Poster hosts reject image requests with the local webOS app's Referer.
  // Reuse the catalog proxy's upstream headers for images and backdrops only.
  window.__codexPosterURL=function(value){
    if(typeof value!=='string'||!value)return value;
    var u;try{u=new URL(value,window.location.href);}catch(e){return value;}
    if(u.protocol!=='https:'||!/(^|\.)(zonapic\.com|zonafilm\.ru)$/i.test(u.hostname)||u.pathname.indexOf('/images/')!==0)return value;
    return own+'/__proxy?client=catalog&url='+encodeURIComponent(u.href);
  };
  function rewrite(value){
    var u;try{u=new URL(String(value),window.location.href);}catch(e){return value;}
    if(!/^https?:$/.test(u.protocol) || u.origin===own)return value;
    if(denied.test(u.hostname)||/\/(getVast2?|vast)(\/|$)/i.test(u.pathname))return own+'/__blocked';
    // Media hosts already support the browser player. Keep range, streaming,
    // response type and cancellation semantics in the TV's native stack.
    if(client==='player' && !/(^|\.)(mzona\.net|zonasearch\.com)$/.test(u.hostname))return value;
    return own+'/__proxy?client='+client+'&url='+encodeURIComponent(u.href);
  }
  var originalFetch=window.fetch;
  function preserveURL(promise,original){
    return promise.then(function(response){
      var finalURL=response.headers.get('X-Zona-Final-URL');
      if(!finalURL && /^https?:/.test(String(original)))finalURL=String(original);
      if(finalURL)try{Object.defineProperty(response,'url',{value:finalURL,configurable:true});}catch(e){}
      return response;
    });
  }
  if(originalFetch)window.fetch=function(input,options){
    if(typeof input==='string'||input instanceof URL)return preserveURL(originalFetch.call(window,rewrite(input),options),input);
    if(input && input.url){var changed=rewrite(input.url);if(changed!==input.url)return preserveURL(originalFetch.call(window,new Request(changed,input),options),input.url);}
    return originalFetch.call(window,input,options);
  };
  var originalOpen=XMLHttpRequest.prototype.open;
  XMLHttpRequest.prototype.open=function(){var args=Array.prototype.slice.call(arguments),original=args[1],absolute;try{absolute=new URL(String(original),window.location.href).href;}catch(e){absolute=String(original);}args[1]=rewrite(original);var xhr=this;try{Object.defineProperty(xhr,'responseURL',{get:function(){return xhr.readyState>=2?xhr.getResponseHeader('X-Zona-Final-URL')||absolute:'';},configurable:true});}catch(e){}return originalOpen.apply(this,args);};
  window.open=function(){return null;};
})();
