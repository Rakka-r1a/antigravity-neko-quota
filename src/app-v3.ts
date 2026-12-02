import {App,applyDocumentTheme,applyHostStyleVariables} from '@modelcontextprotocol/ext-apps';
import {SOURCE,layout} from './source-layout';

// [FIX 2026.11.28] 按龙娘源码移植画布与状态机；V1.2 源文件和安装页面均保留。
type Item={title?:string;label?:string;window?:'5h'|'weekly';remainingPercent:number;resetTime:string;resetCountdown?:string;modelCount?:number;modelsPreview?:string};
type Snapshot={ok:boolean;error?:string;fetchedAt:string;quotaSource?:'summary'|'legacy';groups:Item[];models:Item[];account?:{planName?:string;promptCredits?:number|null;flowCredits?:number|null}};
type Settings={scale:number;bubbleScale:number;auto:boolean;all:boolean;credits:boolean;motion:boolean;sound:boolean;autoUpdate:boolean;volume:number};
type Bridge={quota:()=>Promise<Snapshot>;state:()=>Promise<unknown>;save:(s:unknown)=>Promise<unknown>;moveBy:(x:number,y:number)=>void;finishMove:()=>void;dock:(side:string)=>void;resize:(size:unknown)=>void;passthrough:(ignore:boolean)=>void;hold?:(held:boolean)=>void;checkUpdate?:()=>Promise<UpdateInfo>;installUpdate?:()=>Promise<UpdateInfo>;restart?:()=>void;onPointer?:(fn:(p:{x:number;y:number})=>void)=>void;settingsOpen?:(open:boolean)=>void;onShown:(fn:()=>void)=>void;onFacing?:(fn:(side:string)=>void)=>void};
type UpdateInfo={ok:boolean;currentVersion?:string;latestVersion?:string;available?:boolean;canInstall?:boolean;installed?:boolean;message?:string};
// const VERSION='1.4.3'; // old: 前端硬编码版本
declare const __NEKO_VERSION__:string;
const VERSION=__NEKO_VERSION__; // [FIX 2026.11.29] 构建从 package.json 注入。
const native=(window as Window&{nekoDesktop?:Bridge&{onCanvasSide?:(fn:(side:number)=>void)=>void}}).nekoDesktop;
const standalone=window.parent===window;
const query=new URLSearchParams(location.search),demo=standalone&&query.get('demo')==='1';
const app=new App({name:'Neko Quota',version:VERSION},{});
const $=(id:string)=>document.getElementById(id)!;
const settings:Settings={scale:1,bubbleScale:1,auto:true,all:false,credits:false,motion:true,sound:true,autoUpdate:false,volume:.25};
let snapshot:Snapshot|null=null,refreshError='',refreshing=false,connected=false,lastAttempt=0;
let mode:'hidden'|'quota'|'quote'='hidden',closing=false,sceneEpoch=0,sceneStarted=0,sceneDeadline=0,sceneTimer:number|undefined,resetTimer:number|undefined,closeTimer:number|undefined,refreshTimer:number|undefined;
let pageIndex=0,quoteIndex=0,menuOpen=false,held=false,suppressClick=false,displayFixedTime=false;
// let lastNativeSide=0,alpha:HTMLCanvasElement|null=null; // old: 初版固定画布
let lastNativeLayout='',alpha:HTMLCanvasElement|null=null; // [FIX 2026.11.28] 独立缩放时同步角色落点，供原生拖动镜像补偿。
let nativeCanvasSide:number|undefined;
const animations:Animation[]=[];
const key='neko-quota:settings:v3';
const safe=(value:unknown)=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const pct=(n:unknown)=>typeof n==='number'&&Number.isFinite(n)?Math.max(0,Math.min(100,n)):null;
function validSettings(value:unknown):Partial<Settings>{
  if(!value||typeof value!=='object')return {};
  const source=value as Record<string,unknown>,result:Record<string,unknown>={};
  for(const name of ['auto','all','credits','motion','sound','autoUpdate'])if(typeof source[name]==='boolean')result[name]=source[name];
  for(const name of ['scale','bubbleScale'])if(typeof source[name]==='number'&&Number.isFinite(source[name])&&source[name]>=.6&&source[name]<=2.5)result[name]=Math.round(source[name]*10)/10;
  if(typeof source.volume==='number'&&Number.isFinite(source.volume))result.volume=Math.max(0,Math.min(1,source.volume));
  return result;
}
try{Object.assign(settings,validSettings(JSON.parse(localStorage.getItem(key)||localStorage.getItem('neko-quota:settings:v2')||'{}')));}catch{}
// [FIX 2026.11.28] 气泡开关不是启动偏好；和上游 collapsed=true 一样，每次启动先收起。
function save(){
  try{localStorage.setItem(key,JSON.stringify(settings));}catch{}
  if(native)void native.save(settings).catch(()=>{});
  else if(connected)void app.callServerTool({name:'save_widget_settings',arguments:{settings}},{timeout:5000}).catch(()=>{});
}
function place(element:HTMLElement,position:{x:number;y:number;width?:number;height?:number;size?:number}){
  element.style.left=position.x+'px';element.style.top=position.y+'px';
  if(position.width!==undefined||position.size!==undefined)element.style.width=(position.width??position.size)+'px';
  if(position.height!==undefined||position.size!==undefined)element.style.height=(position.height??position.size)+'px';
}
function applyLayout(requestNative=true){
  const state=layout(settings.scale,settings.bubbleScale);
  // if(native&&requestNative&&state.side!==lastNativeSide){lastNativeSide=state.side;native.resize({width:state.side,height:state.side});} // old: 初版固定画布
  const nativeLayout={width:state.side,height:state.side,girlLeft:state.girlLeft};const signature=JSON.stringify(nativeLayout);
  if(native&&requestNative&&signature!==lastNativeLayout){lastNativeLayout=signature;native.resize(nativeLayout);} // [FIX 2026.11.28] 对齐上游拖过中线时保持抓取位置的逻辑。
  // const side=native?Math.min(innerWidth,innerHeight):Math.min(innerWidth,state.side); // old: 移动时系统逻辑像素舍入会引起缩放
  const side=native?(nativeCanvasSide??Math.min(innerWidth,innerHeight)):Math.min(innerWidth,state.side);
  $('viewport').style.width=side+'px';$('viewport').style.height=side+'px';$('canvas').style.transform=`scale(${side/SOURCE.frame})`;
  place($('character'),{x:state.girlLeft,y:state.girlTop,size:state.girlSize});
  place($('bubble-mount'),{x:state.bubbleLeft,y:state.bubbleTop});$('bubble-mount').style.transform=`scale(${state.bubble})`;
  place($('tail'),state.tail);place($('tail-near'),state.near);place($('menu-button'),state.menu);
  $('viewport').dataset.motion=String(settings.motion);
  for(const [id,value] of [['scale',settings.scale*100],['bubble-scale',settings.bubbleScale*100],['volume',settings.volume*100]] as const){($(`${id}`) as HTMLInputElement).value=String(Math.round(value));$(`${id}-value`).textContent=Math.round(value)+'%';}
  if(menuOpen)positionMenu();
}
function rows():Item[]{
  if(!snapshot?.ok)return [];
  // const input=(settings.all?snapshot.models:snapshot.groups)||[]; // old: 合并新旧额度会混淆时间窗口
  const showModels=settings.all||snapshot.quotaSource==='legacy';
  const input=(showModels?snapshot.models:snapshot.groups)||[];
  const valid=input.filter(row=>row&&pct(row.remainingPercent)!==null);
  if(showModels||snapshot.quotaSource==='summary')return valid;
  // 同数值、同重置时间仅作显示合并，不据此声称存在共享配额池。
  const groups=new Map<string,Item>();
  for(const row of valid){const id=`${row.remainingPercent}|${row.resetTime}`,old=groups.get(id);if(old){const titles=new Set(`${old.title} / ${row.title||row.label}`.split(' / '));old.title=[...titles].join(' / ');old.modelsPreview=[old.modelsPreview,row.modelsPreview||row.label||row.title].filter(Boolean).join(', ');old.modelCount=(old.modelCount||1)+(row.modelCount||1);}else groups.set(id,{...row,title:row.title||row.label});}
  return [...groups.values()].sort((a,b)=>a.remainingPercent-b.remainingPercent);
}
const windowLabel=(row:Item)=>row.window==='5h'?'5 小时':row.window==='weekly'?'每周':'';
// [FIX 2026.12.01] 每页显示一个官方模型组，两个窗口永远各占一行。
function quotaPages(all:Item[]){
  if(!settings.all&&snapshot?.quotaSource==='summary'){
    const groups=new Map<string,Item[]>();
    for(const row of all){
      const title=row.title||'模型';
      if(!groups.has(title))groups.set(title,[]);
      groups.get(title)!.push(row);
    }
    if(groups.size)return [...groups].map(([title,items])=>({title,items}));
  }
  const title=snapshot?.ok&&snapshot.quotaSource==='legacy'?'模型额度 · 旧接口':settings.all?'单模型额度':'剩余额度';
  return Array.from({length:Math.max(1,Math.ceil(all.length/2))},(_,i)=>({title,items:all.slice(i*2,i*2+2)}));
}
function resetText(row:Item){
  const target=Date.parse(row.resetTime);if(!Number.isFinite(target))return row.resetCountdown||'未提供重置时间';
  const date=new Date(target);
  if(displayFixedTime){const now=new Date();return `${date.toDateString()===now.toDateString()?'今日':`${String(date.getMonth()+1).padStart(2,'0')}-${String(date.getDate()).padStart(2,'0')}`} ${date.toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})} 重置`;}
  const mins=Math.max(0,Math.ceil((target-Date.now())/60000));if(!mins)return '等待额度更新';const days=Math.floor(mins/1440),hours=Math.floor(mins%1440/60),minutes=mins%60;
  return (days?`${days} 天 ${hours} 小时`:hours?`${hours} 小时 ${minutes} 分`:`${minutes} 分`)+'后重置';
}
function renderQuota(){
  ($('refresh') as HTMLButtonElement).disabled=refreshing;$('refresh').setAttribute('aria-busy',String(refreshing));
  // const visible=all.slice(pageIndex*2,pageIndex*2+2); // old: 固定两行切分可能混合两个模型组
  const all=rows(),sections=quotaPages(all),pages=sections.length;
  pageIndex=Math.max(0,Math.min(pageIndex,pages-1));
  const {title,items:visible}=sections[pageIndex];
  $('scene').querySelector('h1')!.textContent=title;
  if(!snapshot)$('quota-list').innerHTML='<p class="empty">正在读取额度…</p>';
  else if(!snapshot.ok)$('quota-list').innerHTML=`<p class="empty">${safe(snapshot.error||'暂时读取不到额度')}<br>点击刷新重试</p>`;
  else if(!visible.length)$('quota-list').innerHTML='<p class="empty">当前服务未返回额度</p>';
  else $('quota-list').innerHTML=visible.map(row=>{const n=pct(row.remainingPercent)!,label=windowLabel(row)||row.title||row.label||'模型',tier=n<20?'low':n<50?'mid':'high';return `<div class="quota-item" data-tier="${tier}"><div class="quota-row"><span class="quota-label" title="${safe(row.modelsPreview||label)}">${safe(label)}</span><span class="quota-percent">${Number.isInteger(n)?n:n.toFixed(1)}%</span></div><div class="bar" role="meter" aria-label="${safe(label)} 剩余额度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${n}"><span class="fill" style="transform:scaleX(${n/100})"></span></div><div class="reset">${safe(resetText(row))}</div></div>`;}).join('');
  $('pager').hidden=pages===1;$('page-label').textContent=`${pageIndex+1}/${pages}`;
  const account=snapshot?.account,credits=[];
  if(account?.promptCredits!=null)credits.push('Prompt '+account.promptCredits);if(account?.flowCredits!=null)credits.push('Flow '+account.flowCredits);
  $('meta').textContent=credits.join(' / ');$('meta').hidden=!settings.credits||pages>1||!!refreshError;
  $('notice').hidden=!refreshError;$('notice').textContent=refreshError?'刷新失败，显示上次数据':'';
  $('bubble-mount').title=all.map(row=>`${row.title||row.label}${row.window?' · '+windowLabel(row):''}：${row.remainingPercent}% ${resetText(row)}`).concat(credits).join('\n');
  $('mode').textContent=settings.all?'查看分组限额':'查看全部模型';$('auto').textContent=`自动刷新：${settings.auto?'开':'关'}`;$('credits').textContent=`Credits：${settings.credits?'显示':'隐藏'}`;$('motion').textContent=`交互动画：${settings.motion?'开':'关'}`;$('sound').textContent=`按压音效：${settings.sound?'开':'静音'}`;
  $('show-quota').textContent=mode==='quota'?'收起额度':'查看额度';
}
function accept(value:unknown){if(!value||typeof value!=='object'||typeof (value as Snapshot).ok!=='boolean')throw Error('额度服务返回格式无效');const next=value as Snapshot;if(!next.ok&&snapshot?.ok)refreshError=next.error||'读取失败';else{snapshot=next;refreshError='';}renderQuota();}
async function refresh(){
  if(refreshing)return;refreshing=true;lastAttempt=Date.now();renderQuota();
  try{if(native)accept(await native.quota());else if(standalone){if(location.protocol==='file:')throw Error('请从插件或本机预览服务打开');const response=await fetch(demo?'/__neko_demo':'/__neko_snapshot',{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('读取失败');accept(await response.json());}else{if(!connected)throw Error('插件宿主尚未连接');const response=await app.callServerTool({name:'refresh_quota',arguments:{}},{timeout:20000});accept(response.structuredContent);}}
  catch(error){const text=error instanceof Error?error.message:'读取失败';if(snapshot?.ok)refreshError=text;else snapshot={ok:false,error:text,fetchedAt:new Date().toISOString(),groups:[],models:[]};}
  finally{refreshing=false;renderQuota();}
}
function schedule(){clearInterval(refreshTimer);if(settings.auto)refreshTimer=window.setInterval(()=>{if(!document.hidden&&Date.now()-lastAttempt>=(!snapshot?.ok||refreshError?5000:60000))void refresh();},5000);}
const motion=()=>settings.motion&&!matchMedia('(prefers-reduced-motion:reduce)').matches;
function cancelAnimations(){for(const animation of animations)animation.cancel();animations.length=0;}
function animate(element:HTMLElement,frames:Keyframe[],duration:number,delay=0){if(!motion())return;animations.push(element.animate(frames,{duration,delay,easing:'cubic-bezier(.25,.1,.25,1)',fill:'both'}));}
function renewTtl(delay=0){
  clearTimeout(sceneTimer);clearTimeout(resetTimer);displayFixedTime=false;sceneStarted=Date.now()+delay;sceneDeadline=sceneStarted+SOURCE.ttl;renderQuota();
  resetTimer=window.setTimeout(()=>{if(mode==='quota'){displayFixedTime=true;renderQuota();}},delay+2000);
  // sceneTimer=window.setTimeout(()=>{if(menuOpen||held){renewTtl();return;}hideScene();},delay+SOURCE.ttl); // old: 设置或按压可无限续期
  sceneTimer=window.setTimeout(expireScene,delay+SOURCE.ttl); // [FIX 2026.11.29] 到期按绝对时间收起，不因菜单或残留按压状态续命。
}
function expireScene(){if(mode!=='hidden'&&!closing&&Date.now()>=sceneDeadline)hideScene();}
function openScene(next:'quota'|'quote'){
  const wasHidden=mode==='hidden'||closing;closing=false;sceneEpoch++;clearTimeout(closeTimer);cancelAnimations();mode=next;$('viewport').dataset.scene=next;$('quote').hidden=next!=='quote';
  if(next==='quote'){
    const min=rows().length?Math.min(...rows().map(row=>row.remainingPercent)):null;
    const choices=min===null?['等我连上 Antigravity，\n再帮你盯额度。']:min<20?['等重置以后，\n再一起开工喵。','戳我也变不出额度喵。']:['额度我看着，\n你专心把事情做好。','嗯？又来看本喵了？','慢慢来，我在这儿。'];
    $('quote').textContent=choices[quoteIndex++%choices.length];
  }
  if(wasHidden){for(const [id,delay] of [['tail-near',0],['tail',130],['bubble',260]] as const)animate($(id),[{opacity:0,transform:'scale(.7)'},{opacity:1,transform:'scale(1)'}],200,delay);animate($('scene'),[{opacity:0},{opacity:1}],160,360);}
  else{const target=next==='quote'?$('quote'):$('scene');animate(target,[{opacity:0},{opacity:1}],160);}
  renewTtl(motion()?(wasHidden?SOURCE.openDuration:160):0);renderQuota();if(wasHidden&&next==='quota')void refresh();
}
function hideScene(){
  if(mode==='hidden'||closing)return;closing=true;const epoch=++sceneEpoch;clearTimeout(sceneTimer);clearTimeout(resetTimer);cancelAnimations();
  animate($('scene'),[{opacity:1},{opacity:0}],160);
  for(const [id,delay] of [['bubble',100],['tail',200],['tail-near',300]] as const)animate($(id),[{opacity:1,transform:'scale(1)'},{opacity:0,transform:'scale(.7)'}],180,delay);
  closeTimer=window.setTimeout(()=>{if(epoch!==sceneEpoch)return;mode='hidden';closing=false;$('viewport').dataset.scene='hidden';cancelAnimations();renderQuota();},motion()?510:0);
}
// function clickCharacter(){if(mode==='hidden')openScene('quota');else if(mode==='quote')openScene('quota');else renewTtl();} // old: 重复点击只重置倒计时
// function nextScene(){if(mode==='quota')openScene('quote');else if(mode==='quote')hideScene();} // old: 点气泡先切台词，需要再点才能关
// [FIX 2026.11.29] 角色开关气泡；点气泡正文直接关闭。台词通过设置中的独立入口打开。
function clickCharacter(){if(mode==='hidden'||closing)openScene('quota');else hideScene();}
function nextScene(){hideScene();}

// [FIX 2026.12.02] 按下触发第一声；松开触发第二声，快点时按龙娘时序等第一声播完再留 60ms。
type ClickClips={press:AudioBuffer;release:AudioBuffer};
// let audio:AudioContext|undefined,buffers:Promise<{press:AudioBuffer;release:AudioBuffer}>|undefined,audioEpoch=0,pressStarted=0; // old: 两次独立等待异步音频状态
let audio:AudioContext|undefined,buffers:Promise<ClickClips>|undefined,audioEpoch=0;
let pressAudio:Promise<{clips:ClickClips;endsAt:number}|undefined>|undefined;
const nodes:AudioBufferSourceNode[]=[];
function stopSound(){audioEpoch++;pressAudio=undefined;for(const node of nodes)try{node.stop();}catch{}nodes.length=0;}
async function prepareAudio(){
  audio??=new AudioContext();await audio.resume();
  buffers??=Promise.all(['press','release'].map(async name=>{const base64=($(name+'-clip') as HTMLAudioElement).getAttribute('src')!.split(',')[1];const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));return audio!.decodeAudioData(bytes.buffer);})).then(([press,release])=>({press,release}));
  return buffers;
}
function startClip(buffer:AudioBuffer,when:number){if(!audio||!settings.sound)return;const source=audio.createBufferSource(),gain=audio.createGain();gain.gain.value=settings.volume;source.buffer=buffer;source.connect(gain);gain.connect(audio.destination);source.start(when);nodes.push(source);source.onended=()=>{const index=nodes.indexOf(source);if(index>=0)nodes.splice(index,1);};}
// function releaseSound(){if(!settings.sound||settings.volume<=0)return;const epoch=audioEpoch;void prepareAudio().then(clips=>{if(epoch===audioEpoch)startClip(clips.release,Math.max(audio!.currentTime,pressStarted+clips.press.duration+.06));}).catch(()=>{});} // old: 松开时独立等待音频初始化
function pressSound(){
  stopSound();
  if(!settings.sound||settings.volume<=0)return;
  const epoch=audioEpoch;
  pressAudio=prepareAudio().then(clips=>{
    if(epoch!==audioEpoch)return;
    const startedAt=audio!.currentTime;
    startClip(clips.press,startedAt);
    return {clips,endsAt:startedAt+clips.press.duration};
  }).catch(()=>undefined);
}
function releaseSound(){
  const first=pressAudio,epoch=audioEpoch;
  pressAudio=undefined;
  void first?.then(result=>{
    if(result&&epoch===audioEpoch&&settings.sound&&settings.volume>0){
      startClip(result.clips.release,Math.max(audio!.currentTime,result.endsAt+.06));
    }
  });
}
// function positionMenu(){ // old: 缩放时反复跟随按钮，导致设置面板跳动
function oldPositionMenu(){const r=$('menu-button').getBoundingClientRect(),menu=$('menu');menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,r.right-menu.offsetWidth))+'px';menu.style.top=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,r.top))+'px';}
// [FIX 2026.11.29] 设置使用非模态面板；缩放期间保持屏幕锚点，不随鼠标离开或焦点变化收起。
// let menuAnchor:{x:number;y:number}|undefined,settingsGesture=false; // old: 离开后一直保持打开
let menuAnchor:{x:number;y:number}|undefined,settingsGesture=false,menuDismiss:number|undefined,keyboardMenu=false; // [FIX 2026.11.29] 鼠标离开后延迟关闭，拖动与键盘操作除外。
function positionMenu(){
  const menu=$('menu'),r=$('menu-button').getBoundingClientRect();
  const left=menuAnchor?menuAnchor.x-window.screenX:r.right-menu.offsetWidth;
  const top=menuAnchor?menuAnchor.y-window.screenY:r.top;
  menu.style.left=Math.max(8,Math.min(innerWidth-menu.offsetWidth-8,left))+'px';
  menu.style.top=Math.max(8,Math.min(innerHeight-menu.offsetHeight-8,top))+'px';
  if(!menuAnchor){const box=menu.getBoundingClientRect();menuAnchor={x:window.screenX+box.left,y:window.screenY+box.top};}
}
function toggleMenu(open:boolean){
  if(menuOpen===open)return;clearTimeout(menuDismiss);menuDismiss=undefined;
  const menu=$('menu') as HTMLDialogElement;menuOpen=open;
  if(open){keyboardMenu=lastInput==='keyboard';lastMenuPointer=undefined;menu.hidden=false;menu.showPopover({source:$('menu-button')});positionMenu();renderQuota();}
  else{menu.hidePopover();menu.hidden=true;menuAnchor=undefined;expireScene();}
  $('viewport').dataset.menuOpen=String(open);$('menu-button').setAttribute('aria-expanded',String(open));
  native?.settingsOpen?.(open);native?.passthrough(false);
}
// [FIX 2026.11.29] 从滑块内部开始的手势，即使在外面松开也不能触发外部点击关闭。
// document.addEventListener('pointerdown',event=>{settingsGesture=$('menu').contains(event.target as Node);},true); // old: 只拦截外部点击
// document.addEventListener('pointerup',()=>setTimeout(()=>{settingsGesture=false;},0),true); // old: 松开不检查鼠标位置
// [FIX 2026.11.29] 离开面板与按钮 450ms 后收起；回到面板取消，拖动松开后才重新判断。
let lastInput:'pointer'|'keyboard'='pointer',lastMenuPointer:{x:number;y:number}|undefined;
function menuPointer(point:{x:number;y:number}){
  // [FIX 2026.11.29] 键盘操作后鼠标不动保持打开，真正移动鼠标才恢复离开检测。
  if(keyboardMenu){const moved=lastMenuPointer&&Math.hypot(point.x-lastMenuPointer.x,point.y-lastMenuPointer.y)>2;lastMenuPointer=point;if(!moved)return;keyboardMenu=false;}
  lastMenuPointer=point;if(!menuOpen)return;
  const inside=[$('menu'),$('menu-button')].some(element=>{const r=element.getBoundingClientRect();return point.x>=r.left-6&&point.x<=r.right+6&&point.y>=r.top-6&&point.y<=r.bottom+6;});
  if(inside||settingsGesture){clearTimeout(menuDismiss);menuDismiss=undefined;return;}
  if(menuDismiss===undefined)menuDismiss=window.setTimeout(()=>{menuDismiss=undefined;if(!settingsGesture)toggleMenu(false);},450);
}
document.addEventListener('pointerdown',event=>{lastInput='pointer';keyboardMenu=false;settingsGesture=$('menu').contains(event.target as Node);if(settingsGesture){clearTimeout(menuDismiss);menuDismiss=undefined;}},true);
document.addEventListener('pointerup',()=>setTimeout(()=>{settingsGesture=false;if(lastMenuPointer)menuPointer(lastMenuPointer);},0),true);
document.addEventListener('pointercancel',()=>{settingsGesture=false;if(lastMenuPointer)menuPointer(lastMenuPointer);},true);
document.addEventListener('pointermove',event=>{lastInput='pointer';keyboardMenu=false;menuPointer({x:event.clientX,y:event.clientY});},true);
document.documentElement.addEventListener('pointerleave',()=>menuPointer({x:-100,y:-100}));
document.addEventListener('keydown',()=>{lastInput='keyboard';keyboardMenu=true;clearTimeout(menuDismiss);menuDismiss=undefined;},true);

// [FIX 2026.11.29] 更新区提供真实检查、安装和可选自动更新；不接受页面提供的下载地址。
let updateBusy=false,updateInfo:UpdateInfo|undefined;
function renderUpdate(){
  $('update-version').textContent='当前版本：'+VERSION;
  $('auto-update').textContent='自动更新：'+(settings.autoUpdate?'开':'关');
  ($('check-update') as HTMLButtonElement).disabled=updateBusy;
  $('check-update').textContent=updateBusy?'正在检查 / 更新…':updateInfo?.available&&updateInfo.canInstall?'更新到 '+updateInfo.latestVersion:'检查更新';
  $('update-status').textContent=updateInfo?.message||'从公开 GitHub 仓库检查版本';
  $('restart-widget').hidden=!native||!updateInfo?.installed;
}
async function updateCall(install=false):Promise<UpdateInfo>{
  if(native){const call=install?native.installUpdate:native.checkUpdate;if(call)return call();}
  else if(connected){const result=await app.callServerTool({name:install?'install_widget_update':'check_widget_update',arguments:{}},{timeout:120000});return result.structuredContent as UpdateInfo;}
  return {ok:false,message:'网页预览不安装更新，请在 Antigravity 挂件中使用'};
}
async function runUpdate(automatic=false){
  if(updateBusy)return;updateBusy=true;renderUpdate();
  try{
    const install=!!updateInfo?.available&&!!updateInfo.canInstall;
    updateInfo=await updateCall(install);
    if(automatic&&settings.autoUpdate&&updateInfo.available&&updateInfo.canInstall)updateInfo=await updateCall(true);
  }catch{updateInfo={ok:false,message:'更新服务暂时不可用，请稍后重试'};}
  finally{updateBusy=false;renderUpdate();}
}
$('check-update').addEventListener('click',()=>void runUpdate());
$('auto-update').addEventListener('click',()=>{settings.autoUpdate=!settings.autoUpdate;save();renderUpdate();if(settings.autoUpdate)void runUpdate(true);});
$('restart-widget').addEventListener('click',()=>native?.restart?.());
window.setInterval(()=>{if(settings.autoUpdate)void runUpdate(true);},6*60*60*1000);
function applySettings(){applyLayout();renderQuota();save();}
for(const [id,name] of [['scale','scale'],['bubble-scale','bubbleScale'],['volume','volume']] as const){$(id).addEventListener('input',()=>{const value=Number(($(id) as HTMLInputElement).value)/100;settings[name]=value;if(name!=='volume'&&mode==='hidden')openScene('quota');applySettings();});}
for(const button of document.querySelectorAll<HTMLButtonElement>('[data-preset]'))button.addEventListener('click',()=>{settings.scale=Number(button.dataset.preset);if(mode==='hidden')openScene('quota');applySettings();});
$('reset-size').addEventListener('click',()=>{settings.scale=settings.bubbleScale=1;applySettings();});
for(const [id,name] of [['mode','all'],['auto','auto'],['credits','credits'],['motion','motion'],['sound','sound']] as const)$(id).addEventListener('click',()=>{settings[name]=!settings[name];pageIndex=0;if(name==='auto')schedule();if(name==='sound'&&!settings.sound)stopSound();applySettings();});
$('show-quota').addEventListener('click',()=>{toggleMenu(false);mode==='quota'?hideScene():openScene('quota');});$('show-quote').addEventListener('click',()=>{toggleMenu(false);openScene('quote');});
for(const id of ['refresh','refresh-menu'])$(id).addEventListener('click',event=>{event.stopPropagation();void refresh();if(mode!=='hidden')renewTtl();});
for(const [id,delta] of [['previous',-1],['next',1]] as const)$(id).addEventListener('click',event=>{event.stopPropagation();const pages=quotaPages(rows()).length;pageIndex=(pageIndex+delta+pages)%pages;renewTtl();});
for(const id of ['bubble','tail','tail-near'])$(id).addEventListener('click',event=>{if((event.target as Element).closest('button,input')&&event.currentTarget!==event.target)return;nextScene();});
$('menu-button').addEventListener('click',event=>{event.stopPropagation();toggleMenu(!menuOpen);});$('close-menu').addEventListener('click',()=>toggleMenu(false));
for(const side of ['left','right'])$('dock-'+side).addEventListener('click',()=>{native?.dock(side);$('facing').style.setProperty('--facing',side==='left'?'-1':'1');toggleMenu(false);});
document.addEventListener('click',event=>{if(menuOpen&&!settingsGesture&&!$('menu').contains(event.target as Node)&&!$('menu-button').contains(event.target as Node))toggleMenu(false);});
document.addEventListener('keydown',event=>{if(event.key==='Escape')toggleMenu(false);});
$('character').addEventListener('contextmenu',event=>{event.preventDefault();toggleMenu(true);});
let pointer:number|undefined,x=0,y=0,lastX=0,lastY=0,moved=false;
const pressedTransform=`scale(${SOURCE.pressX},${SOURCE.pressY})`;
const reboundEase='cubic-bezier(.34,1.56,.64,1)';
let pressAnimation:Animation|undefined;
// [FIX 2026.12.02] 同源动画从当前画面接续；按住期间保留目标比例，越过拖动阈值不切换形变。
function animatePress(down:boolean){
  const pose=$('pose');
  const from=getComputedStyle(pose).transform;
  pressAnimation?.cancel();
  const to=down&&motion()?pressedTransform:'none';
  pose.style.transform=to;
  if(!motion()||from===to)return;
  pressAnimation=pose.animate([{transform:from},{transform:to}],{
    duration:SOURCE.pressMs,
    // 按下走单调曲线，回弹用龙娘曲线，拖动时不会出现按住状态的二次反弹。
    easing:down?'cubic-bezier(.22,.61,.36,1)':reboundEase,
  });
}
// [FIX 2026.12.02] 仅辅助点击使用完整动画，实体指针的两段动画由按下和松开分别驱动。
function playKeyboardTap(){
  const pose=$('pose');
  const from=getComputedStyle(pose).transform;
  pressAnimation?.cancel();
  pose.style.transform='none';
  if(!motion())return;
  pressAnimation=pose.animate([
    {transform:from,offset:0,easing:'ease-out'},
    {transform:pressedTransform,offset:.3,easing:reboundEase},
    {transform:'none',offset:1},
  ],{duration:SOURCE.pressMs});
}
// $('character').addEventListener('pointerdown',event=>{if(event.button!==0)return;pointer=event.pointerId;held=true;moved=false;suppressClick=false;x=lastX=event.screenX;y=lastY=event.screenY;native?.hold?.(true);native?.passthrough(false);$('character').setPointerCapture(pointer);$('pose').classList.add('pressed');pressSound();}); // old: 慢拖在阈值两侧切换尺寸
// [FIX 2026.12.02] 与龙娘一样，按下即反馈，拖动只移动窗口，松开才恢复。
$('character').addEventListener('pointerdown',event=>{
  if(event.button!==0||pointer!==undefined)return;
  pointer=event.pointerId;held=true;moved=false;suppressClick=false;
  x=lastX=event.screenX;y=lastY=event.screenY;
  $('character').setPointerCapture(pointer);
  native?.hold?.(true);native?.passthrough(false);
  animatePress(true);
  pressSound();
});
// $('character').addEventListener('pointermove',event=>{if(pointer!==event.pointerId)return;const dx=event.screenX-x,dy=event.screenY-y;if(!moved&&dx*dx+dy*dy<SOURCE.dragThreshold**2)return;moved=true;$('character').classList.add('dragging');native?.moveBy(event.screenX-lastX,event.screenY-lastY);lastX=event.screenX;lastY=event.screenY;}); // old: 拖动期间仍保持按压形变
// [FIX 2026.12.02] 原生窗口移动或镜像后，指针可能落到画布其他元素，仍由同一手势接收。
document.addEventListener('pointermove',event=>{
  if(pointer!==event.pointerId)return;
  const dx=event.screenX-x,dy=event.screenY-y;
  if(!moved&&dx*dx+dy*dy<SOURCE.dragThreshold**2)return;
  if(!moved){moved=true;$('character').classList.add('dragging');}
  native?.moveBy(event.screenX-lastX,event.screenY-lastY);lastX=event.screenX;lastY=event.screenY;
},true);
function release(cancelled=false){
  // if(pointer===undefined)return;pointer=undefined;held=false;$('pose').classList.remove('pressed');$('character').classList.remove('dragging'); // old: 仅清除角色拖动状态
  // [FIX 2026.11.29] 松开、取消及丢失指针捕获共用清理路径，避免下一次点击残留拖动样式。
  if(pointer===undefined)return;pointer=undefined;held=false;$('character').classList.remove('dragging');
  animatePress(false);
  if(cancelled)stopSound();else releaseSound();
  if(moved){native?.finishMove();$('move-status').textContent='位置已记住';}
  else if(!cancelled)clickCharacter();
  native?.hold?.(false);suppressClick=true;setTimeout(()=>{suppressClick=false;},0);
}
// old: 只监听角色自身，原生移动后松手落到画布上会卡在压扁状态。
for(const type of ['pointerup','pointercancel','lostpointercapture'] as const){
  document.addEventListener(type,event=>{if(event.pointerId===pointer)release(type!=='pointerup');},true);
}
// $('character').addEventListener('click',()=>{if(suppressClick)return;pressSound();releaseSound();clickCharacter();}); // old: 定时清除标记可能放过延迟到达的鼠标 click
// [FIX 2026.11.29] 鼠标在 pointerup 已完成一次切换；click 仅处理键盘或辅助功能的零次点击，避免延迟事件再次打开。
$('character').addEventListener('click',event=>{if(event.detail!==0||suppressClick||held)return;pressSound();releaseSound();playKeyboardTap();clickCharacter();});
$('character').addEventListener('keydown',event=>{const moves:Record<string,[number,number]>={ArrowLeft:[-15,0],ArrowRight:[15,0],ArrowUp:[0,-15],ArrowDown:[0,15]};if(moves[event.key]){event.preventDefault();native?.moveBy(...moves[event.key]);native?.finishMove();$('move-status').textContent='已用方向键移动挂件';}});
function characterPixel(clientX:number,clientY:number){
  const image=$('character-art') as HTMLImageElement;if(!image.complete||!image.naturalWidth)return false;
  if(!alpha){alpha=document.createElement('canvas');alpha.width=image.naturalWidth;alpha.height=image.naturalHeight;alpha.getContext('2d',{willReadFrequently:true})!.drawImage(image,0,0);}
  const r=image.getBoundingClientRect(),fit=Math.min(r.width/image.naturalWidth,r.height/image.naturalHeight),width=image.naturalWidth*fit,height=image.naturalHeight*fit;
  let u=(clientX-r.left-(r.width-width)/2)/width;const v=(clientY-r.top-(r.height-height)/2)/height;
  if(u<0||u>=1||v<0||v>=1)return false;if($('facing').style.getPropertyValue('--facing')==='-1')u=1-u;
  return alpha.getContext('2d')!.getImageData(Math.min(alpha.width-1,Math.floor(u*alpha.width)),Math.floor(v*alpha.height),1,1).data[3]>12;
}
if(native){
  document.addEventListener('pointermove',event=>{if(held)return;if(menuOpen){native.passthrough(false);return;}const target=document.elementFromPoint(event.clientX,event.clientY);let hit=!!target?.closest('.scene,.quote,.bubble-path,.dot,.menu-button,.menu');if(target?.closest('.character'))hit=characterPixel(event.clientX,event.clientY);native.passthrough(!hit);});
  native.onPointer?.(menuPointer); // [FIX 2026.11.29] 原生只读鼠标位置使移到窗口外也能收起。
  native.onFacing?.(side=>$('facing').style.setProperty('--facing',side==='right'?'-1':'1'));
  native.onCanvasSide?.(side=>{
    if(Number.isFinite(side)&&side>0){
      nativeCanvasSide=side;
      applyLayout(false);
    }
  });
  native.onShown(()=>{expireScene();if(settings.auto&&Date.now()-lastAttempt>5000)void refresh();});
}
window.addEventListener('resize',()=>applyLayout(false));
document.addEventListener('visibilitychange',()=>{if(!document.hidden)expireScene();}); // [FIX 2026.11.29] 返回宿主时清理已过期的气泡。
app.ontoolresult=result=>{if(result.structuredContent&&typeof result.structuredContent.ok==='boolean')try{accept(result.structuredContent);}catch{}};
app.onhostcontextchanged=context=>{if(context.theme)applyDocumentTheme(context.theme);if(context.styles?.variables)applyHostStyleVariables(context.styles.variables);};
async function boot(){
  if(native)document.body.classList.add('desktop-mode');
  $('preview-label').hidden=!demo;applyLayout(false);renderQuota();
  if(native){try{Object.assign(settings,validSettings(await native.state()));}catch{}}
  else if(!standalone){try{await app.connect(undefined,{timeout:10000});connected=true;const saved=await app.callServerTool({name:'get_widget_settings',arguments:{}},{timeout:5000});Object.assign(settings,validSettings(saved.structuredContent));}catch{snapshot={ok:false,error:'插件宿主未连接，请重新打开挂件',fetchedAt:new Date().toISOString(),groups:[],models:[]};}}
  applyLayout();renderQuota();renderUpdate();schedule();if(settings.autoUpdate)window.setTimeout(()=>void runUpdate(true),10000);if(standalone||connected)await refresh();
}
void boot();
