// [FIX 2026.11.28] 随 Antigravity 插件加载的透明挂件，不改宿主安装文件或系统启动项。
const {spawn}=require('node:child_process');
const path=require('node:path');
const fs=require('node:fs');
const root=path.resolve(__dirname,'..');
const mac=process.platform==='darwin';

// [FIX 2026.12.04] 同一 MCP 配置在两平台选择正确的解释器，保留 stdio 协议。
function pythonExecutable(){
  if(process.env.NEKO_PYTHON)return process.env.NEKO_PYTHON;
  if(!mac)return 'python';
  const venv=path.join(root,'.venv','bin','python3');
  return fs.existsSync(venv)?venv:'python3';
}

if(!process.versions.electron&&process.argv[2]==='--mcp'){
  const child=spawn(pythonExecutable(),[path.join(root,'server.py')],{stdio:'inherit',windowsHide:true});
  child.on('error',error=>{console.error('猫娘额度：Python 启动失败，安装方式见 README。',error.code);process.exitCode=1;});
  child.on('exit',(code,signal)=>{process.exitCode=code??(signal?1:0);});
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>child.kill(signal));
  return;
}

const {app,BrowserWindow,ipcMain,screen}=require('electron');
const readline=require('node:readline');
const geometry=require('./geometry.cjs');
const dataRoot=process.env.PLUGIN_DATA||path.join(app.getPath('home'),'.gemini/antigravity/plugin_data/neko-quota');
app.setName('Antigravity Neko Quota');
app.setPath('userData',path.join(dataRoot,'desktop-profile'));
app.disableHardwareAcceleration();
if(!app.requestSingleInstanceLock()){app.quit();}else{
  // let win,worker,hostRect,lastTarget,anchor=geometry.defaultAnchor(),size={width:300,height:440},sequence=0,seen=false,absentSince=Date.now(),dragging=false,polling=false; // old: V1.2 内容撑高布局
  let win,worker,hostRect,lastTarget,anchor=geometry.defaultAnchor(),size={width:378,height:378},requestedSide=378,sequence=0,seen=false,absentSince=Date.now(),dragging=false,polling=false; // [FIX 2026.11.28] 与源项目固定方形画布一致。
  let ownerAttachedFor='',settingsOpen=false; // [FIX 2026.11.29] 设置期间维持挂件交互。
  let facingSide='left',girlLeft=142; // [FIX 2026.11.28] 朝向独立于窗口边缘，镜像时补偿角色屏幕位置。
  const pending=new Map();
  const request=(method,params)=>new Promise((resolve,reject)=>{
    const id=++sequence,timer=setTimeout(()=>{pending.delete(id);reject(Error('本机桥超时'));},method.startsWith('update-')?180000:22000);
    pending.set(id,{resolve,reject,timer});worker.stdin.write(JSON.stringify({id,method,params})+'\n');
  });
  // const updatePosition=()=>{if(hostRect&&win&&!win.isDestroyed()){const b=geometry.fromAnchor(anchor,size,hostRect);if(JSON.stringify(win.getBounds())!==JSON.stringify(b))win.setBounds(b,false);}}; // old: 首次跟随
  // const updatePosition=()=>{if(hostRect&&win&&!win.isDestroyed()){const b=geometry.fromAnchor(anchor,size,hostRect),current=win.getBounds();if(Object.keys(b).some(k=>Math.abs(current[k]-b[k])>1))win.setBounds(b,false);win.webContents.send('neko:facing',anchor.hAnchor==='left'?'right':'left');}}; // old: V1.2
  // const updatePosition=()=>{if(win&&!win.isDestroyed()){const side=Math.min(requestedSide,hostRect?.width||requestedSide,hostRect?.height||requestedSide);size={width:Math.round(side),height:Math.round(side)};const current=win.getBounds(),b=hostRect?(settingsOpen?geometry.clampBounds({...current,...size},hostRect):geometry.fromAnchor(anchor,size,hostRect)):{...current,...size};if(Object.keys(b).some(k=>Math.abs(current[k]-b[k])>1))win.setBounds(b,false);win.webContents.send('neko:facing',anchor.hAnchor==='left'?'right':'left');}}; // old: 初版固定画布
  // const updatePosition=()=>{if(win&&!win.isDestroyed()){const side=Math.min(requestedSide,hostRect?.width||requestedSide,hostRect?.height||requestedSide);size={width:Math.round(side),height:Math.round(side)};const current=win.getBounds(),b=hostRect?geometry.fromAnchor(anchor,size,hostRect):{...current,...size};if(Object.keys(b).some(k=>Math.abs(current[k]-b[k])>1))win.setBounds(b,false);win.webContents.send('neko:facing',facingSide==='left'?'right':'left');}}; // [FIX 2026.11.28] 保持与源项目一致的独立朝向。 // old: 设置期间也按人物锚点重定位
  // const updatePosition=()=>{if(win&&!win.isDestroyed()){const side=Math.min(requestedSide,hostRect?.width||requestedSide,hostRect?.height||requestedSide);size={width:Math.round(side),height:Math.round(side)};const current=win.getBounds(),b=hostRect?(settingsOpen?geometry.clampBounds({...current,...size},hostRect):geometry.fromAnchor(anchor,size,hostRect)):{...current,...size};if(Object.keys(b).some(k=>Math.abs(current[k]-b[k])>1))win.setBounds(b,false);win.webContents.send('neko:facing',facingSide==='left'?'right':'left');}}; // old: 页面按原生窗口舍入后的尺寸推导画布缩放
  let lastCanvasSide;
  // [FIX 2026.12.01] 明确传递布局边长，消除高 DPI 下窗口移动造成的逻辑像素舍入变化。
  function updatePosition(){
    if(!win||win.isDestroyed())return;
    const side=Math.round(Math.min(requestedSide,hostRect?.width||requestedSide,hostRect?.height||requestedSide));
    size={width:side,height:side};
    const current=win.getBounds();
    const bounds=hostRect
      ? (settingsOpen?geometry.clampBounds({...current,...size},hostRect):geometry.fromAnchor(anchor,size,hostRect))
      : {...current,...size};
    if(Object.keys(bounds).some(key=>Math.abs(current[key]-bounds[key])>1))win.setBounds(bounds,false);
    if(lastCanvasSide!==side){
      lastCanvasSide=side;
      win.webContents.send('neko:canvas-side',side);
    }
    win.webContents.send('neko:facing',facingSide==='left'?'right':'left');
  }
  // const persist=()=>request('save',{anchor}).catch(()=>{}); // old: V1.2
  const persist=()=>request('save',{anchor,side:facingSide}).catch(()=>{}); // [FIX 2026.11.28] 位置和朝向共同恢复。
  function finishMove(){if(!win||!hostRect)return;anchor=geometry.toAnchor(win.getBounds(),hostRect);dragging=false;updatePosition();void persist();}
  async function track(){
    if(polling||!win||win.isDestroyed())return;polling=true;
    try{
      if(process.env.NEKO_MCP_PID){try{process.kill(Number(process.env.NEKO_MCP_PID),0);}catch{app.quit();return;}}
      const target=await request('window');
      if(!target.running){if(win.isVisible())win.hide();if(seen?Date.now()-absentSince>8000:Date.now()-absentSince>30000)app.quit();return;}
      seen=true;absentSince=Date.now();lastTarget=target;
      // hostRect=screen.screenToDipRect(null,target.rect); // old: 此转换接口仅 Windows 提供
      hostRect=target.rect?(mac?target.rect:screen.screenToDipRect(null,target.rect)):undefined;
      if(!target.visible||!hostRect){if(win.isVisible())win.hide();return;}
      if(!dragging)updatePosition();
      let show;
      if(mac){
        // [FIX 2026.12.04] macOS 没有 HWND 所有者。在宿主或挂件失去前台时隐藏浮窗。
        show=target.active||target.foregroundPid===process.pid;
      }else{
        const handle=win.getNativeWindowHandle();
        const ownHwnd=(handle.length===8?handle.readBigUInt64LE():BigInt(handle.readUInt32LE())).toString();
        if(ownerAttachedFor!==target.hwnd){
          const attached=await request('attach',{own:ownHwnd,target:target.hwnd});
          if(attached)ownerAttachedFor=target.hwnd;
        }
        show=target.active||target.foregroundHwnd===ownHwnd||settingsOpen||(ownerAttachedFor===target.hwnd&&win.isVisible());
      }
      if(process.env.NEKO_DESKTOP_SMOKE!=='1'&&show){
        if(!win.isVisible()){win.showInactive();win.webContents.send('neko:shown');}
      }else if(win.isVisible())win.hide();
    }catch{if(win.isVisible())win.hide();}finally{polling=false;}
  }
  app.whenReady().then(async()=>{
    // const python=process.env.NEKO_PYTHON||'python'; // old: 本机固定解释器路径
    const python=pythonExecutable();
    if(mac)app.setActivationPolicy('accessory');
    worker=spawn(python,[path.join(__dirname,'worker.py')],{windowsHide:true,stdio:['pipe','pipe','pipe'],env:process.env});
    readline.createInterface({input:worker.stdout}).on('line',line=>{
      let message;try{message=JSON.parse(line);}catch{return;}
      const entry=pending.get(message.id);if(!entry)return;clearTimeout(entry.timer);pending.delete(message.id);
      message.error?entry.reject(Error(message.error)):entry.resolve(message.result);
    });
    worker.on('error',()=>app.quit());worker.on('exit',()=>app.quit());
    worker.stderr.on('data',()=>{});
    const stored=await request('state');if(geometry.validAnchor(stored.anchor))anchor=stored.anchor;
    facingSide=['left','right'].includes(stored.side)?stored.side:anchor.hAnchor;
    win=new BrowserWindow({width:size.width,height:size.height,transparent:true,backgroundColor:'#00000000',frame:false,show:false,hasShadow:false,resizable:false,minimizable:false,maximizable:false,skipTaskbar:true,autoHideMenuBar:true,...(mac?{type:'panel',alwaysOnTop:true,hiddenInMissionControl:true}:{}),webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:process.env.NEKO_DESKTOP_SMOKE!=='1'}});
    const trusted=event=>event.sender===win.webContents;
    for(const [channel,method] of [['neko:quota','quota'],['neko:state','state'],['neko:save','save'],['neko:update-check','update-check'],['neko:update-install','update-install']])ipcMain.handle(channel,(event,params)=>{if(!trusted(event))throw Error('无效挂件来源');return request(method,params);});
    // ipcMain.on('neko:move',(event,dx,dy)=>{if(!trusted(event)||!hostRect||!Number.isFinite(dx)||!Number.isFinite(dy)||Math.abs(dx)>3000||Math.abs(dy)>3000)return;dragging=true;const b=win.getBounds();win.setBounds(geometry.clampBounds({...b,x:b.x+dx,y:b.y+dy},hostRect),false);}); // old: V1.2
    // ipcMain.on('neko:move',(event,dx,dy)=>{if(!trusted(event)||!hostRect||!Number.isFinite(dx)||!Number.isFinite(dy)||Math.abs(dx)>3000||Math.abs(dy)>3000)return;dragging=true;const b=win.getBounds(),cursor=screen.getCursorScreenPoint(),nextSide=cursor.x<hostRect.x+hostRect.width/2?'left':'right';let shift=0;if(nextSide!==facingSide){shift=(facingSide==='right'?1:-1)*girlLeft*(b.width/378);facingSide=nextSide;win.webContents.send('neko:facing',nextSide==='left'?'right':'left');}win.setBounds(geometry.clampBounds({...b,x:b.x+dx+shift,y:b.y+dy},hostRect),false);}); // old: 移动时反复写入窗口尺寸
    // [FIX 2026.12.01] 每次移动都沿用计算好的画布尺寸，避免高 DPI 下重复使用舍入结果而逐步变大。
    ipcMain.on('neko:move',(event,dx,dy)=>{
      if(!trusted(event)||!hostRect||!Number.isFinite(dx)||!Number.isFinite(dy)||Math.abs(dx)>3000||Math.abs(dy)>3000)return;
      dragging=true;
      const bounds=win.getBounds();
      const cursor=screen.getCursorScreenPoint();
      const nextSide=cursor.x<hostRect.x+hostRect.width/2?'left':'right';
      let shift=0;
      if(nextSide!==facingSide){
        shift=(facingSide==='right'?1:-1)*girlLeft*(size.width/378);
        facingSide=nextSide;
        win.webContents.send('neko:facing',nextSide==='left'?'right':'left');
      }
      // win.setPosition(x,y,false); // old: 平台内部重新读取并舍入当前宽高
      const position=geometry.clampBounds({...size,x:bounds.x+dx+shift,y:bounds.y+dy},hostRect);
      if(position.x!==bounds.x||position.y!==bounds.y)win.setBounds(position,false);
    });
    ipcMain.on('neko:finish-move',event=>{if(trusted(event))finishMove();});
    ipcMain.on('neko:hold',(event,held)=>{if(!trusted(event)||typeof held!=='boolean')return;dragging=held;if(!held)updatePosition();}); // [FIX 2026.11.28] 按下至松开期间不由跟随计时器覆盖拖动。
    // ipcMain.on('neko:dock',(event,side)=>{if(!trusted(event)||!['left','right'].includes(side))return;anchor={...geometry.defaultAnchor(),hAnchor:side};updatePosition();void persist();}); // old: V1.2
    ipcMain.on('neko:dock',(event,side)=>{if(!trusted(event)||!['left','right'].includes(side))return;anchor={...geometry.defaultAnchor(),hAnchor:side};facingSide=side;updatePosition();void persist();}); // [FIX 2026.11.28] 显式贴边时同步人物朝向。
    // ipcMain.on('neko:resize',(event,height)=>{if(!trusted(event)||!Number.isFinite(height))return;size.height=Math.max(140,Math.min(700,Math.ceil(height)));updatePosition();}); // old: V1.2 内容撑高
    // ipcMain.on('neko:resize',(event,value)=>{if(!trusted(event)||!value||typeof value!=='object'||!Number.isFinite(value.width)||!Number.isFinite(value.height)||Math.abs(value.width-value.height)>1)return;requestedSide=Math.max(378*.6,Math.min(378*2.5,value.width));updatePosition();}); // old: 初版固定画布
    ipcMain.on('neko:resize',(event,value)=>{if(!trusted(event)||!value||typeof value!=='object'||!Number.isFinite(value.width)||!Number.isFinite(value.height)||Math.abs(value.width-value.height)>1)return;requestedSide=Math.max(378*.6,Math.min(378*2.5,value.width));if(Number.isFinite(value.girlLeft)&&value.girlLeft>=0&&value.girlLeft<=350)girlLeft=value.girlLeft;updatePosition();}); // [FIX 2026.11.28] 同步独立缩放后的抓取补偿距离。
    // [FIX 2026.11.29] 设置面板打开时不因移出透明区域而失去交互；关闭后恢复跟随位置。
    ipcMain.on('neko:settings-open',(event,open)=>{if(!trusted(event)||typeof open!=='boolean')return;settingsOpen=open;win.setIgnoreMouseEvents(false);if(!open)updatePosition();});
    ipcMain.on('neko:passthrough',(event,ignore)=>{if(trusted(event)&&typeof ignore==='boolean')win.setIgnoreMouseEvents(settingsOpen?false:ignore,{forward:true});});
    // [FIX 2026.11.29] 仅在设置打开时读取系统鼠标位置，移出原生窗口仍能关闭；不注入输入。
    setInterval(()=>{if(settingsOpen&&!win.isDestroyed()){const cursor=screen.getCursorScreenPoint(),bounds=win.getBounds();win.webContents.send('neko:pointer',{x:cursor.x-bounds.x,y:cursor.y-bounds.y});}},100);
    ipcMain.on('neko:restart',event=>{if(trusted(event)){app.relaunch();app.quit();}});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    // await win.loadFile(path.join(root,'ui/app-v2.html')); // old: V1.2
    await win.loadFile(path.join(root,'ui/app-v3.html')); // [FIX 2026.11.28] 启用源代码对应的固定画布与松开显示状态机。
    await track();setInterval(()=>void track(),300);
    // 验收模式只创建不可见窗口，记录加载状态后退出，不接管用户桌面。
    if(process.env.NEKO_DESKTOP_SMOKE==='1'){
      // const state=await win.webContents.executeJavaScript(`({bridge:!!window.nekoDesktop,loaded:document.querySelector('#character-art').complete,noMouthArt:document.querySelector('#character-art').naturalWidth>0,desktop:document.body.classList.contains('desktop-mode')})`); // old: V1.2 仅验证加载
      // fs.writeFileSync(path.join(dataRoot,'desktop-smoke.json'),JSON.stringify({...state,visible:win.isVisible(),bounds:win.getBounds()}));app.quit(); // old: V1.2
      await new Promise(resolve=>setTimeout(resolve,200));
      const state=await win.webContents.executeJavaScript(`({bridge:!!window.nekoDesktop,loaded:document.querySelector('#character-art').complete,noMouthArt:document.querySelector('#character-art').naturalWidth>0,desktop:document.body.classList.contains('desktop-mode'),scene:document.querySelector('#viewport').dataset.scene,characterWidth:document.querySelector('#character').getBoundingClientRect().width})`);
      const before=win.getBounds();
      await win.webContents.executeJavaScript(`document.querySelector('#scale').value='140';document.querySelector('#scale').dispatchEvent(new Event('input',{bubbles:true}));`);
      await new Promise(resolve=>setTimeout(resolve,200));
      // [FIX 2026.11.29] 隐藏验收窗口不节流；等待真实 resize 完成，不以固定延迟冒充布局完成。
      for(let attempt=0;attempt<30;attempt++){
        const ready=await win.webContents.executeJavaScript(`Math.abs(document.querySelector('#character').getBoundingClientRect().width-208*1.4)<2`);
        if(ready)break;await new Promise(resolve=>setTimeout(resolve,100));
      }
      const resized=win.getBounds();
      const characterWidth=await win.webContents.executeJavaScript(`document.querySelector('#character').getBoundingClientRect().width`);
      await win.webContents.executeJavaScript(`document.querySelector('#reset-size').click()`);
      fs.writeFileSync(path.join(dataRoot,'desktop-smoke.json'),JSON.stringify({...state,visible:win.isVisible(),bounds:before,resized,characterWidthAfter:characterWidth}));app.quit(); // [FIX 2026.11.28] 验收真实原生窗口和人物确实随滑块改变。
    }
  }).catch(error=>{console.error('猫娘挂件启动失败：'+error.message);app.quit();});
  app.on('before-quit',()=>{if(worker){worker.stdin.end();setTimeout(()=>worker.kill(),1000).unref();}});
  app.on('window-all-closed',()=>app.quit());
}
