'use strict';
const {Buffer}=require('buffer');
const key=p=>(String(p).includes('browser-hayirli/')?'hayirli':'hulusi')+':web:3.1:'+String(p).split('/').at(-1);
exports.readFileSync=(p,encoding)=>{const asset=globalThis.__archiveAssets?.get(String(p).split('/').at(-1));if(asset!==undefined)return encoding?String(asset):Buffer.from(asset);const value=localStorage.getItem(key(p));if(value===null)throw Error('Kayıt yok.');return encoding?value:Buffer.from(value);};
exports.writeFileSync=(p,value)=>localStorage.setItem(key(p),typeof value==='string'?value:Buffer.from(value).toString());
exports.renameSync=(a,b)=>{const v=localStorage.getItem(key(a));if(v===null)throw Error('Kayıt yok.');localStorage.setItem(key(b),v);localStorage.removeItem(key(a));};
exports.mkdirSync=()=>{};exports.existsSync=p=>typeof localStorage!=='undefined'&&localStorage.getItem(key(p))!==null;exports.unlinkSync=p=>localStorage.removeItem(key(p));
