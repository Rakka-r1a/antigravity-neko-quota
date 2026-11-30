// [FIX 2026.11.28] 只暴露挂件所需能力，不向页面暴露 Node、文件系统或认证令牌。
const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('nekoDesktop',Object.freeze({
  // [FIX 2026.11.29] 更新与重启均限制为本挂件；只读指针用于自动收起设置。
  checkUpdate:()=>ipcRenderer.invoke('neko:update-check'),
  installUpdate:()=>ipcRenderer.invoke('neko:update-install'),
  restart:()=>ipcRenderer.send('neko:restart'),
  onPointer:callback=>{const handler=(_event,value)=>callback(value);ipcRenderer.on('neko:pointer',handler);return ()=>ipcRenderer.removeListener('neko:pointer',handler);},
  quota:()=>ipcRenderer.invoke('neko:quota'),
  state:()=>ipcRenderer.invoke('neko:state'),
  save:patch=>ipcRenderer.invoke('neko:save',patch),
  moveBy:(dx,dy)=>ipcRenderer.send('neko:move',dx,dy),
  finishMove:()=>ipcRenderer.send('neko:finish-move'),
  dock:side=>ipcRenderer.send('neko:dock',side),
  resize:height=>ipcRenderer.send('neko:resize',height),
  passthrough:ignore=>ipcRenderer.send('neko:passthrough',ignore),
  onShown:callback=>{const handler=()=>callback();ipcRenderer.on('neko:shown',handler);return ()=>ipcRenderer.removeListener('neko:shown',handler);},
  onFacing:callback=>{const handler=(_event,value)=>callback(value);ipcRenderer.on('neko:facing',handler);return ()=>ipcRenderer.removeListener('neko:facing',handler);},
  // [FIX 2026.12.01] 原生端只传布局边长，位置变化不会重算立绘比例。
  onCanvasSide:callback=>{const handler=(_event,value)=>callback(value);ipcRenderer.on('neko:canvas-side',handler);return ()=>ipcRenderer.removeListener('neko:canvas-side',handler);},
  settingsOpen:open=>ipcRenderer.send('neko:settings-open',open), // [FIX 2026.11.29] 设置操作期间保持原生窗口可交互。
  hold:held=>ipcRenderer.send('neko:hold',held), // [FIX 2026.11.28] 对齐上游按下即暂停位置跟随的行为。
}));
