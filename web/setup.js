let rpmAvatarUrl = null;

window.openRPMDemo = function() {
  document.getElementById('rpm-overlay').classList.remove('hidden');
  const frame = document.getElementById('rpm-frame');
  frame.src = 'https://demo.readyplayer.me/avatar?frameApi&bodyType=fullbody&clearCache';
};

window.closeRPM = function() {
  document.getElementById('rpm-overlay').classList.add('hidden');
  document.getElementById('rpm-frame').src = '';
};

window.addEventListener('message', (event) => {
  if (event.data?.source !== 'readyplayerme') return;
  if (event.data.eventName === 'v1.avatar.exported') {
    rpmAvatarUrl = event.data.data.url;
    console.log('Avatar exported:', rpmAvatarUrl);
    closeRPM();
    document.getElementById('ai').value = rpmAvatarUrl;
    begin();
  }
});

function begin(){
herName=document.getElementById('ni').value.trim()||'她';
document.getElementById('dn').textContent=herName;
document.getElementById('chatTitle').textContent='与 '+herName+' 的对话';
document.getElementById('so').classList.add('hidden');
document.getElementById('app').classList.remove('hidden');
localStorage.setItem('eoh_sid',sessionId);
localStorage.setItem('eoh_n',herName);

const avatarUrl=document.getElementById('ai').value.trim()||'../model.glb';
window.loadAvatar(avatarUrl);

fetch('/api/session?sid='+encodeURIComponent(sessionId)+'&name='+encodeURIComponent(herName)+'&avatar='+encodeURIComponent(avatarUrl)).catch(e=>console.warn('session reg fail:',e));

setTimeout(async()=>{
document.getElementById('vb').classList.add('on');
initWF();

// Load settings
if(window.initSettingsPage)window.initSettingsPage();

startEmotionMonitor(parseInt(document.getElementById('emotionInterval')?.value)||60000);

const [history]=await Promise.all([apiLoadHistory(),apiLoadMemory()]);

if(history.length>0){
  convHist=history.filter(m=>m.role==='user'||m.role==='assistant').slice(-MAX_CTX).map(m=>({role:m.role,content:m.content}));
}

const recentHistory=history.slice(-30);
if(recentHistory.length>0){
  for(const m of recentHistory){
    if(m.role==='user'||m.role==='assistant'){
      const tp=m.role==='user'?'self':'her';
      const el=document.createElement('div');
      el.className='msg '+(tp==='her'?'her':'self');
      const time=new Date(m.ts*1000);
      const hm=time.getHours().toString().padStart(2,'0')+':'+time.getMinutes().toString().padStart(2,'0');
      el.innerHTML=m.content+'<div class="tm">'+hm+'</div>';
      msgsEl.appendChild(el);
    }
  }
  msgsEl.scrollTop=msgsEl.scrollHeight;
}

if(!await initMic()){addMsg('需要麦克风权限才能语音对话哦~','her');setVS('off','无麦克风');return}
if(!initRec()){addMsg('浏览器不支持语音识别，请用 Chrome','her');setVS('off','不支持');return}

initProactive();

let greeting='你好呀~初次见面，请多关照 ✨';
if(history.length>0){
  const hour=new Date().getHours();
  if(hour>=23||hour<5) greeting='这么晚还没睡呀...我一直在等你呢 🌙';
  else if(hour<12) greeting='早呀~又见面了 ☀️';
  else if(hour<18) greeting='下午好呀~今天过得怎么样？';
  else greeting='晚上好~今天辛苦了吧 ✨';
}
addMsg(greeting,'her');
speak(greeting,()=>{isProc=false;setTimeout(()=>beginLis(),100)});
},1200);
}

const savedName=localStorage.getItem('eoh_n');
if(savedName)document.getElementById('ni').value=savedName;
document.getElementById('ni').addEventListener('keydown',e=>{if(e.key==='Enter')begin()});

// Particles (subtle floating motes in setup overlay)
(function(){
  const container=document.getElementById('so');
  if(!container)return;
  for(let i=0;i<12;i++){
    const p=document.createElement('div');
    p.style.cssText=`position:absolute;width:${1+Math.random()*1.5}px;height:${1+Math.random()*1.5}px;background:var(--accent);border-radius:50%;pointer-events:none;opacity:0;left:${Math.random()*100}%;bottom:-10px;animation:floatUp ${12+Math.random()*18}s linear ${Math.random()*14}s infinite`;
    container.appendChild(p);
  }
})();
