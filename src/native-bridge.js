(function(){
  'use strict';
  var mod=window['ru.zona.stream.site'];
  if(!mod||!mod.StreamsProvider||mod.StreamsProvider.prototype.__codexExtraSources)return;
  var proto=mod.StreamsProvider.prototype,original=proto.getStreams;
  proto.__codexExtraSources=true;
  window.__codexExtraSources={version:1,last:null};
  proto.getStreams=function(kp,season,episode,callbacks){
    if(!callbacks)return original.apply(this,arguments);
    var webDone=false,extraDone=false,completed=false;
    function complete(){if(!completed&&webDone&&extraDone){completed=true;if(callbacks.onCompletion)callbacks.onCompletion();}}
    var args=Array.prototype.slice.call(arguments);
    args[3]={onStreamsReceived:function(text){if(callbacks.onStreamsReceived)callbacks.onStreamsReceived(text);},onCompletion:function(){webDone=true;complete();}};
    var controller=typeof AbortController==='function'?new AbortController():null;
    var timer=setTimeout(function(){if(controller)controller.abort();extraDone=true;complete();},30000);
    var path='/__cvh/sources?kpId='+encodeURIComponent(kp)+'&season='+encodeURIComponent(season||'')+'&episode='+encodeURIComponent(episode||'');
    fetch(path,controller?{signal:controller.signal}:{}).then(function(response){if(!response.ok)throw new Error('Extra source unavailable');return response.json();}).then(function(data){
      window.__codexExtraSources.last={kpId:String(kp),stats:data.stats||{},available:!!(data.source&&data.source.videoStreams&&data.source.videoStreams.length)};
      if(!extraDone&&data.source&&data.source.videoStreams&&data.source.videoStreams.length&&callbacks.onStreamsReceived){
        data.source.videoStreams.forEach(function(stream){if(stream.source&&stream.source.url)stream.source.url=new URL(stream.source.url,window.location.origin).href;});
        callbacks.onStreamsReceived(JSON.stringify(data.source));
      }
    }).catch(function(){window.__codexExtraSources.last={kpId:String(kp),available:false};}).then(function(){clearTimeout(timer);extraDone=true;complete();});
    try{return original.apply(this,args);}catch(e){webDone=true;complete();throw e;}
  };
})();
