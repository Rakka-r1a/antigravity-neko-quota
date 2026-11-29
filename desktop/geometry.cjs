// [FIX 2026.11.28] 与开源挂件相同，保存边缘锚点而非绝对屏幕坐标。
const clamp = (value,min,max) => Math.max(min,Math.min(value,max));
const defaultAnchor = () => ({v:2,hAnchor:'left',hDist:14,vAnchor:'bottom',vDist:16});
function validAnchor(a) { return !!a && a.v===2 && ['left','right'].includes(a.hAnchor) && ['top','bottom'].includes(a.vAnchor) && Number.isFinite(a.hDist) && Number.isFinite(a.vDist) && a.hDist>=0 && a.vDist>=0; }
function clampBounds(bounds,host) {
  const width=Math.min(bounds.width,host.width),height=Math.min(bounds.height,host.height);
  return {x:Math.round(clamp(bounds.x,host.x,host.x+host.width-width)),y:Math.round(clamp(bounds.y,host.y,host.y+host.height-height)),width:Math.round(width),height:Math.round(height)};
}
function fromAnchor(anchor,size,host) {
  const a=validAnchor(anchor)?anchor:defaultAnchor();
  return clampBounds({x:a.hAnchor==='left'?host.x+a.hDist:host.x+host.width-size.width-a.hDist,y:a.vAnchor==='top'?host.y+a.vDist:host.y+host.height-size.height-a.vDist,...size},host);
}
function toAnchor(bounds,host,snap=true) {
  const b=clampBounds(bounds,host),left=b.x-host.x,right=host.x+host.width-b.x-b.width,top=b.y-host.y,bottom=host.y+host.height-b.y-b.height;
  const a={v:2,hAnchor:left<=right?'left':'right',hDist:Math.round(Math.min(left,right)),vAnchor:top<=bottom?'top':'bottom',vDist:Math.round(Math.min(top,bottom))};
  if(snap && a.hDist<Math.max(20,host.width*.04))a.hDist=6;
  return a;
}
module.exports={clampBounds,fromAnchor,toAnchor,defaultAnchor,validAnchor};
