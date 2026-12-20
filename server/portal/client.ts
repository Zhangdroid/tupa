// Static browser program. All resource names and content are inserted with textContent.
export const client = String.raw`
const main=document.querySelector('main'),error=document.querySelector('aside');
document.querySelector('small').textContent=location.host;
const guest=location.pathname==='/share';
const invitation=location.hash.slice(1);
history.replaceState(null,'',location.pathname);
let access='',zone='',urls=[],generation=0;
function el(parent,tag,label){
 const item=document.createElement(tag);
 if(label!==undefined)item.textContent=label;
 parent.append(item);
 return item;
}
function page(title){
 generation++;
 for(const src of urls)URL.revokeObjectURL(src);
 urls=[];main.replaceChildren();error.textContent='';
 const box=el(main,'section');el(box,'h1',title);
 return box;
}
function field(box,label,type='text'){
 const wrap=el(box,'label',label);
 const input=el(wrap,type==='textarea'?'textarea':'input');
 if(type!=='textarea')input.type=type;
 if(type==='password')input.autocomplete='current-password';
 return input;
}
function fail(e){error.textContent=t.failed+' '+(e.reason||e.name||'')}
function action(box,label,run,primary=false){
 const button=el(box,'button',label);
 if(primary)button.className='primary';
 button.onclick=async()=>{
  error.textContent='';button.disabled=true;
  try{await run()}catch(e){fail(e)}finally{button.disabled=false}
 };
 return button;
}
async function api(path,body,method=body===undefined?'GET':'POST'){
 const headers={};
 if(access)headers.Authorization='Bearer '+access;
 if(zone)headers['X-Zone-Id']=zone;
 if(body!==undefined && !(body instanceof ArrayBuffer)){
  headers['Content-Type']='application/json';body=JSON.stringify(body);
 }
 const response=await fetch('/v1/'+path,{headers,body,method,redirect:'error',credentials:'omit'});
 if(!response.ok)throw {reason:(await response.json().catch(()=>({}))).error};
 if(response.status===204)return;
 if(method==='GET' && path.startsWith('assets/'))return response.blob();
 return response.json();
}
const keys='auth/passkeys/';
async function verify(step){
 const publicKey=PublicKeyCredential.parseRequestOptionsFromJSON(step.options);
 const response=await navigator.credentials.get({publicKey});
 await signed(await api(keys+'login/verify',{transaction:step.transaction,response:response.toJSON()}));
}
async function signed(session){
 if(session.next){
  const box=page(t.security);
  action(box,t.key,()=>verify(session),true);
  const recovery=field(box,t.code);
  action(box,t.recover,async()=>{
    if(!confirm(t.recover))return;
    await api(keys+'recover',{transaction:session.transaction,code:recovery.value.trim()});login(false);
  });
  action(box,t.back,()=>login(false));
  return;
 }
 access=session.accessToken;
 await home();
}
function login(first){
 access='';zone='';
 const box=page(first?t.setup:t.signin);
 if(!first)action(box,t.key,async()=>verify(await api(keys+'login/options',{})),true);
 const email=field(box,t.email,'email');email.autocomplete='username';
 const pass=field(box,t.password,'password');
 if(first){pass.autocomplete='new-password';el(box,'p',t.length)}
 const secret=first?field(box,t.secret,'password'):null;
 if(secret){
  secret.autocomplete='off';
  if(/^setup_[a-f0-9]{64}$/.test(invitation)){secret.value=invitation;secret.parentElement.hidden=true}
 }
 const submit=action(box,first?t.setup:t.signin,async()=>{
  const info={email:email.value.trim(),password:pass.value};
  if(first)info.bootstrap=secret.value.trim();
  await signed(await api(first?'auth/register':'auth/login',info));
 },first);
 box.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')submit.click()};
}
async function security(){
 const current=await api('auth/passkeys');
 const box=page(t.security);
 const password=field(box,t.password,'password');
 for(const key of current.keys){
  el(box,'p',key.label+' · '+new Date(key.created).toLocaleDateString());
  action(box,t.remove,async()=>{
   if(!confirm(t.remove))return;
   await api(keys+'remove',{id:key.id,password:password.value});login(false);
  });
 }
 action(box,t.add,async()=>{
  const step=await api(keys+'register/options',{password:password.value});
  const publicKey=PublicKeyCredential.parseCreationOptionsFromJSON(step.options);
  const response=await navigator.credentials.create({publicKey});
  await api(keys+'register/verify',{transaction:step.transaction,response:response.toJSON(),label:t.key});
  await security();
 },true);
 if(current.keys.length)action(box,current.requireBoth?t.either:t.both,async()=>{
  const result=await api(keys+'policy',{password:password.value,requireBoth:!current.requireBoth});
  access='';
  if(!result.recoveryCodes.length)return login(false);
  const codes=page(t.codes);
  el(codes,'pre',result.recoveryCodes.join('\n'));
  action(codes,t.signin,()=>login(false));
 });
 action(box,t.back,home);
}
function rolePicker(box,temporary){
 const picker=el(box,'select');picker.setAttribute('aria-label',t.share);
 for(const role of temporary?['view','edit','temporary']:['view','edit'])el(picker,'option',t[role]).value=role;
 return picker;
}
async function home(){
 zone='';
 const [zones,shares,credentials]=await Promise.all([api('zones'),api('shares'),api('auth/passkeys')]);
 const box=page(t.spaces);
 if(!credentials.keys.length)action(box,t.add,security,true);
 for(const area of zones.items.filter(z=>z.name!=='Personal')){
  action(box,area.name,()=>openZone(area,true,shares.items));
 }
 const name=field(box,t.name);
 action(box,t.create,async()=>{await api('zones',{name:name.value});await home()},true);
 const contacts=el(main,'section');el(contacts,'h2',t.share);
 for(const item of shares.items){
  const row=el(contacts,'section');
  el(row,'h3',item.label+' · '+t[item.state]);
  if(item.name)el(row,'p',item.name+' · '+t[item.role]+' · '+new Date(item.grantExpires).toLocaleDateString());
  if(item.state==='pending'){
    el(row,'p',item.guestName);
    const proof=field(row,t.code);
    action(row,t.approve,async()=>{await api('shares/'+item.id+'/approve',{code:proof.value.trim()});await home()},true);
  }
  action(row,t.revoke,async()=>{
    if(!confirm(t.revoke))return;
    const suffix=item.state==='active' && item.zoneId && !item.temporary?'/grants/'+item.zoneId:'';
    await api('shares/'+item.id+suffix,undefined,'DELETE');await home();
  });
 }
 action(contacts,t.refresh,home);
 action(contacts,t.security,security);
 action(contacts,t.logout,async()=>{try{await api('auth/logout',{})}finally{login(false)}});
}
function invite(box,contacts){
 const row=el(box,'section');el(row,'h2',t.share);el(row,'p',t.warning);
 const name=field(row,t.friend);
 const role=rolePicker(row,true);
 action(row,t.share,async()=>{
   const temporary=role.value==='temporary';
   const share=await api('shares',{label:name.value,zoneId:zone,temporary,role:temporary?'view':role.value});
   const link=new URL(share.link,location.origin).href;
   const output=field(row,t.invited);output.readOnly=true;output.value=link;
   action(row,t.copy,()=>navigator.clipboard.writeText(link));
 },true);
 const seen=new Set();
 for(const c of contacts){
  if(c.state!=='active'||c.temporary||seen.has(c.id))continue;
  seen.add(c.id);
  const card=el(row,'section');el(card,'h3',c.label);
  const choice=rolePicker(card,false);
  choice.value=contacts.find(item=>item.id===c.id&&item.zoneId===zone)?.role||'view';
  action(card,t.save,async()=>{await api('shares/'+c.id+'/grants',{zoneId:zone,role:choice.value});await home()});
 }
}
async function upload(file){
 const image=await createImageBitmap(file);
 const scale=Math.min(1,2560/Math.max(image.width,image.height));
 const canvas=document.createElement('canvas');
 canvas.width=Math.round(image.width*scale);canvas.height=Math.round(image.height*scale);
 canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);image.close();
 const photo=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.9));
 const data=await photo.arrayBuffer();
 const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data)),b=>b.toString(16).padStart(2,'0')).join('');
 await api('assets/'+hash,data,'PUT');
 await api('records',{type:'tupa.photo',payload:{assetId:hash,mime:'image/jpeg'}});
}
async function openZone(area,owner,contacts){
 zone=area.id||area.zoneId;
 const box=page(area.name);
 const version=generation,editable=owner||area.role==='edit';
 const reload=()=>openZone(area,owner,contacts);
 action(box,t.back,owner?home:shared);
 action(box,t.refresh,reload);
 if(owner)invite(box,contacts);
 if(editable){
   const title=field(box,t.name),note=field(box,t.note,'textarea');
   action(box,t.save,async()=>{await api('records',{type:'tupa.note',payload:{title:title.value,content:note.value}});await reload()},true);
 }
 if(owner){
  const file=field(box,t.photo,'file');file.accept='image/jpeg,image/png,image/webp';
  action(box,t.photo,async()=>{if(file.files[0]){await upload(file.files[0]);await reload()}});
 }
 async function load(offset){
  const list=await api('records?limit=20&offset='+offset);
  for(const record of list.items){
   if(version!==generation)return;
   const card=el(main,'section'),p=record.payload;
   el(card,'h2',String(p.title||record.type));
   if(record.type==='tupa.note'&&editable){
    const note=field(card,t.note,'textarea');note.value=p.content;
    action(card,t.save,async()=>{await api('records/'+record.id,{patch:{content:note.value}},'PATCH');await reload()});
   }else el(card,'pre',p.content||JSON.stringify(p,null,2));
   if(p.assetId){
    const download=async()=>{
     const blob=await api('assets/'+p.assetId);
     if(version!==generation)return;
     const url=URL.createObjectURL(blob);urls.push(url);
     if(record.type==='tupa.photo'){const img=el(card,'img');img.alt=p.title||t.photo;img.src=url}
     const link=el(card,'a',t.download);link.href=url;link.download=record.type==='tupa.photo'?'photo.jpg':'file';
    };
    if(record.type==='tupa.photo')await download();else action(card,t.download,download);
   }
  }
  if(list.next!=null&&version===generation){
    const next=action(main,t.more,async()=>{next.remove();await load(list.next)});
  }
 }
 await load(0);
}
const storageKey='tupa-guest';
let memory;
function forget(){localStorage.removeItem(storageKey);sessionStorage.removeItem(storageKey);memory=null;access='';zone=''}
async function shared(){
 zone='';
 const visitor=memory||JSON.parse(sessionStorage.getItem(storageKey)||localStorage.getItem(storageKey)||'null');
 if(!visitor){page(t.spaces);return}
 access=visitor.accessToken;
 let info;
 try{info=await api('shared')}catch(e){page(t.spaces);throw e}
 const box=page(info.owner);
 if(info.state==='pending'){el(box,'p',t.pair);el(box,'h2',visitor.code)}
 for(const item of info.items){
   action(box,item.name+' · '+t[item.role],()=>openZone(item,false,[]),true);
   el(box,'p',new Date(item.expires).toLocaleDateString());
 }
 action(box,t.refresh,shared);
 action(box,t.leave,async()=>{if(confirm(t.leave)){await api('shared',undefined,'DELETE');forget();page(t.spaces)}});
}
if(!guest)login(setup);
else if(/^[a-f0-9]{64}$/.test(invitation)){
 const box=page(t.accept),name=field(box,t.name),remember=field(box,t.remember,'checkbox');
 action(box,t.accept,async()=>{
  const visitor=await api('shares/claim',{invitation,name:name.value});
  forget();memory=visitor;
  (remember.checked?localStorage:sessionStorage).setItem(storageKey,JSON.stringify(visitor));
  await shared();
 },true);
}else shared().catch(fail);
`;
