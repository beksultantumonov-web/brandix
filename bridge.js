// Brandix: связывает код учёта (написанный под window.claude.use) с Firebase.
// Учёт обращается к db / user / assets / downloads, а этот файл выполняет их через Firebase.
import * as fb from './firebase.js';

const CFG={apiKey:"AIzaSyA9rBq1Y17jTmNpTJvTKqHN87K1QC_m2co",authDomain:"brandix-ddd9d.firebaseapp.com",projectId:"brandix-ddd9d",storageBucket:"brandix-ddd9d.firebasestorage.app",messagingSenderId:"228023152202",appId:"1:228023152202:web:dd8f40d8f01a4115e180b3"};
const app=fb.initializeApp(CFG);
let auth;try{auth=fb.initializeAuth(app,{persistence:[fb.indexedDBLocalPersistence,fb.browserLocalPersistence,fb.browserSessionPersistence],popupRedirectResolver:fb.browserPopupRedirectResolver})}catch(e){auth=fb.getAuth(app)}
let fs;try{fs=fb.initializeFirestore(app,{ignoreUndefinedProperties:true,localCache:fb.persistentLocalCache({tabManager:fb.persistentMultipleTabManager()})})}catch(e){fs=fb.initializeFirestore(app,{ignoreUndefinedProperties:true})}
let stg=null;const storage=()=>stg||(stg=fb.getStorage(app));

const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const say=t=>{try{window.toast(t)}catch(e){}};

/* ---------- ошибки и запись (офлайн тоже) ---------- */
const CODE={'permission-denied':'invalid_argument','unavailable':'unavailable','resource-exhausted':'quota_exceeded','unauthenticated':'invalid_argument'};
function mapErr(e){const c=(e&&e.code)||'';const x=new Error((e&&e.message)||c);x.code=CODE[c]||c;return x}
// Firestore подтверждает запись только когда её принял сервер. Без сети запись уже лежит
// в памяти устройства и уйдёт позже, поэтому не держим окно открытым.
function w(p){
  return new Promise((res,rej)=>{let done=false;
    p.then(v=>{if(!done){done=true;res(v)}},e=>{const x=mapErr(e);if(!done){done=true;rej(x)}else say('Сервер не принял изменение: '+x.code)});
    setTimeout(()=>{if(!done){done=true;res()}},navigator.onLine?7000:300);
  });
}
const wrapDoc=s=>({id:s.id,exists:s.exists(),data:()=>s.data(),metadata:s.metadata,ref:new DRef(s.ref)});
class DRef{
  constructor(r){this._r=r;this.id=r.id;this.path=r.path}
  set(d,o){return w(fb.setDoc(this._r,d,o||{}))}
  update(d){return w(fb.updateDoc(this._r,d))}
  delete(){return w(fb.deleteDoc(this._r))}
  async get(){try{return wrapDoc(await fb.getDoc(this._r))}catch(e){throw mapErr(e)}}
  onSnapshot(cb,err){return fb.onSnapshot(this._r,{includeMetadataChanges:true},s=>cb(wrapDoc(s)),e=>err&&err(mapErr(e)))}
}
class CRef{
  constructor(r){this._r=r;this.id=r.id;this.path=r.path}
  doc(id){return new DRef(id?fb.doc(this._r,id):fb.doc(this._r))}
  async add(d){const r=this.doc();await r.set(d);return r}
  async get(){try{const s=await fb.getDocs(this._r);return{docs:s.docs.map(wrapDoc),size:s.size,metadata:s.metadata}}catch(e){throw mapErr(e)}}
  onSnapshot(cb,err){return fb.onSnapshot(this._r,{includeMetadataChanges:true},s=>cb({docs:s.docs.map(wrapDoc),size:s.size,metadata:s.metadata}),e=>err&&err(mapErr(e)))}
}
const db={collection:p=>new CRef(fb.collection(fs,p)),doc:p=>new DRef(fb.doc(fs,p))};

/* ---------- доступ ---------- */
const ACC={user:null,owner:false,member:null,id:null,ownerDoc:null};
const MEMBERS={};let LEGACY={names:{},ownerId:null};
function names(){
  const m={...(LEGACY.names||{})};
  Object.values(MEMBERS).forEach(x=>{if(x.name){if(x.uid)m[x.uid]=x.name;if(x.legacy)m[x.legacy]=x.name}});
  if(ACC.user){const n=ACC.user.displayName||ACC.user.email;m[ACC.id]=n;m[ACC.user.uid]=n}
  return m;
}
const userApi={
  isOwner:async()=>ACC.owner,
  id:async()=>ACC.id,
  can:async()=>true,
  profiles:async ids=>{const m=names(),o={};(ids||[]).forEach(i=>{if(m[i])o[i]={name:m[i]}});return o}
};

/* ---------- фото: Firebase Storage ---------- */
const URLS=(()=>{try{return JSON.parse(localStorage.getItem('bxUrls')||'{}')}catch(e){return{}}})();
let saveT=0;const saveUrls=()=>{clearTimeout(saveT);saveT=setTimeout(()=>{try{localStorage.setItem('bxUrls',JSON.stringify(URLS))}catch(e){}},500)};
const path=id=>'a/'+String(id).replace(/[^A-Za-z0-9_-]/g,'_');
const ph=id=>"data:image/svg+xml,"+encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='1' height='1' data-bx='${String(id).replace(/[^A-Za-z0-9_-]/g,'')}'/>`);
const pend={};const queue=[];let running=0;
function pump(){
  while(running<6&&queue.length){const id=queue.shift();running++;
    fb.getDownloadURL(fb.sref(storage(),path(id))).then(u=>{URLS[id]=u;saveUrls();swap(id,u)},()=>{swapFail(id)}).finally(()=>{running--;delete pend[id];pump()});
  }
}
function resolve(id){if(URLS[id]||pend[id])return;pend[id]=1;queue.push(id);pump()}
function swap(id,u){const p=ph(id);
  document.querySelectorAll('img').forEach(i=>{if(i.getAttribute('src')===p)i.src=u});
  document.querySelectorAll('a').forEach(a=>{if(a.getAttribute('href')===p)a.href=u});}
function swapFail(id){const p=ph(id);document.querySelectorAll('img').forEach(i=>{if(i.getAttribute('src')===p)i.dispatchEvent(new Event('error'))})}
window.__bxBlob=id=>{if(URLS[id])return URLS[id];resolve(id);return ph(id)};
window.__bxBlobAsync=async id=>{if(URLS[id])return URLS[id];const u=await fb.getDownloadURL(fb.sref(storage(),path(id)));URLS[id]=u;saveUrls();return u};
const rid=()=>[...crypto.getRandomValues(new Uint8Array(16))].map(x=>x.toString(16).padStart(2,'0')).join('');
async function putFile(id,blob,type){
  const r=fb.sref(storage(),path(id));
  await fb.uploadBytes(r,blob,{contentType:type||blob.type||'application/octet-stream',cacheControl:'private,max-age=31536000'});
}
const assetsApi={
  upload:async(blob,o)=>{
    if(blob.size>20*1024*1024){const e=new Error('too_large');e.code='too_large';throw e}
    const type=(o&&o.type)||blob.type;
    if(!/^image\/|^application\/pdf$/.test(type||'')){const e=new Error('unsupported_type');e.code='unsupported_type';throw e}
    const id=rid();
    try{await putFile(id,blob,type)}catch(e){const x=new Error(e.code||e.message);x.code=e.code==='storage/unauthorized'?'forbidden':(e.code||'error');throw x}
    return{id};
  }
};
const downloadsApi={save:async({filename,data})=>{
  const u=URL.createObjectURL(data instanceof Blob?data:new Blob([data]));const a=document.createElement('a');
  a.href=u;a.download=filename||'file';document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);
}};
window.claude={use:async k=>({db,user:userApi,assets:assetsApi,downloads:downloadsApi})[k]||null};

/* ---------- экран входа ---------- */
const inApp=/Telegram|Instagram|FBAN|FBAV|WhatsApp|Line\/|; wv\)/i.test(navigator.userAgent);
function gate(html){let g=$('#bxgate');if(!g){g=document.createElement('div');g.id='bxgate';document.body.appendChild(g)}
  g.innerHTML=`<div class="gbox"><div class="glogo">Brandix<span>.</span> учёт</div>${html}</div>`;g.style.display='flex'}
const hideGate=()=>{const g=$('#bxgate');if(g)g.style.display='none'};
async function login(){
  const p=new fb.GoogleAuthProvider();p.setCustomParameters({prompt:'select_account'});
  try{await fb.signInWithPopup(auth,p)}
  catch(e){if(e&&(e.code==='auth/popup-blocked'||e.code==='auth/operation-not-supported-in-this-environment'))await fb.signInWithRedirect(auth,p);
    else if(e&&e.code!=='auth/popup-closed-by-user'&&e.code!=='auth/cancelled-popup-request')gate(`<p class="neg">Не удалось войти: ${esc(e.code||e.message)}</p><button class="btn pri" id="g-in">Попробовать ещё раз</button>`),bindGate()}
}
function bindGate(){const i=$('#g-in');if(i)i.onclick=login;const o=$('#g-out');if(o)o.onclick=()=>fb.signOut(auth);
  const c=$('#g-claim');if(c)c.onclick=claim}
function showLogin(){
  gate(`<p class="mute">Войдите через Google. Доступ есть у владельца и у сотрудников, которых он добавил.</p>
   <button class="btn pri" id="g-in" style="width:100%">Войти через Google</button>
   ${inApp?'<p class="neg" style="font-size:13px">Похоже, ссылка открыта внутри мессенджера. Откройте её в Safari или Chrome, иначе вход не сохранится.</p>':''}`);bindGate();
}
async function claim(){
  try{await fb.setDoc(fb.doc(fs,'config/owner'),{uid:ACC.user.uid,created:Date.now()});location.reload()}
  catch(e){gate(`<p class="neg">Не получилось: ${esc(e.code||e.message)}</p><button class="btn" id="g-out">Выйти</button>`);bindGate()}
}
let started=false;
async function access(u){
  ACC.user=u;gate('<p class="mute">Проверяю доступ…</p>');
  let own;
  try{own=await fb.getDoc(fb.doc(fs,'config/owner'))}catch(e){
    try{own=await fb.getDocFromServer(fb.doc(fs,'config/owner'))}catch(e2){gate(`<p class="neg">Нет связи с базой (${esc(e2.code||'')}). Проверьте интернет.</p><button class="btn" id="g-out">Выйти</button>`);bindGate();return}}
  const email=(u.email||'').toLowerCase();
  if(!own.exists()){gate(`<p>Владелец ещё не назначен. Вы вошли как <b>${esc(email)}</b>.</p><button class="btn pri" id="g-claim" style="width:100%">Стать владельцем</button><p><button class="btn" id="g-out">Выйти</button></p>`);bindGate();return}
  ACC.ownerDoc=own.data();ACC.owner=ACC.ownerDoc.uid===u.uid;
  if(!ACC.owner){
    let m=null;try{const s=await fb.getDoc(fb.doc(fs,'members/'+email));if(s.exists())m=s.data()}catch(e){}
    if(!m){gate(`<p>У <b>${esc(email)}</b> нет доступа к учёту.</p><p class="mute">Попросите владельца добавить этот адрес в разделе «Команда и настройки».</p><button class="btn" id="g-out">Выйти</button>`);bindGate();return}
    ACC.member=m;
    const nm=u.displayName||'';if(m.uid!==u.uid||(nm&&m.name!==nm)){fb.updateDoc(fb.doc(fs,'members/'+email),{uid:u.uid,...(nm?{name:nm}:{})}).catch(()=>{})}
  }
  ACC.id=(ACC.owner?ACC.ownerDoc.legacy:ACC.member.legacy)||u.uid;
  fb.onSnapshot(fb.collection(fs,'members'),s=>{for(const k in MEMBERS)delete MEMBERS[k];s.docs.forEach(d=>MEMBERS[d.id]=d.data());rr()},()=>{});
  fb.onSnapshot(fb.doc(fs,'config/legacy'),s=>{LEGACY=s.exists()?s.data():{names:{}};rr()},()=>{});
  hideGate();
  if(!started){started=true;window.__bxInit()}
}
let rrT=0;const rr=()=>{clearTimeout(rrT);rrT=setTimeout(()=>{try{if(typeof NAMES!=='undefined')Object.assign(NAMES,names());if(started)window.render()}catch(e){}},50)};
fb.getRedirectResult(auth).catch(()=>{});
fb.onAuthStateChanged(auth,u=>{if(u)access(u);else{if(started){location.reload();return}showLogin()}});

/* ---------- блок «Я» в боковой панели ---------- */
window.__bxMe=()=>ACC.user?`<br><span style="font-size:11px">${esc(ACC.user.email)}</span><br><button class="btn sm" data-tm="out" style="margin-top:6px;background:#23262d;border-color:#2b2f37;color:#d1d5db">Выйти</button>`:'';

/* ---------- команда ---------- */
window.__bxTeam=()=>{
  const list=Object.entries(MEMBERS).sort((a,b)=>a[0]<b[0]?-1:1);
  const nm=names(),leg=Object.entries(LEGACY.names||{}).filter(([id])=>id!==LEGACY.ownerId);
  const O=ACC.owner;
  return `<div class="card"><h3>Сотрудники</h3>
   <div class="tw"><table><tr><th>Google-почта</th><th>Имя</th><th>Роль</th>${leg.length&&O?'<th>Его записи из старого учёта</th>':''}${O?'<th></th>':''}</tr>
   <tr><td>${esc(O?ACC.user.email:'')}</td><td>${esc(nm[ACC.ownerDoc&&ACC.ownerDoc.uid]||(O?ACC.user.displayName:'')||'')}</td><td><span class="tag o">Владелец</span></td>${leg.length&&O?'<td></td>':''}${O?'<td></td>':''}</tr>
   ${list.map(([mail,m])=>`<tr><td>${esc(mail)}</td><td>${esc(m.name||'')}${m.uid?'':' <span class="mute" style="font-size:12px">ещё не входил</span>'}</td><td><span class="tag">Менеджер по продажам</span></td>
     ${leg.length&&O?`<td><select data-tmleg="${esc(mail)}"><option value="">—</option>${leg.map(([id,n])=>`<option value="${esc(id)}" ${m.legacy===id?'selected':''}>${esc(n||id)}</option>`).join('')}</select></td>`:''}
     ${O?`<td><button class="btn sm dang" data-tm="rm" data-mail="${esc(mail)}">Убрать</button></td>`:''}</tr>`).join('')}
   </table></div>
   ${O?`<div class="bar" style="margin-top:12px"><input id="tm-mail" type="email" placeholder="почта сотрудника @gmail.com" style="flex:1;min-width:220px"><input id="tm-name" placeholder="Имя"><button class="btn pri" data-tm="add">Добавить</button></div>`:''}
   <p class="mute" style="margin-top:12px">Сотрудник входит на этот сайт через Google с той почтой, которую вы добавили.${leg.length&&O?' В столбце «Его записи из старого учёта» выберите, кем он был в старом учёте: тогда его прошлые продажи и расходы останутся «его».':''}<br>
   <b>Менеджер по продажам</b> видит склад с ценами и остатками, оформляет продажи, приход и свои расходы. Себестоимость, прибыль, чужие расходы и отчёты ему не видны.
   Закупочные цены, себестоимость, партии, займы и контакты поставщиков лежат в закрытом разделе базы: правила Firebase отдают его только владельцу.</p></div>
   ${O?importCard():''}`;
};
document.addEventListener('click',async e=>{
  const b=e.target.closest('[data-tm]');if(!b)return;const a=b.dataset.tm;
  if(a==='out'){if(confirm('Выйти из аккаунта на этом устройстве?'))fb.signOut(auth);return}
  if(!ACC.owner)return;
  if(a==='add'){const mail=($('#tm-mail').value||'').trim().toLowerCase(),name=($('#tm-name').value||'').trim();
    if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)){say('Введите почту');return}
    try{await w(fb.setDoc(fb.doc(fs,'members/'+mail),{role:'staff',name,added:Date.now(),addedBy:ACC.user.uid},{merge:true}));say('Сотрудник добавлен')}catch(x){say('Не удалось: '+x.code)}return}
  if(a==='rm'){const mail=b.dataset.mail;if(!confirm('Убрать доступ у '+mail+'?'))return;
    try{await w(fb.deleteDoc(fb.doc(fs,'members/'+mail)));say('Доступ убран')}catch(x){say('Не удалось: '+x.code)}return}
  if(a==='imp')runImport();
});
document.addEventListener('change',async e=>{const s=e.target.closest('[data-tmleg]');if(!s||!ACC.owner)return;
  try{await w(fb.updateDoc(fb.doc(fs,'members/'+s.dataset.tmleg),{legacy:s.value||null}));say('Сохранено')}catch(x){say('Не удалось: '+x.code)}});

/* ---------- перенос из старого учёта (Claude) ---------- */
function importCard(){
  return `<div class="card"><h3>Перенос из старого учёта</h3>
   <p class="mute" style="margin-top:0">В старом учёте на claude.ai нажмите «Выгрузить всё для переноса» (раздел «Команда и настройки»). Получатся файл <b>brandix-data-….json</b> и несколько файлов <b>brandix-photos-….bxpack</b>. Выберите их все сразу здесь.
   Повторный перенос перезапишет записи с теми же номерами, поэтому делайте его до того, как команда начнёт работать в новом учёте. Фото, которые уже загружены, второй раз не грузятся.</p>
   <div class="bar"><input type="file" id="imp-f" multiple accept=".json,.bxpack"><button class="btn pri" data-tm="imp">Перенести</button></div>
   <div id="imp-log" class="mute" style="font-size:13px;white-space:pre-line">${esc(LOGT)}</div></div>`;
}
let LOGT='';const log=t=>{LOGT=t;const l=$('#imp-log');if(l)l.textContent=t};
const strip=o=>{const x={...o};delete x.id;return x};
async function runImport(){
  const files=[...(($('#imp-f')||{}).files||[])];if(!files.length){say('Выберите файлы');return}
  const jf=files.find(f=>/\.json$/i.test(f.name)),packs=files.filter(f=>/\.bxpack$/i.test(f.name));
  try{
    if(jf){
      const D=JSON.parse(await jf.text());if(!D||D.v!==1||!D.cols)throw new Error('Это не файл выгрузки Brandix');
      const ops=[];
      for(const [c,arr] of Object.entries(D.cols))(arr||[]).forEach(d=>d&&d.id&&ops.push([c+'/'+d.id,strip(d)]));
      for(const [p,m] of Object.entries(D.priv||{}))Object.entries(m||{}).forEach(([id,d])=>ops.push([p+'/'+id,d]));
      if(D.settings)ops.push(['settings/main',D.settings]);
      if(D.secure)ops.push(['secure/owner',D.secure]);
      ops.push(['config/legacy',{names:D.names||{},ownerId:D.ownerId||null,importedAt:Date.now()}]);
      if(!confirm(`Записать ${ops.length} документов в новую базу?`))return;
      for(let i=0;i<ops.length;i+=400){const b=fb.writeBatch(fs);ops.slice(i,i+400).forEach(([p,d])=>b.set(fb.doc(fs,p),d));await b.commit();log(`Данные: ${Math.min(i+400,ops.length)} из ${ops.length}`)}
      if(D.ownerId)await fb.updateDoc(fb.doc(fs,'config/owner'),{legacy:D.ownerId});
      log(`Данные перенесены: ${ops.length} документов.`);
    }
    const done=new Set(JSON.parse(localStorage.getItem('bxImpDone')||'[]'));let n=0,skip=0,fail=0,total=0;
    for(const f of packs){
      const head=new DataView(await f.slice(0,8).arrayBuffer());
      if(head.getUint32(0)!==0x42585031)throw new Error(f.name+': это не файл фото Brandix');
      const len=head.getUint32(4),idx=JSON.parse(await f.slice(8,8+len).text());let off=8+len;
      total+=idx.length;
      const items=idx.map(x=>{const o={...x,off};off+=x.size;return o});
      const q=[...items];
      await Promise.all(Array.from({length:4},async()=>{while(q.length){const x=q.shift();
        if(done.has(x.id)){skip++;continue}
        try{await putFile(x.id,f.slice(x.off,x.off+x.size,x.type),x.type);done.add(x.id);n++;if(n%10===0)localStorage.setItem('bxImpDone',JSON.stringify([...done]))}catch(e){fail++}
        log(`Фото: загружено ${n}, уже были ${skip}, ошибок ${fail} (файл ${f.name})`)}}));
      localStorage.setItem('bxImpDone',JSON.stringify([...done]));
    }
    if(packs.length)log(`Готово. Фото загружено: ${n}, уже были: ${skip}, ошибок: ${fail} из ${total}.${fail?' Нажмите «Перенести» ещё раз с теми же файлами, чтобы догрузить.':''}`);
    say('Перенос завершён');
  }catch(e){log('Ошибка: '+(e.code||e.message));say('Ошибка переноса')}
}
