'use strict';
let collectionChanging=false;
function collectionButtons(){for(const b of document.querySelectorAll('[data-archive]')){const selected=b.dataset.archive===state.config?.brand;b.classList.toggle('selected',selected);b.setAttribute('aria-pressed',String(selected));b.disabled=collectionChanging||state.busy||!state.ready;}$('selectedArchive').textContent=state.config?.brand==='hayirli'?'Hayrettin Zor / Hayırlı':'Ahmed Hulusi';}
async function switchCollection(brand,{view='library',history:historyMode='push'}={}){
 if(brand===state.config?.brand)return;
 if(collectionChanging||state.busy)throw Error('Önce mevcut işlemin bitmesini bekle.');
 collectionChanging=true;window.collectionSwitchPending=true;collectionButtons();
 try{
  if(historyMode!=='none'){window.archiveNavigation?.cancel();window.archiveNavigation?.remember();}
  await endLive();await stopReading();window.cancelLibraryRequest?.();state.openRequest=(state.openRequest||0)+1;
  const init=await api.call('select-archive',brand);
  state.config=init.config;state.settings=init.settings;state.catalog=init.catalog;
  state.favorites=new Set(init.state.favorites||[]);state.annotations=init.state.annotations||{};state.readPositions=init.state.readPositions||{};state.reading=init.state.reading?.parts?.length?init.state.reading:{bookmarks:{}};
  state.document=null;state.latestAnswer=null;state.readerRange=null;state.readerFrom='';state.libraryScroll=0;state.libraryFocusedDoc='';state.libraryRenderKey=null;state.onlyFavorites=false;
  $('librarySearch').value='';$('categoryFilter').replaceChildren(new Option('Tüm kategoriler',''));$('bookFilter').replaceChildren(new Option('Tüm eserler',''));$('librarySort').value='category';$('favoritesOnly').textContent='☆ Yalnız favoriler';$('libraryList').textContent='';$('readerBody').textContent='';$('liveSources').textContent='';$('liveTranscript').textContent='';$('modelProgress').classList.add('hidden');
  document.body.classList.remove('brand-hulusi','brand-hayirli');document.body.classList.add('brand-'+brand);document.title='Arşivler · '+(brand==='hayirli'?'Hayrettin Zor':'Ahmed Hulusi');$('brandName').textContent=init.config.name;$('subtitle').textContent=init.config.subtitle.toLocaleUpperCase('tr');stats(init.stats);renderTools();fillSettings();
  state.session=init.state.currentSession||await api.call('new-session');await loadChat(state.session);
  readingStatus('Bir metin veya cevap seç');$('readingTitle').textContent='Bir metin veya cevap seç';
  await nav(view,{history:'none'});collectionButtons();
  if(historyMode!=='none')window.archiveNavigation?.commit(historyMode);
 }finally{collectionChanging=false;window.collectionSwitchPending=false;collectionButtons();}
}
for(const button of document.querySelectorAll('[data-archive]'))button.addEventListener('click',()=>{if(state.ready)switchCollection(button.dataset.archive).catch(e=>notice(e.message));});
const originalWorking=working;working=function(value){originalWorking(value);collectionButtons();};
api.on(({type,value})=>{if(type==='live-archive')$('liveArchive').textContent='Bu konuşma turunun arşivi: '+value.name;});
window.addEventListener('arsiv-ready',collectionButtons);if(state.ready)collectionButtons();
