'use strict';
var Service=require('webos-service');
var service=new Service('org.codex.zona.service');
var server=null;
var generation=Date.now();
service.activityManager.idleTimeout=30;
service.register('start',function(message){
  function respond(){message.respond({returnValue:true,url:'http://127.0.0.1:38291/',generation:generation});}
  if(server && server.listening)return respond();
  server=require('./server').createServer(38291,function(error){
    if(error){server=null;message.respond({returnValue:false,errorText:String(error)});return;}
    respond();
  });
});
service.register('ping',function(message){message.respond({returnValue:true,generation:generation});});
