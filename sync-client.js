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
const staffVoices=el('section','','family-voices');
const familyMessages=el('div');
const staffControls=el('div','','row spaced');
const linkBox=el('div');
const replyDrafts=new Map();
const sentDraft={text:'',id:''};
let invite='', pairedElder='', sigStaff='', sigFamily='', staffBusy=false, familyBusy=false;
let requestGeneration=0;
let voiceSignature='',staffAudioURL='';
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
function drawVoices(list,elder){
  const signature=JSON.stringify([elder,list]);
  if(signature===voiceSignature)return;
  voiceSignature=signature;
  if(staffAudioURL){URL.revokeObjectURL(staffAudioURL);staffAudioURL='';}
  staffVoices.replaceChildren(el('h3','家屬傳來的溫暖語音'));
  if(!list.length)staffVoices.append(el('p','這位長輩目前沒有家屬語音。','muted'));
  const player=el('audio');
  player.controls=true;
  player.hidden=true;
  const feedback=el('p','','muted');
  feedback.setAttribute('role','status');
  for(const voice of list){
    const title='播放語音 · '+fmt(voice.sent_at);
    const play=button(title,async()=>{
      play.disabled=true;
      try {
        const result=await api(urlFor(elder)+'&voice='+encodeURIComponent(voice.id));
        if(voiceSignature!==signature||staffView.hidden)return;
        if(staffAudioURL)URL.revokeObjectURL(staffAudioURL);
        const bytes=Uint8Array.from(atob(result.audio),character=>character.charCodeAt(0));
        staffAudioURL=URL.createObjectURL(new Blob([bytes],{type:result.mime}));
        player.src=staffAudioURL;
        player.hidden=false;
        feedback.textContent=title;
        await player.play().catch(()=>{feedback.textContent='已載入語音，請按播放器的播放鍵。';});
      }catch(error){problem(feedback,error);}
      finally{play.disabled=false;}
    },'spaced');
    staffVoices.append(play);
  }
  staffVoices.append(player,feedback);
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
staff.append(el('p','選擇示範個案，登入後建立專屬連結。家屬用手機開啟該連結，中心可在另一台裝置使用場域操作金鑰查看與回覆。','muted'),status,staffControls,linkBox,staffMessages,staffVoices);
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
    drawVoices(result.voices||[],elder);
  }catch(error){
    if(generation!==requestGeneration)return;
    pair.hidden=true;signOut.hidden=true;signIn.hidden=error.status!==401;
    sigStaff='';staffMessages.replaceChildren();linkBox.replaceChildren();
    voiceSignature='';staffVoices.replaceChildren();
    if(staffAudioURL){URL.revokeObjectURL(staffAudioURL);staffAudioURL='';}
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
const voiceSection=el('section','','family-voices');
const voiceStatus=el('p','','muted');
voiceStatus.setAttribute('role','status');
const uploadLabel=el('label','上傳音檔');
const upload=el('input');
upload.type='file';
upload.accept='.m4a,.mp3,.wav,.webm,.ogg,.mp4,audio/*';
uploadLabel.append(upload);
const preview=el('audio');
preview.controls=true;
preview.hidden=true;
const formats={m4a:'audio/mp4',mp4:'audio/mp4',mp3:'audio/mpeg',wav:'audio/wav',webm:'audio/webm',ogg:'audio/ogg'};
let voiceDraft=null,previewURL='',recorder=null,recordTimeout;
function setVoiceDraft(blob){
  if(!blob?.size)return;
  const mime=formats[blob.name?.split('.').at(-1).toLowerCase()]||blob.type.split(';')[0];
  if(!Object.values(formats).includes(mime)||blob.size>512*1024){
    voiceStatus.textContent='請使用 512 KB 以內的 M4A、MP3、WAV、WebM 或 Ogg 音檔。';
    return;
  }
  if(previewURL)URL.revokeObjectURL(previewURL);
  previewURL=URL.createObjectURL(new Blob([blob],{type:mime}));
  preview.src=previewURL;
  preview.hidden=false;
  voiceDraft={blob,mime,id:crypto.randomUUID()};
  sendVoice.disabled=false;
  voiceStatus.textContent='可以先試聽，確認後再送給中心。';
}
upload.onchange=()=>setVoiceDraft(upload.files[0]);
const record=button('開始錄音',async()=>{
  if(recorder?.state==='recording'){recorder.stop();return;}
  record.disabled=true;
  let stream;
  try {
    stream=await navigator.mediaDevices.getUserMedia({audio:true});
    if(familyView.hidden||voiceSection.hidden){
      stream.getTracks().forEach(track=>track.stop());
      return;
    }
    const parts=[];
    recorder=new MediaRecorder(stream,{audioBitsPerSecond:64000});
    recorder.ondataavailable=event=>{if(event.data.size)parts.push(event.data);};
    recorder.onstop=()=>{
      clearTimeout(recordTimeout);
      stream.getTracks().forEach(track=>track.stop());
      record.textContent='開始錄音';
      setVoiceDraft(new Blob(parts,{type:recorder.mimeType}));
    };
    recorder.start();
    record.textContent='停止錄音';
    voiceStatus.textContent='錄音中，最多 15 秒。';
    recordTimeout=setTimeout(()=>{if(recorder.state==='recording')recorder.stop();},15000);
  }catch{
    stream?.getTracks().forEach(track=>track.stop());
    voiceStatus.textContent='目前無法錄音，可以改用上傳音檔。';
  }finally{record.disabled=false;}
});
record.hidden=!window.MediaRecorder||!navigator.mediaDevices?.getUserMedia;
const sendVoice=button('送出語音給中心',async()=>{
  if(!pairedElder||!voiceDraft)return;
  sendVoice.disabled=true;
  const draft=voiceDraft;
  try {
    const bytes=new Uint8Array(await draft.blob.arrayBuffer());
    let binary='';
    for(const byte of bytes)binary+=String.fromCharCode(byte);
    await api('/api/sync/family',{action:'voice',id:draft.id,mime:draft.mime,audio:btoa(binary)},invite);
    if(voiceDraft===draft){
      voiceDraft=null;
      preview.pause();
      preview.removeAttribute('src');
      preview.hidden=true;
      URL.revokeObjectURL(previewURL);
      previewURL='';
      upload.value='';
    }
    voiceStatus.textContent='語音已送給中心。';
  }catch(error){problem(voiceStatus,error);}
  finally{sendVoice.disabled=!voiceDraft;}
},'primary');
sendVoice.disabled=true;
voiceSection.hidden=true;
voiceSection.append(el('h3','傳一段溫暖語音'),record,uploadLabel,preview,sendVoice,voiceStatus);
family.append(voiceSection);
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
    voiceSection.hidden=false;
    familyView.classList.add('sync-connected');
    familyStatus.textContent='已配對 · '+select.querySelector('option[value="'+result.elder+'"]').textContent;
    send.disabled=false;
    drawFamily(result.messages);
  }catch(error){
    problem(familyStatus,error);
    if(error.status===401){pairedElder='';send.disabled=true;sigFamily='';familyMessages.replaceChildren();voiceSection.hidden=true;}
  }
}
byId('people').addEventListener('change',()=>{
  linkBox.replaceChildren();staffMessages.replaceChildren();sigStaff='';
  drawVoices([],byId('people').value);
  void refreshStaff();
});
function stopFamilyRecording(){if(recorder?.state==='recording')recorder.stop();}
byId('tab-staff').addEventListener('click',()=>{stopFamilyRecording();void refreshStaff();});
byId('tab-audit').addEventListener('click',stopFamilyRecording);
window.addEventListener('pagehide',stopFamilyRecording);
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

