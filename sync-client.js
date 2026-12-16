(() => {
'use strict';
const byId=id=>document.getElementById(id);
const el=(tag,text='',cls='')=>{const n=document.createElement(tag);n.textContent=text;n.className=cls;return n;};
const button=(text,fn,cls='')=>{const n=el('button',text,cls);n.type='button';n.onclick=fn;return n;};
const section=title=>{const n=el('section','','card');n.append(el('h2',title));return n;};
const fmt=value=>new Intl.DateTimeFormat('zh-TW',{timeZone:'Asia/Taipei',dateStyle:'short',timeStyle:'short'}).format(value);
const staff=section('跨裝置家屬留言');
const family=section('傳訊息給中心');
const staffView=byId('staff'),familyView=byId('family');
const status=el('p','','muted');
status.setAttribute('role','status');
const familyStatus=el('p','','muted');
familyStatus.setAttribute('role','status');
const staffMessages=el('div');
const familyMessages=el('div');
const staffControls=el('div','','row spaced');
const linkBox=el('div');
const replyDrafts=new Map();
const sentDraft={text:'',id:''};
let invite='', pairedElder='', sigStaff='', sigFamily='', staffBusy=false, familyBusy=false;
let requestGeneration=0;
let staffKey='';
try { staffKey=sessionStorage.getItem('care-sync-staff')||''; } catch {}
try {invite=sessionStorage.getItem('care-sync-invite')||'';}catch{}
const fragment=new URLSearchParams(location.hash.slice(1)).get('family');
if(fragment&&/^[0-9a-f]{64}$/.test(fragment)){
  invite=fragment;
  try{sessionStorage.setItem('care-sync-invite',invite);}catch{}
  history.replaceState(null,'',location.pathname+location.search);
}
function urlFor(elder){return '/api/sync/staff?elder='+encodeURIComponent(elder);}
async function api(path,data,key=''){
  const headers={'Accept':'application/json'};
  const credential=key||(path.startsWith('/api/sync/staff')?staffKey:'');
  if(credential)headers.Authorization='Bearer '+credential;
  if(data)headers['Content-Type']='application/json';
  const response=await fetch(new URL(path,document.querySelector('meta[name=care-sync-origin]').content),{method:data?'POST':'GET',headers,body:data?JSON.stringify(data):undefined,cache:'no-store'});
  const result=await response.json().catch(()=>({}));
  if(!response.ok)throw Object.assign(new Error(result.error||'暫時無法連線，請稍後重試。'),{status:response.status});
  return result;
}
function problem(target,error){target.textContent=error.message||'暫時無法連線，請稍後重試。';}
function entry(message){
  const card=el('article','','note');
  card.append(el('p',message.body,'actiontext'),el('p',fmt(message.sent_at),'muted'));
  if(message.reply)card.append(el('p','中心回覆：'+message.reply,'actiontext'),el('p',fmt(message.replied_at),'muted'));
  return card;
}
function drawStaff(list,elder){
  const signature=JSON.stringify([elder,list]);
  if(signature===sigStaff)return;
  sigStaff=signature;
  staffMessages.replaceChildren();
  if(!list.length)staffMessages.append(el('p','此個案目前沒有跨裝置留言。','muted'));
  for(const message of list){
    const item=entry(message);
    if(!message.reply){
      const label=el('label','跨裝置回覆');
      const input=el('textarea');
      input.maxLength=500;input.value=replyDrafts.get(message.id)||'';
      input.oninput=()=>replyDrafts.set(message.id,input.value);
      label.append(input);
      const send=button('送出中心回覆',async()=>{
        if(!input.value.trim()){status.textContent='請先填寫回覆。';input.focus();return;}
        send.disabled=true;
        try{
          await api(urlFor(elder),{action:'reply',id:message.id,reply:input.value});
          replyDrafts.delete(message.id);
          await refreshStaff();
        }catch(error){problem(status,error);}
        finally{send.disabled=false;}
      },'primary');
      item.append(label,send);
    }
    staffMessages.append(item);
  }
}
function showInvite(key){
  const address=new URL('./',location.href);
  address.hash='family='+key;
  const label=el('label','家屬專屬連結');
  const field=el('input');field.readOnly=true;field.value=address.href;
  field.onclick=()=>field.select();
  label.append(field);
  const copy=button('複製家屬連結',async()=>{
    try{await navigator.clipboard.writeText(field.value);status.textContent='已複製家屬連結。';}
    catch{field.focus();field.select();status.textContent='請複製選取的家屬連結。';}
  });
  linkBox.replaceChildren(label,copy);
}
let wasPaired=false;
const pair=button('建立家屬配對連結',async()=>{
  const elder=byId('people').value;
  if(wasPaired&&!window.confirm('更新後，舊的家屬配對連結會失效。要繼續嗎？'))return;
  pair.disabled=true;
  try{
    const result=await api(urlFor(elder),{action:'pair'});
    if(byId('people').value===elder){showInvite(result.invite);await refreshStaff();}
  }catch(error){problem(status,error);}
  finally{pair.disabled=false;}
},'primary');
const loginDialog=el('dialog');
const loginTitle=el('h2','場域人員登入');
const loginForm=el('form');
const keyLabel=el('label','場域操作金鑰');
const keyInput=el('input');
keyInput.type='password';keyInput.required=true;keyInput.autocomplete='off';
keyLabel.append(keyInput);
const submitLogin=el('button','登入','primary');
submitLogin.type='submit';
const closeLogin=button('取消',()=>loginDialog.close());
loginForm.append(keyLabel,submitLogin,closeLogin);
loginDialog.append(loginTitle,loginForm);
document.body.append(loginDialog);
const signIn=button('登入後建立配對連結',()=>loginDialog.showModal());
loginForm.onsubmit=event=>{
  event.preventDefault();
  keyInput.setCustomValidity('');
  const value=keyInput.value.trim().toLowerCase();
  if(!/^[0-9a-f]{64}$/.test(value)){
    keyInput.setCustomValidity('請輸入完整的場域操作金鑰。');
    keyInput.reportValidity();
    return;
  }
  staffKey=value;
  try { sessionStorage.setItem('care-sync-staff',staffKey); } catch {}
  keyInput.value='';
  loginDialog.close();
  refreshStaff();
};
keyInput.oninput=()=>keyInput.setCustomValidity('');
const signOut=button('登出',()=>{
  staffKey='';
  try { sessionStorage.removeItem('care-sync-staff'); } catch {}
  refreshStaff();
});
signOut.hidden=true;
staffControls.append(signIn,pair,signOut);pair.hidden=true;signIn.hidden=true;
staff.append(el('p','選擇示範個案，登入後建立專屬連結。家屬用手機開啟該連結，中心可在另一台裝置使用場域操作金鑰查看與回覆。','muted'),status,staffControls,linkBox,staffMessages);
staffView.querySelector('.hero').after(staff);
async function refreshStaff(){
  if(staffView.hidden)return;
  const elder=byId('people').value;
  const generation=++requestGeneration;
  try{
    const result=await api(urlFor(elder));
    if(generation!==requestGeneration)return;
    signIn.hidden=true;pair.hidden=false;signOut.hidden=false;
    wasPaired=result.paired;
    pair.textContent=result.paired?'更新家屬配對連結':'建立家屬配對連結';
    status.textContent=result.paired?'配對連結到期：'+fmt(result.expiresAt):'還沒有配對。請建立連結，再傳給家屬。';
    drawStaff(result.messages,elder);
  }catch(error){
    if(generation!==requestGeneration)return;
    pair.hidden=true;signOut.hidden=true;signIn.hidden=error.status!==401;
    sigStaff='';staffMessages.replaceChildren();linkBox.replaceChildren();
    problem(status,error);
  }
}
const form=el('form');
const familyLabel=el('label','跨裝置交代事項');
const messageInput=el('textarea');
messageInput.required=true;messageInput.maxLength=500;
messageInput.placeholder='例如：明天上午會晚一點到中心。';
familyLabel.append(messageInput);
const send=el('button','送出跨裝置留言','primary');send.type='submit';send.disabled=true;
form.append(familyLabel,send);
form.onsubmit=async event=>{
  event.preventDefault();
  const text=messageInput.value.trim();
  if(!text||!invite||!pairedElder||send.disabled)return;
  if(sentDraft.text!==text||!sentDraft.id){sentDraft.text=text;sentDraft.id=crypto.randomUUID();}
  send.disabled=true;
  try{
    await api('/api/sync/family',{id:sentDraft.id,text},invite);
    messageInput.value='';sentDraft.text='';sentDraft.id='';
    await refreshFamily();
  }catch(error){problem(familyStatus,error);if(error.status===401)pairedElder='';}
  finally{send.disabled=!pairedElder;}
};
family.append(el('p','這裡的留言與中心回覆可以跨裝置同步。緊急事項請直接聯繫中心。','muted'),familyStatus,form,familyMessages);
family.hidden=!invite;
familyView.querySelector('.hero').after(family);
function drawFamily(list){
  const signature=JSON.stringify(list);
  if(signature===sigFamily)return;
  sigFamily=signature;
  familyMessages.replaceChildren();
  if(!list.length)familyMessages.append(el('p','目前沒有跨裝置留言。','muted'));
  for(const message of list)familyMessages.append(entry(message));
}
async function refreshFamily(){
  if(!invite)return;
  try{
    const result=await api('/api/sync/family',undefined,invite);
    const select=byId('people');
    if(!pairedElder){
      select.value=result.elder;
      select.dispatchEvent(new Event('change'));
    }
    pairedElder=result.elder;
    familyView.classList.add('sync-connected');
    familyStatus.textContent='已配對 · '+select.querySelector('option[value="'+result.elder+'"]').textContent;
    send.disabled=false;
    drawFamily(result.messages);
  }catch(error){
    problem(familyStatus,error);
    if(error.status===401){pairedElder='';send.disabled=true;sigFamily='';familyMessages.replaceChildren();}
  }
}
byId('people').addEventListener('change',()=>{linkBox.replaceChildren();staffMessages.replaceChildren();sigStaff='';void refreshStaff();});
byId('tab-staff').addEventListener('click',()=>void refreshStaff());
byId('tab-family').addEventListener('click',()=>void refreshFamily());
byId('go-message').addEventListener('click',event=>{
  if(!invite)return;
  event.stopImmediatePropagation();
  messageInput.focus();
},true);
const style=el('style','.sync-connected .card:has(#family-message){display:none}');
document.head.append(style);
if(invite){byId('tab-family').click();}
else void refreshStaff();
setInterval(async()=>{
  if(document.hidden)return;
  if(!staffBusy&&!staffView.hidden){
    staffBusy=true;
    try{await refreshStaff();}finally{staffBusy=false;}
  }
  if(invite&&!familyBusy&&!familyView.hidden){
    familyBusy=true;
    try{await refreshFamily();}finally{familyBusy=false;}
  }
},4000);
})();

