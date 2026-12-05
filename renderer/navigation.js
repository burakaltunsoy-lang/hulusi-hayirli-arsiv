'use strict';
// Store only routes and library controls in browser history. Never credentials.
(()=>{
 const allowed=new Set(['chat','library','reader','voice','history','settings']);
 const hashes={chat:'sor',library:'kutuphane',voice:'sesli-asistan',history:'gecmis',settings:'ayarlar'};
 let initialized=false,starting=false,restoreId=0;
 function filters(){return {category:$('categoryFilter').value,book:$('bookFilter').value,query:$('librarySearch').value,sort:$('librarySort').value,favorites:!!state.onlyFavorites,scroll:state.view==='library'?$('libraryList').scrollTop:(state.libraryScroll||0),focusedDoc:state.libraryFocusedDoc||''};}
 function snapshot(){return {version:1,archive:state.config?.brand||'hulusi',view:state.view,library:filters(),reader:state.document?{id:state.document.id,start:state.readerRange?.start??-1,end:state.readerRange?.end??-1,from:state.readerFrom||'chat',scroll:$('readerBody').scrollTop,outerScroll:$('view-reader').scrollTop}:null};}
 function valid(route){return route?.version===1&&allowed.has(route.view)&&!(route.view==='reader'&&!route.reader?.id);}
 function url(route){const hash=route.view==='reader'?'oku/'+encodeURIComponent(route.reader.id):hashes[route.view];const params=new URLSearchParams(location.search);params.set('arsiv',route.archive||state.config?.brand||'hulusi');return location.pathname+'?'+params.toString()+'#'+hash;}
 function write(route,mode){history[mode==='push'?'pushState':'replaceState']({...history.state,arsivNavigation:route},'',url(route));}
 function remember(){if(!initialized)return;if(state.view==='library')state.libraryScroll=$('libraryList').scrollTop;write(snapshot(),'replace');}
 function commit(mode='push'){if(!initialized)return;const route=snapshot(),old=history.state?.arsivNavigation,same=old?.archive===route.archive&&old?.view===route.view&&(route.view!=='reader'||old.reader?.id===route.reader?.id);write(route,mode==='replace'||same?'replace':'push');}
 function applyFilters(saved={}){for(const [id,key]of [['categoryFilter','category'],['bookFilter','book'],['librarySort','sort']]){const element=$(id),value=String(saved[key]|| (key==='sort'?'category':''));element.value=[...element.options].some(o=>o.value===value)?value:(key==='sort'?'category':'');}$('librarySearch').value=String(saved.query||'');state.onlyFavorites=!!saved.favorites;$('favoritesOnly').textContent=state.onlyFavorites?'★ Tüm kaynakları göster':'☆ Yalnız favoriler';state.libraryScroll=Math.max(0,Number(saved.scroll)||0);state.libraryFocusedDoc=String(saved.focusedDoc||'');}
 async function restore(route){const token=++restoreId;window.cancelLibraryRequest?.();if(route.archive&&route.archive!==(state.config?.brand||'hulusi'))await switchCollection(route.archive,{view:'chat',history:'none'});if(token!==restoreId)return;applyFilters(route.library);if(route.view==='reader'){const d=route.reader,opened=await openDocument(d.id,d.start,d.end,{history:'none',from:d.from});if(token!==restoreId)return;if(opened===false){await nav('library',{history:'none'});write(snapshot(),'replace');return;}$('readerBody').scrollTop=Math.max(0,Number(d.scroll)||0);$('view-reader').scrollTop=Math.max(0,Number(d.outerScroll)||0);}else await nav(route.view,{history:'none'});}
 function routeFromHash(){const hash=location.hash.slice(1);if(hash.startsWith('oku/')){try{return {version:1,view:'reader',library:filters(),reader:{id:decodeURIComponent(hash.slice(4)),start:-1,end:-1,from:'chat'}};}catch{return null;}}const view=Object.keys(hashes).find(v=>hashes[v]===hash);return view?{version:1,view,library:filters()}:null;}
 async function initialize(){if(initialized||starting||!state.ready)return;starting=true;const saved=history.state?.arsivNavigation,route=valid(saved)?saved:routeFromHash();try{if(route)await restore(route);initialized=true;write(snapshot(),'replace');}catch(e){notice(e.message);}finally{starting=false;}}
 window.archiveNavigation={remember,commit,cancel:()=>++restoreId};
 window.addEventListener('arsiv-ready',initialize);
 window.addEventListener('popstate',event=>{if(!state.ready)return;const route=valid(event.state?.arsivNavigation)?event.state.arsivNavigation:routeFromHash()||{version:1,view:'chat',library:filters()};restore(route).catch(e=>notice(e.message));});
 $('backToLibrary').addEventListener('click',()=>{const route=history.state?.arsivNavigation;if(initialized&&route?.view==='reader'&&route.reader?.from==='library')history.back();else nav('library').catch(e=>notice(e.message));});
 let scrollTimer;function trackScroll(view){clearTimeout(scrollTimer);scrollTimer=setTimeout(()=>{if(state.view===view&&history.state?.arsivNavigation?.view===view)remember();},180);}
 $('libraryList').addEventListener('scroll',()=>{if(state.view==='library'){state.libraryScroll=$('libraryList').scrollTop;trackScroll('library');}},{passive:true});
 for(const id of ['readerBody','view-reader'])$(id).addEventListener('scroll',()=>{if(state.view==='reader')trackScroll('reader');},{passive:true});
 if(state.ready)initialize();
})();
