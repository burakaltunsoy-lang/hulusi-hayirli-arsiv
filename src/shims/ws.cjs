class BrowserSocket{
 static OPEN=1;static CLOSED=3;
 constructor(url,token){this.listeners=new Map();this.socket=new WebSocket(url,['realtime','openai-insecure-api-key.'+token]);for(const type of ['open','close','error'])this.socket.addEventListener(type,e=>this.emit(type,e));this.socket.addEventListener('message',e=>this.emit('message',e.data));}
 on(type,fn){if(!this.listeners.has(type))this.listeners.set(type,new Set());this.listeners.get(type).add(fn);return this;}
 emit(type,value){for(const fn of this.listeners.get(type)||[])fn(value);}
 get readyState(){return this.socket.readyState;}get bufferedAmount(){return this.socket.bufferedAmount;}
 send(value){this.socket.send(value);}close(...args){this.socket.close(...args);}terminate(){this.socket.close();}ping(){if(this.socket.readyState===1)this.emit('pong');}
}
module.exports=BrowserSocket;
