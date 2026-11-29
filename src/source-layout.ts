// [FIX 2026.11.28] 从 T7moris/GPT-Niang 的 widget.xaml 与 Set-WidgetIndependentLayout 移植。
// 固定提交：6d7dd765ba4703ad5332e252f6420bdf1e88b3be；许可见插件 THIRD_PARTY_NOTICES.md。
export const SOURCE = Object.freeze({frame:378,root:350,padding:14,girl:208,bubbleWidth:350,bubbleHeight:239,
  sceneX:63,sceneY:22,sceneWidth:184,sceneHeight:115,
  bubblePath:'M 27,85 A 128,79 0 1 1 283,85 A 128,79 0 0 1 196,160 A 20,10 0 0 1 161,164 A 128,79 0 0 1 27,85 Z',
  // pressX:1.05,pressY:.88,pressMs:220,dragThreshold:3,ttl:5000,openDuration:520}); // old: 气泡停留 5 秒
  pressX:1.05,pressY:.88,pressMs:220,dragThreshold:3,ttl:3000,openDuration:520}); // [FIX 2026.11.29] 按用户要求缩短为 3 秒。
export function layout(characterScale:number,bubbleScale:number){
  const display=Math.max(characterScale,bubbleScale),character=characterScale/display,bubble=bubbleScale/display;
  const girlLeft=350-208*character,girlTop=350-208*character;
  return {display,side:378*display,character,bubble,girlLeft,girlTop,girlSize:208*character,
    bubbleLeft:Math.max(0,Math.min(350-350*bubble,girlLeft+104*character-246*bubble)),
    bubbleTop:Math.max(0,Math.min(350-239*bubble,girlTop-142*bubble)),
    tail:{x:girlLeft-34*character,y:girlTop+40*character,width:25*character,height:18*character},
    near:{x:girlLeft,y:girlTop+72*character,width:17*character,height:12*character},
    menu:{x:350-30*character,y:girlTop+20*character,size:24*character}};
}
