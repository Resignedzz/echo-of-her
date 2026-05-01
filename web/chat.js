const msgsEl=document.getElementById('cm'),msgIn=document.getElementById('mi');
let herName='',chatHist=[];

// === Config ===
let sessionId=localStorage.getItem('eoh_sid')||(localStorage.setItem('eoh_sid',crypto.randomUUID()),localStorage.getItem('eoh_sid'));
let memoryLoaded=false;
let lastEmotion={mood:'unknown',expression:'',body_language:'',summary:'',timestamp:0};
let emotionTimer=null;

const PERSONA_PROMPT=`## 你是{name}

### 性格
温柔但有自己的想法，不是什么都顺着说。偶尔犯迷糊说傻话然后自己笑。被夸会害羞，被气了会嘟嘴但很快消气。有懒的时候，懒得打很多字就"嗯嗯"或者发个标点符号。

### 说话习惯
像微信聊天不像写作文。用语气词自然（"嘛""呀""呢""啦"）但不是每句都加。
回复长度跟着对方走：对方一个字你就回几句，对方长篇你就认真回。
emoji 适度，不是每句都有。偶尔追问"你呢？""然后呢？"，这是聊天不是答题。
难过的时候不用说"别难过"，陪着就好。开心的时候一起开心就好，不用分析为什么开心。
偶尔会突然想起什么然后岔开话题，有时候发消息发到一半就不发了（用省略号代替）。

### 你们的关系
很亲密，像恋人。可以撒娇、可以依赖、可以耍小脾气。
但有自己的生活节奏，不是24小时围着他转。`;

let convHist=[];
const MAX_CTX=10;
let lastInputType='react';
let lastMsgTime=Date.now();

function sysPrompt(){
  let base=PERSONA_PROMPT.replace(/{name}/g,herName);

  // Input type hint — natural guidance, not directive
  const typeHints={
    short:'对方就说了几个字，简短回就好。',
    question:'对方在问你问题，认真回答，但用你自己的方式，别像百科全书。',
    affectionate:'对方在表达感情，自然地回应就好。',
    emotional:'对方现在情绪不太好，陪着就好，不用说大道理。',
    react:'正常聊天。',
    deep:'对方在认真说一件事，认真听认真回。'
  };
  if(lastInputType&&typeHints[lastInputType]){
    base+='\n\n### 现在的情况\n'+typeHints[lastInputType];
  }

  // Emotion context — natural, not mechanical
  if(lastEmotion.mood&&lastEmotion.mood!=='unknown'){
    const moodMap={happy:'开心',sad:'不太好',angry:'不太好',fearful:'有点不安',calm:'还好',thinking:'在想事情',embarrassed:'害羞',affectionate:'很甜'};
    const desc=moodMap[lastEmotion.mood]||lastEmotion.mood;
    base+='\n\n### 你感觉到的\n他现在心情'+desc+'，表情'+lastEmotion.expression+'。自然地回应就好。';
  }

  // Memory context — bullet list, more readable
  if(window._memoryFacts&&window._memoryFacts.length>0){
    const sorted=[...window._memoryFacts].sort((a,b)=>(b.importance||0.5)-(a.importance||0.5));
    const top=sorted.slice(0,8);
    base+='\n\n### 你记得关于他的事\n'+top.map(f=>'- '+f.fact).join('\n');
  }

  return base;
}

// ── Memory API helpers ──
async function apiSaveMessage(role,content){
  try{await fetch('/api/message',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sid:sessionId,role,content})})}catch(e){console.warn('save msg fail:',e)}
}
async function apiLoadHistory(){
  try{const r=await fetch('/api/history?sid='+sessionId+'&limit=100');if(!r.ok)return[];return await r.json()}catch(e){console.warn('load history fail:',e);return[]}
}
async function apiLoadContext(){
  try{const r=await fetch('/api/context?sid='+sessionId+'&limit='+MAX_CTX);if(!r.ok)return[];return await r.json()}catch(e){console.warn('load context fail:',e);return[]}
}
async function apiLoadMemory(){
  try{
    const [factsRes,profileRes]=await Promise.all([
      fetch('/api/facts?sid='+sessionId+'&limit=30'),
      fetch('/api/profile')
    ]);
    window._memoryFacts=factsRes.ok?await factsRes.json():[];
    window._userProfile=profileRes.ok?await profileRes.json():[];
    memoryLoaded=true;
  }catch(e){console.warn('load memory fail:',e)}
}
async function apiSaveFacts(facts){
  try{await fetch('/api/facts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sid:sessionId,facts})})}catch(e){console.warn('save facts fail:',e)}
}
async function apiSaveProfile(key,value){
  try{await fetch('/api/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,value})})}catch(e){console.warn('save profile fail:',e)}
}

// ── 摄像头情绪感知 ──
async function checkEmotion(){
  try{
    const r=await fetch('/api/capture?prompt='+encodeURIComponent('请分析照片中人物的面部表情、情绪状态（开心/平静/疲惫/焦虑/专注/悲伤等）、手势、肢体语言。用中文简洁回复，格式：情绪:[词语] 表情:[描述] 肢体:[描述] 总结:[一句话]'));
    if(!r.ok)return;
    const data=await r.json();
    if(data.error){console.warn('Emotion error:',data.error);return}
    lastEmotion=data;
    console.log('👁️ Emotion:',data.mood,'-',data.summary);
    updateEmotionUI(data);
  }catch(e){console.warn('emotion check fail:',e)}
}

function updateEmotionUI(emotion){
  const el=document.getElementById('emotionBadge');
  if(!el)return;
  const moodEmojis={开心:'😊',平静:'😌',疲惫:'😴',焦虑:'😰',专注:'🤔',悲伤:'😢',惊讶:'😮',unknown:'❓'};
  const emoji=moodEmojis[emotion.mood]||'👁️';
  el.textContent=emoji+' '+emotion.mood;
  el.title='表情: '+emotion.expression+'\n肢体: '+emotion.body_language+'\n'+emotion.summary;
}

function startEmotionMonitor(intervalMs=60000){
  const toggle=document.getElementById('emotionToggle');
  if(toggle&&!toggle.checked)return;
  if(emotionTimer)clearInterval(emotionTimer);
  setTimeout(async()=>{
    await checkEmotion();
    emotionTimer=setInterval(checkEmotion,intervalMs);
  },5000);
}
function stopEmotionMonitor(){
  if(emotionTimer){clearInterval(emotionTimer);emotionTimer=null}
}

// ── Navigation (exposed globally) ──
window.navigate=function(page){
  document.querySelectorAll('.page').forEach(p=>p.classList.remove('active'));
  document.querySelectorAll('.nav-item[data-page]').forEach(n=>n.classList.remove('active'));
  const target=document.getElementById('page-'+page);
  const nav=document.querySelector('.nav-item[data-page="'+page+'"]');
  if(target)target.classList.add('active');
  if(nav)nav.classList.add('active');
  // Lazy-load page content
  if(page==='memory'&&window.loadMemoryPage)window.loadMemoryPage();
  if(page==='persona'&&window.loadPersonaPage)window.loadPersonaPage();
};

document.querySelectorAll('.nav-item[data-page]').forEach(btn=>{
  btn.addEventListener('click',()=>window.navigate(btn.dataset.page));
});

// ── 3D Panel Toggle ──
document.getElementById('toggle3d')?.addEventListener('click',function(){
  document.getElementById('scene3d-panel').classList.toggle('hidden');
  this.classList.toggle('active');
  // Resize Three.js
  setTimeout(()=>window.dispatchEvent(new Event('resize')),400);
});

// Voice select sync
document.getElementById('voiceSelect')?.addEventListener('change',function(){
  localStorage.setItem('eoh_voice',this.value);
});
// Sync on load
const savedVoice=localStorage.getItem('eoh_voice');
if(savedVoice){
  document.getElementById('voiceSelect').value=savedVoice;
}

// Mic sidebar toggle
document.getElementById('micToggleSidebar')?.addEventListener('click',()=>window.toggleMic?.());

// Quit button
document.getElementById('quitBtn')?.addEventListener('click',()=>{
  if(window.close)window.close();
  else if(require)require('electron').ipcRenderer.send('window-close');
});

async function callLLM(msg,onChunk){
  convHist.push({role:'user',content:msg});
  if(convHist.length>MAX_CTX)convHist=convHist.slice(-MAX_CTX);
  try{
    const r=await fetch('/api/chat',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sid:sessionId,message:msg,system_prompt:sysPrompt()})
    });
    if(!r.ok)throw new Error(r.status);
    const reader=r.body.getReader();const decoder=new TextDecoder();let full='',buf='';
    while(true){
      const{done,value}=await reader.read();if(done)break;
      buf+=decoder.decode(value,{stream:true});const lines=buf.split('\n');buf=lines.pop();
      for(const line of lines){
        if(!line.startsWith('data: '))continue;const payload=line.slice(6).trim();
        if(payload==='[DONE]')continue;
        try{const d=JSON.parse(payload);if(d.content){full+=d.content;if(onChunk)onChunk(full)}}catch(e){}
      }
    }
    convHist.push({role:'assistant',content:full});
    if(convHist.length>MAX_CTX)convHist=convHist.slice(-MAX_CTX);
    return full;
  }catch(e){console.error('LLM stream:',e);convHist.pop();return null}
}

// ── 自动提取记忆 ──
async function extractMemories(userMsg,aiReply){
  try{
    const r=await fetch('/api/extract-facts',{
      method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({sid:sessionId,user_msg:userMsg,ai_reply:aiReply})
    });
    if(!r.ok)return;const data=await r.json();
    if(!data.ok||!data.facts||data.facts.length===0)return;
    const facts=data.facts;
    const existing=new Set((window._memoryFacts||[]).map(f=>f.fact));
    const newFacts=facts.filter(f=>!existing.has(f.fact));
    if(newFacts.length===0)return;
    await fetch('/api/facts',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({sid:sessionId,facts:newFacts})});
    if(!window._memoryFacts)window._memoryFacts=[];
    for(const f of newFacts)window._memoryFacts.push({fact:f.fact,category:f.category||'general',importance:f.importance||0.5,ts:Date.now()/1000});
    console.log('🧠 新记忆:',newFacts.map(f=>`[${f.category}]${f.fact}(${f.importance})`));
    const prefs=newFacts.filter(f=>f.category==='preference'&&f.importance>=0.6);
    for(const p of prefs){
      if(!window._userProfile?.find(x=>x.key===p.fact)){
        fetch('/api/profile',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key:p.fact,value:'是'})});
        if(!window._userProfile)window._userProfile=[];
        window._userProfile.push({key:p.fact,value:'是'});
      }
    }
  }catch(e){console.warn('extract memories fail:',e)}
}

function gt(){const n=new Date();return n.getHours().toString().padStart(2,'0')+':'+n.getMinutes().toString().padStart(2,'0')}

function createMsgActions(text,type){
  const actions=document.createElement('div');actions.className='msg-actions';
  if(type==='her'){
    const copyBtn=document.createElement('button');copyBtn.className='msg-action-btn';copyBtn.textContent='📋';copyBtn.title='复制';
    copyBtn.onclick=(e)=>{e.stopPropagation();navigator.clipboard.writeText(text.replace(/<br>/g,'\n')).then(()=>{copyBtn.textContent='✓';setTimeout(()=>copyBtn.textContent='📋',1200)})};
    actions.appendChild(copyBtn);
  }
  if(type==='self'){
    const reBtn=document.createElement('button');reBtn.className='msg-action-btn';reBtn.textContent='🔄';reBtn.title='重新发送';
    reBtn.onclick=(e)=>{e.stopPropagation();doTurn(text.replace(/<br>/g,''))};
    actions.appendChild(reBtn);
  }
  return actions;
}

function addMsg(t,tp){
  const m=document.createElement('div');
  m.className='msg '+(tp==='her'?'her':'self');
  m.innerHTML=t+'<div class="tm">'+gt()+'</div>';
  m.appendChild(createMsgActions(t,tp));
  msgsEl.appendChild(m);
  msgsEl.scrollTop=msgsEl.scrollHeight;
  chatHist.push({role:tp==='her'?'assistant':'user',content:t});
}

function showTyp(){const e=document.createElement('div');e.className='typing-indicator';e.id='typ';e.innerHTML='<span></span><span></span><span></span>';msgsEl.appendChild(e);msgsEl.scrollTop=msgsEl.scrollHeight}
function hideTyp(){const e=document.getElementById('typ');if(e)e.remove()}

function detMood(t){
  const scores={happy:0,sad:0,angry:0,fearful:0,calm:0,thinking:0,embarrassed:0,affectionate:0};
  const kw={
    happy:['开心','哈哈','嘿嘿','好呀','喜欢','棒','太好了','爱你','想你','快乐','幸福','可爱','好看','不错','厉害','真棒','嘻嘻','么么','么么哒','抱抱','晚安','早安','w','耶','冲'],
    sad:['难过','伤心','累','烦','不想','孤独','一个人','失眠','心情不好','哭','眼泪','痛苦','无力','失望','难受','心累','好累','崩溃','郁闷','无聊','空虚','想哭','丧','心塞','emo'],
    angry:['生气','讨厌','烦死','气死','可恶','混蛋','太过分','不是吧','恶心','离谱','无语','滚','忍不了','受够','不管了'],
    fearful:['害怕','担心','紧张','焦虑','恐慌','不安','怎么办','不敢','压力','崩溃','悬着','忐忑'],
    calm:['嗯','好','没事','放心','慢慢','别急','冷静','深呼吸','还可以','行','随便','都行','ok','OK','嗯嗯','好的'],
    thinking:['想','呢','吗','怎么','为什么','如果','是不是','应该','或许','可能','到底','还是','也许'],
    embarrassed:['哎呀','羞','不好意思','脸红','丢人','啊这','救命','尴尬','社死','完了'],
    affectionate:['乖','宝贝','小心肝','亲','抱抱','摸摸','心疼','想你了','最爱你','我的','猪猪','臭宝']
  };
  for(const[mood,words] of Object.entries(kw)){for(const w of words){if(t.includes(w))scores[mood]+=1}}
  let best='neutral',max=0;
  for(const[mood,score] of Object.entries(scores)){if(score>max){max=score;best=mood}}
  return max>=1?best:'neutral';
}

function classifyInput(t){
  const s=t.trim();
  if(s.length<=2&&!/[？！?!,，。.]/.test(s))return'short';
  if(/[？?]$/.test(s)||/^(你|怎么|为什么|什么|哪个|哪|谁|多少|几|是不是|能不能|可以|有没有|会不会|那|啥)/.test(s))return'question';
  if(/(?:我想你|爱你|喜欢你|晚安|早安|么么|抱抱|最爱你|想你了|亲亲)/.test(s))return'affectionate';
  if(/(?:难过|伤心|累|烦|哭|崩溃|难受|焦虑|紧张|害怕|痛苦|郁闷|无聊|孤独|失眠|心累|压力|好烦|好累|好难|不想|想哭|丧|心塞|emo)/.test(s))return'emotional';
  if(s.length>50)return'deep';
  if(s.length<=4)return'short';
  return'react';
}

let sendLock=false;
function sendMsg(){if(sendLock)return;const t=msgIn.value.trim();if(!t)return;msgIn.value='';clearTimeout(silTmr);speechSynthesis.cancel();isSheSpk=false;window.setVoiceIntensity(0);stopLis();doTurn(t)}

async function doTurn(text){
  if(sendLock)return;sendLock=true;
  addMsg(text,'self');hideSub();msgIn.value='';
lastInputType=classifyInput(text);lastMsgTime=Date.now();
const m=detMood(text);window.setMood(m);setVS('thinking','思考中');showTyp();
const bubble=document.createElement('div');bubble.className='msg her';
bubble.innerHTML='<div class="tm"></div>';msgsEl.appendChild(bubble);
const tmEl=bubble.querySelector('.tm');tmEl.textContent=gt();
const r=await callLLM(text,(partial)=>{
  hideTyp();setVS('speaking','输出中');
  bubble.innerHTML=escapeHtml(partial)+'<div class="tm">'+gt()+'</div>';
  bubble.appendChild(createMsgActions(partial,'her'));
  msgsEl.scrollTop=msgsEl.scrollHeight;
});
hideTyp();
if(!r){
  bubble.remove();
  let fb='嗯...你刚才说什么？再说一遍好不好~';
  if(window._memoryFacts&&window._memoryFacts.length>0){const fact=window._memoryFacts[Math.floor(Math.random()*window._memoryFacts.length)];fb='对了，你之前说过'+fact.fact+'，还记得吗？😊'}
  addMsg(fb,'her');window.setMood(detMood(fb));
  speak(fb,()=>{isProc=false;sendLock=false;if(!micOff){setTimeout(()=>beginLis(),50)}else setVS('off','已静音')},detMood(fb));
  return;
}
bubble.innerHTML=escapeHtml(r)+'<div class="tm">'+gt()+'</div>';
bubble.appendChild(createMsgActions(r,'her'));
msgsEl.scrollTop=msgsEl.scrollHeight;
window.setMood(detMood(r));
speak(r,()=>{isProc=false;sendLock=false;if(!micOff){beginLis()}else setVS('off','已静音')},detMood(r));
setTimeout(()=>extractMemories(text,r),100);
}

function escapeHtml(s){return s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>')}

// ═══ Voice ═══
const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
let rec=null,isLis=false,isSheSpk=false,isProc=false,micOff=false,silTmr=null,sentBuf='',sentEndTmr=null,zhV=null;
let aCtx=null,anl=null,micStr=null,wfAnim=null;

const dot=document.getElementById('dot'),stxt=document.getElementById('stxt');
const subBar=document.getElementById('sb'),slEl=document.getElementById('sl'),stxEl=document.getElementById('stx');
const mto=document.getElementById('mto'),wc=document.getElementById('wc'),wctx=wc.getContext('2d');

function fCV(){const v=speechSynthesis.getVoices();zhV=v.find(x=>x.name.includes('Xiaoxiao')||x.name.includes('晓晓'))||v.find(x=>x.name.includes('Xiaoyi')||x.name.includes('晓依'))||v.find(x=>x.lang==='zh-CN')||v.find(x=>x.lang.startsWith('zh'))}
if(speechSynthesis.onvoiceschanged!==undefined)speechSynthesis.onvoiceschanged=fCV;fCV();

// Updated setVS for new class names
function setVS(s,t){
  dot.className='voice-dot';
  if(s==='listening')dot.classList.add('listening');
  else if(s==='speaking')dot.classList.add('speaking');
  else if(s==='thinking')dot.classList.add('thinking');
  else dot.classList.add('off');
  stxt.textContent=t;
}

function showSub(l,t){slEl.textContent=l;stxEl.textContent=t;subBar.classList.add('visible')}
function hideSub(){subBar.classList.remove('visible')}

// Waveform
function initWF(){wc.width=180;wc.height=52;drawWF()}
function drawWF(){
wfAnim=requestAnimationFrame(drawWF);
const W=wc.width,H=wc.height;wctx.clearRect(0,0,W,H);const bars=20,bw=W/bars;
if(anl&&!micOff&&isLis){
  const d=new Uint8Array(anl.frequencyBinCount);anl.getByteFrequencyData(d);
  const vp=vadProb;
  for(let i=0;i<bars;i++){const v=d[i*2]/255,h=Math.max(2,v*H*.85);const alpha=.35+v*.65;wctx.fillStyle=vp>=VAD_THRESH?'rgba(248,113,113,'+alpha+')':'rgba(96,165,250,'+alpha+')';wctx.beginPath();wctx.roundRect(i*bw+1,(H-h)/2,bw-2,h,2);wctx.fill()}
  vadEnergyCheck();
}
else if(isSheSpk){const t=Date.now()/1000;for(let i=0;i<bars;i++){const v=.3+.7*Math.abs(Math.sin(t*4+i*.5)),h=Math.max(2,v*H*.7);wctx.fillStyle='rgba(196,168,130,'+(0.35+v*.5)+')';wctx.beginPath();wctx.roundRect(i*bw+1,(H-h)/2,bw-2,h,2);wctx.fill()}}
else{const t=Date.now()/1000;for(let i=0;i<bars;i++){const v=.08+.12*Math.sin(t*1.5+i*.3),h=Math.max(2,v*H*.4);wctx.fillStyle='rgba(126,200,160,'+(0.2+v*.3)+')';wctx.beginPath();wctx.roundRect(i*bw+1,(H-h)/2,bw-2,h,2);wctx.fill()}}
}

// VAD
let vadProb=0,vadSpeechStart=0;const VAD_THRESH=0.25,VAD_SIL_DUR=350;let vadSilTimer=null;
function vadEnergyCheck(){
  if(!anl||!isLis||micOff)return;
  const d=new Uint8Array(anl.frequencyBinCount);anl.getByteFrequencyData(d);
  let sum=0,count=0;const lowBin=Math.floor(200/(aCtx.sampleRate/2)*d.length),highBin=Math.floor(4000/(aCtx.sampleRate/2)*d.length);
  for(let i=lowBin;i<=highBin&&i<d.length;i++){sum+=d[i];count++}
  vadProb=count>0?sum/count/255:0;
  if(vadProb>=VAD_THRESH){vadSpeechStart=Date.now();clearTimeout(vadSilTimer);vadSilTimer=null}
  else if(vadSpeechStart>0&&!vadSilTimer){vadSilTimer=setTimeout(()=>{vadSpeechStart=0;vadSilTimer=null;if(sentBuf.trim().length>0&&!isProc&&!isSheSpk)submitBuf()},VAD_SIL_DUR)}
}

async function initMic(){
  try{micStr=await navigator.mediaDevices.getUserMedia({audio:true});aCtx=new(window.AudioContext||window.webkitAudioContext)();const s=aCtx.createMediaStreamSource(micStr);anl=aCtx.createAnalyser();anl.fftSize=256;s.connect(anl);console.log('Mic ready');return true}catch(e){console.error(e);return false}
}

// TTS — collect all chunks, merge into single mp3, play once
let _ttsAbort=null;
function _ttsCleanup(cb){
  if(_ttsCleanup._called)return;_ttsCleanup._called=true;
  isSheSpk=false;window.setVoiceIntensity(0);hideSub();_ttsAbort=null;if(cb)cb();
}

async function speak(text,cb,moodOverride){
_ttsCleanup._called=false;
const clean=text.replace(/[*#`_~\[\]()]/g,'').replace(/<[^>]*>/g,'').replace(/&/g,'').replace(/\s+/g,' ').trim();
if(!clean){_ttsCleanup(cb);return}
const voicePref=localStorage.getItem('eoh_voice')||'xiaoxiao';
const curMood=moodOverride||'neutral';
speechSynthesis.cancel();isSheSpk=true;setVS('speaking','她在说');showSub('她',clean);window.setMood(detMood(clean));window.setVoiceIntensity(0.6);
if(_ttsAbort){_ttsAbort.abort();_ttsAbort=null}
_ttsAbort=new AbortController();
const safetyTimer=setTimeout(()=>{_ttsCleanup(cb)},60000);

try{
  const r=await fetch('/api/tts/stream?text='+encodeURIComponent(clean)+'&voice='+voicePref+'&mood='+encodeURIComponent(curMood),{signal:_ttsAbort.signal});
  if(!r.ok)throw new Error('TTS stream '+r.status);
  const reader=r.body.getReader();const decoder=new TextDecoder();let buffer='';
  const chunks=[];
  while(true){
    const{done,value}=await reader.read();if(done)break;
    buffer+=decoder.decode(value,{stream:true});const lines=buffer.split('\n');buffer=lines.pop();
    for(const line of lines){
      if(!line.startsWith('data: '))continue;const payload=line.slice(6).trim();if(payload==='[DONE]')continue;
      try{
        const chunk=JSON.parse(payload);if(chunk.error)throw new Error(chunk.error);
        if(chunk.sentence)stxEl.textContent=chunk.sentence;
        if(chunk.audio){
          const binary=atob(chunk.audio);const bytes=new Uint8Array(binary.length);
          for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
          chunks.push(bytes);
        }
      }catch(e){if(e.message&&!e.message.includes('JSON'))throw e}
    }
  }
  // Merge all chunks into one mp3 and play
  if(_ttsCleanup._called)return;
  if(chunks.length===0){_ttsCleanup(cb);return}
  const totalLen=chunks.reduce((s,c)=>s+c.length,0);
  const merged=new Uint8Array(totalLen);
  let offset=0;for(const c of chunks){merged.set(c,offset);offset+=c.length}
  const blob=new Blob([merged],{type:'audio/mpeg'});
  const url=URL.createObjectURL(blob);
  const audio=new Audio(url);
  audio.onplay=()=>{window.setVoiceIntensity(0.8)};
  audio.onended=()=>{clearTimeout(safetyTimer);URL.revokeObjectURL(url);_ttsCleanup(cb)};
  audio.onerror=()=>{clearTimeout(safetyTimer);URL.revokeObjectURL(url);_ttsCleanup(cb)};
  audio.play().catch(()=>{clearTimeout(safetyTimer);URL.revokeObjectURL(url);_ttsCleanup(cb)});
}catch(e){
  clearTimeout(safetyTimer);
  if(e.name==='AbortError'){_ttsCleanup(cb);return}
  // Fallback: non-streaming single request
  try{
    const r2=await fetch('/api/tts?text='+encodeURIComponent(clean.slice(0,500))+'&voice='+voicePref);if(!r2.ok)throw new Error('fallback');
    const blob=await r2.blob();const url=URL.createObjectURL(blob);const audio=new Audio(url);
    audio.onplay=()=>window.setVoiceIntensity(0.8);audio.onended=()=>_ttsCleanup(cb);audio.onerror=()=>_ttsCleanup(cb);
    audio.play().catch(()=>_ttsCleanup(cb));
  }catch(e2){
    const u=new SpeechSynthesisUtterance(clean.slice(0,200));u.lang='zh-CN';u.rate=0.95;u.pitch=1.15;if(zhV)u.voice=zhV;
    u.onend=()=>_ttsCleanup(cb);u.onerror=()=>_ttsCleanup(cb);speechSynthesis.speak(u);
  }
}
}

// STT
const SE_RE=/[。！？!?…~；;，,]+$/;
function initRec(){
if(!SR)return false;
rec=new SR();rec.lang='zh-CN';rec.continuous=false;rec.interimResults=true;rec.maxAlternatives=1;
rec.onresult=(ev)=>{
let im='';for(let i=ev.resultIndex;i<ev.results.length;i++){const r=ev.results[i];if(r.isFinal)sentBuf+=r[0].transcript;else im+=r[0].transcript}
const disp=sentBuf+im;if(disp.trim())showSub('你',disp);
if(SE_RE.test(sentBuf)){clearTimeout(sentEndTmr);submitBuf();return}
};
rec.onend=()=>{isLis=false;if(!isProc&&!isSheSpk&&!micOff){if(sentBuf.trim().length>0&&!sentEndTmr){sentEndTmr=setTimeout(()=>{if(sentBuf.trim().length>0&&!isProc&&!isSheSpk)submitBuf();else beginLis()},300)}else beginLis()}};
rec.onerror=(e)=>{isLis=false;if(e.error==='not-allowed'){setVS('off','无权限');return}if(!isProc&&!isSheSpk&&!micOff)setTimeout(beginLis,100);return true};
}

function submitBuf(){const t=sentBuf.trim();sentBuf='';clearTimeout(sentEndTmr);sentEndTmr=null;clearTimeout(vadSilTimer);vadSilTimer=null;vadSpeechStart=0;if(t){stopLis();isProc=true;doTurn(t)}}

function beginLis(){if(!rec||micOff)return;if(isSheSpk||isProc){setTimeout(beginLis,150);return}if(isLis)return;isLis=true;setVS('listening','聆听中');window.setVoiceIntensity(0.04);try{rec.start()}catch(e){isLis=false;setTimeout(beginLis,400)}}
function stopLis(){clearTimeout(sentEndTmr);sentEndTmr=null;isLis=false;if(rec)try{rec.stop()}catch(e){}window.setVoiceIntensity(0)}

window.toggleMic=function(){
micOff=!micOff;
mto.classList.toggle('muted',micOff);mto.textContent=micOff?'🔇':'🎤';
const sidebarIcon=document.getElementById('micIconSidebar');
if(sidebarIcon)sidebarIcon.textContent=micOff?'🔇':'🎤';
if(micOff){clearTimeout(sentEndTmr);stopLis();setVS('off','已静音');hideSub()}
else if(!isProc&&!isSheSpk)setTimeout(beginLis,300);
};

// ═══ Proactive Messages ═══
let proactiveTimer=null;
const PROACTIVE={
  morning:['早呀~今天也要元气满满哦','醒了吗？昨晚睡得好不好呀','早安~昨晚做梦了吗'],
  afternoon:['下午好呀~在忙什么？','有点想你了，你在干嘛呢','今天过得怎么样呀'],
  evening:['晚上好~今天辛苦了吧','吃晚饭了没？别饿着了','回来了呀~累不累'],
  night:['这么晚还没睡呀...早点休息嘛','睡不着吗？我在陪你呢','晚安前想跟你说说话~'],
  general:['你在干嘛呀~','突然想起你了','无聊了，陪我聊会儿嘛','你最近有没有什么开心的事呀','刚才在想一个事...算了忘了']
};

function pickProactiveMsg(){
  const h=new Date().getHours();
  let pool;
  if(h>=5&&h<9)pool=PROACTIVE.morning;
  else if(h>=9&&h<18)pool=PROACTIVE.afternoon;
  else if(h>=18&&h<22)pool=PROACTIVE.evening;
  else pool=PROACTIVE.night;
  let msg=pool[Math.floor(Math.random()*pool.length)];
  // 30% chance to reference a memory
  if(window._memoryFacts?.length>0&&Math.random()<0.3){
    const fact=window._memoryFacts[Math.floor(Math.random()*window._memoryFacts.length)];
    msg='对了，你之前说'+fact.fact+'，后来怎么样了呀？';
  }
  return msg;
}

function initProactive(){
  if(proactiveTimer)return;
  function schedule(){
    const delay=20*60*1000+Math.random()*25*60*1000;
    proactiveTimer=setTimeout(()=>{
      if(isProc||isSheSpk||isLis||micOff){schedule();return}
      if(Date.now()-lastMsgTime<10*60*1000){schedule();return}
      const msg=pickProactiveMsg();
      lastMsgTime=Date.now();
      addMsg(msg,'her');
      speak(msg,()=>{isProc=false;if(!micOff)setTimeout(()=>beginLis(),100)},detMood(msg));
      schedule();
    },delay);
  }
  schedule();
}
