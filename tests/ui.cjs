// [FIX 2026.11.28] 以真实上游 XAML/PowerShell 为基准，验收最终页面比例与状态机。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const puppeteer=require('puppeteer-core');
const plugin=path.resolve(__dirname,'..');
const bubblePath='M 27,85 A 128,79 0 1 1 283,85 A 128,79 0 0 1 196,160 A 20,10 0 0 1 161,164 A 128,79 0 0 1 27,85 Z',frame=378,girl=208;
const executable=process.env.CHROME_PATH||[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(base=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(p=>path.join(base,p))).find(p=>fs.existsSync(p));
if(!executable)throw Error('请用 CHROME_PATH 指定 Chrome 或 Chromium 可执行文件');
const html=fs.readFileSync(path.join(plugin,'ui/app-v3.html'),'utf8');
const reset=new Date(Date.now()+6*86400000).toISOString();
const fixture={ok:true,quotaSource:'summary',fetchedAt:new Date().toISOString(),
 groups:[
  {title:'Gemini',window:'5h',remainingPercent:42,resetTime:new Date(Date.now()+3600000).toISOString()},
  {title:'Gemini',window:'weekly',remainingPercent:64,resetTime:reset},
  {title:'Claude / GPT',window:'5h',remainingPercent:81,resetTime:new Date(Date.now()+7200000).toISOString()},
  {title:'Claude / GPT',window:'weekly',remainingPercent:92,resetTime:reset},
 ],
 models:[{label:'Gemini Pro',remainingPercent:1,resetTime:reset},{label:'Gemini Flash',remainingPercent:1,resetTime:reset},{label:'Claude',remainingPercent:100,resetTime:reset},{label:'GPT',remainingPercent:100,resetTime:reset}],
 account:{promptCredits:500,flowCredits:100}};
const server=http.createServer((_req,res)=>{res.setHeader('Content-Type','text/html');res.end(html);});
(async()=>{
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const browser=await puppeteer.launch({headless:true,executablePath:executable,args:['--mute-audio','--disable-gpu']});
 const page=await browser.newPage(),errors=[],checks=[];page.on('pageerror',e=>errors.push(e.message));
 const ok=name=>{checks.push(name);console.log('PASS',name);};
 const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
 let requested;
 await page.exposeFunction('nativeResize',async size=>{requested=size;await page.setViewport({width:Math.round(size.width),height:Math.round(size.height),deviceScaleFactor:1.6});});
 await page.setViewport({width:378,height:378,deviceScaleFactor:1.6});
 await page.evaluateOnNewDocument(fixture=>{
  window.__fixture=fixture;window.__moves=[];window.__finished=0;window.__played=[];window.__saved=[];window.__held=[];window.__settings=[];window.__updateCalls=0;window.__quotaCalls=0;
  const Original=window.AudioContext;window.AudioContext=class extends Original{createBufferSource(){const node=super.createBufferSource(),start=node.start.bind(node);node.start=(when=0)=>{window.__played.push({duration:node.buffer.duration,when,clock:this.currentTime});return start(when);};return node;}};
  window.nekoDesktop={checkUpdate:async()=>{window.__updateCalls++;return {ok:true,currentVersion:'1.4.3',latestVersion:'1.4.3',available:false,canInstall:false,message:'已是最新版本；源码目录请使用 Git 更新'};},installUpdate:async()=>{throw Error('不应安装不存在的更新');},restart:()=>{window.__restarted=true;},onPointer:fn=>window.__menuPointer=fn,quota:async()=>{window.__quotaCalls++;return window.__fixture;},state:async()=>{try{return JSON.parse(localStorage.getItem('verified-native-state')||'{}');}catch{return {};}},save:async settings=>{window.__saved.push(JSON.parse(JSON.stringify(settings)));localStorage.setItem('verified-native-state',JSON.stringify(settings));},moveBy:(x,y)=>window.__moves.push([x,y]),finishMove:()=>window.__finished++,dock:side=>window.__dock=side,resize:size=>{window.nativeResize(size).catch(()=>{});},settingsOpen:value=>window.__settings.push(value),hold:value=>window.__held.push(value),passthrough:value=>window.__pass=value,onShown:fn=>window.__shown=fn,onFacing:fn=>window.__face=fn};
 },fixture);
 try{
  await page.goto(`http://127.0.0.1:${server.address().port}/?demo=1`);await page.waitForSelector('.quota-percent');
  await page.evaluate(()=>document.body.style.background='#191919'); // [FIX 2026.11.28] 演示截图使用与用户参考图一致的底色。
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');assert.equal(await page.$eval('#bubble-mount',e=>getComputedStyle(e).visibility),'hidden');ok('source default: startup is character only');
  assert.equal(await page.$eval('#bubble-path',e=>e.getAttribute('d')),bubblePath);ok('bubble is exact upstream fixed path');
  assert.ok(Math.abs((await page.$eval('#character',e=>e.getBoundingClientRect().width))-girl)<.1);ok('208 by 208 character frame matches upstream');
  assert.deepEqual([requested.width,requested.height],[frame,frame]);ok('378 square source canvas requested');
  const rect=await (await page.$('#character')).boundingBox();const cx=rect.x+rect.width*.52,cy=rect.y+rect.height*.55;
  const artSize=()=>page.$eval('#character-art',e=>{const {width,height}=e.getBoundingClientRect();return [width,height];});
  const idleSize=await artSize();
  await page.mouse.move(cx,cy);await page.mouse.down();await wait(270);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');
  const heldSize=await artSize();
  assert.ok(Math.abs(heldSize[0]/idleSize[0]-1.05)<.001&&Math.abs(heldSize[1]/idleSize[1]-.88)<.001);
  ok('press reaches the upstream squash while still held');
  await page.waitForFunction(()=>window.__played.length===1);assert.ok(Math.abs((await page.evaluate(()=>window.__played[0].duration))-.095)<.001);ok('original soft press WAV plays on pointerdown');
  if(process.env.TEST_ARTIFACTS){fs.mkdirSync(process.env.TEST_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.TEST_ARTIFACTS,'pressed-demo.png'),fullPage:true});}
  await page.mouse.up();
  await page.waitForFunction(()=>document.querySelector('#pose').getAnimations().length===1);
  const rebound=await page.$eval('#pose',e=>e.getAnimations()[0].effect.getKeyframes());
  assert.match(rebound[0].transform,/1\.05.*0\.88/);
  assert.equal(rebound.at(-1).transform,'none');
  await wait(570);
  assert.deepEqual(await artSize(),idleSize);ok('confirmed click plays the bounce and returns to normal size');
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'quota');assert.equal(await page.$$eval('.quota-item',e=>e.length),2);ok('quota appears after release with two source-sized rows');
  await page.waitForFunction(()=>window.__played.length===2);
  const releaseClip=await page.evaluate(()=>window.__played[1]);
  assert.ok(Math.abs(releaseClip.duration-.145)<.001&&Math.abs(releaseClip.when-releaseClip.clock)<.01);
  ok('release sound is scheduled immediately after a long hold');
  assert.equal(await page.$eval('#quote',e=>e.hidden),true);ok('background low quota does not create face-covering speech');
  const labels=()=>page.$$eval('.quota-label',e=>e.map(x=>x.textContent));
  const percentages=()=>page.$$eval('.quota-percent',e=>e.map(x=>x.textContent));
  assert.equal(await page.$eval('#scene h1',e=>e.textContent),'Gemini');
  assert.deepEqual(await labels(),['5 小时','每周']);
  assert.deepEqual(await percentages(),['42%','64%']);
  await page.click('#next');
  assert.equal(await page.$eval('#scene h1',e=>e.textContent),'Claude / GPT');
  assert.deepEqual(await labels(),['5 小时','每周']);
  assert.deepEqual(await percentages(),['81%','92%']);
  ok('both pooled pages show the authoritative windows, ignoring legacy per-model 100%');
  await page.click('#previous');
  const pathBounds=await page.$eval('#bubble-path',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));assert.ok(pathBounds.width/pathBounds.height>1.5);ok('bubble remains horizontal ellipse');
  if(process.env.TEST_ARTIFACTS)await page.screenshot({path:path.join(process.env.TEST_ARTIFACTS,'quota-demo.png'),fullPage:true});
  // [FIX 2026.11.29] 回归用户实际操作：已展开时再点角色必须收起，不能重新续期。
  await page.click('#character');await wait(600);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');ok('second character click dismisses the visible bubble');
  const shortBubbleStarted=Date.now();
  const fastAudioOffset=await page.evaluate(()=>window.__played.length);
  await page.click('#character');
  await page.waitForFunction(offset=>window.__played.length===offset+2,{},fastAudioOffset);
  const [fastPress,fastRelease]=await page.evaluate(offset=>window.__played.slice(offset),fastAudioOffset);
  assert.ok(fastRelease.when>=fastPress.when+fastPress.duration+.059);
  ok('quick click plays both sounds in order without overlap');
  await wait(570);
  await page.waitForFunction(()=>document.querySelector('#viewport').dataset.scene==='hidden',{timeout:4500});
  const shortBubbleDuration=Date.now()-shortBubbleStarted;assert.ok(shortBubbleDuration>=3000&&shortBubbleDuration<4500);ok('bubble stays three seconds then finishes hiding within 4.5 seconds including animation');
  // [FIX 2026.12.02] 慢拖跨越阈值时不回弹，直到松手才恢复并播放第二声。
  const dragAudioOffset=await page.evaluate(()=>window.__played.length);
  await page.mouse.move(cx,cy);await page.mouse.down();await wait(270);
  assert.deepEqual(await artSize(),heldSize);
  for(let i=1;i<=8;i++){
   await page.mouse.move(cx+i,cy);await wait(250);
   assert.deepEqual(await artSize(),heldSize,`slow drag at step ${i}`);
   assert.equal(await page.$eval('#character',e=>e.classList.contains('dragging')),i>=3);
  }
  assert.deepEqual(await page.evaluate(()=>window.__moves.reduce(([x,y],[dx,dy])=>[x+dx,y+dy],[0,0])),[8,0]);
  assert.equal(await page.evaluate(()=>window.__played.length),dragAudioOffset+1);
  ok('slow one-pixel drag stays squashed on both sides of the threshold');
  // [FIX 2026.12.02] 原生窗口镜像或移动时，Chromium 有时把松手事件派给画布。
  await page.$eval('#facing',e=>e.dispatchEvent(new PointerEvent('pointerup',{bubbles:true,pointerId:1,button:0,buttons:0})));
  await page.mouse.up();
  await page.waitForFunction(offset=>window.__played.length===offset+2,{},dragAudioOffset);
  await wait(270);
  assert.deepEqual(await artSize(),idleSize);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');assert.ok(await page.evaluate(()=>window.__moves.length>0&&window.__finished===1));assert.equal(await page.evaluate(()=>window.__held.at(-1)),false);ok('pointer release on the canvas ends the drag once without opening quota');
  // [FIX 2026.11.29] 系统取消及丢失捕获必须清除按压和拖动，且不得误触额度气泡。
  for(const type of ['pointercancel','lostpointercapture']){
   await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+20,cy-15);
   await page.$eval('#character',(e,type)=>e.dispatchEvent(new PointerEvent(type,{bubbles:true,pointerId:1})),type);
   await wait(240);
   assert.deepEqual(await artSize(),idleSize);
   assert.equal(await page.$eval('#character',e=>e.classList.contains('dragging')),false);
   assert.equal(await page.evaluate(()=>window.__held.at(-1)),false);
   await page.mouse.up();assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');ok(type+' clears drag without activating quota');
  }
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'reduce'}]);
  await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+20,cy-15);
  assert.equal(await page.$eval('#pose',e=>getComputedStyle(e).transform),'none');await page.mouse.up();
  await page.emulateMediaFeatures([{name:'prefers-reduced-motion',value:'no-preference'}]);ok('reduced motion preference also preserves drag proportions');
  await page.click('#character');await wait(570);await page.click('.quota-percent');await wait(600);assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');ok('clicking quota text dismisses the whole bubble');
  await page.click('#character');await wait(570);await page.click('#bubble-path');await wait(600);assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');ok('clicking bubble background dismisses it directly');
  await page.$eval('#character',e=>e.click());await wait(570);
  await page.$eval('#character',e=>e.dispatchEvent(new MouseEvent('click',{bubbles:true,detail:1})));await wait(100);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'quota');ok('delayed mouse click cannot duplicate pointerup activation');
  await page.click('#character',{button:'right'});await page.keyboard.press('Tab');
  await page.waitForFunction(()=>document.querySelector('#viewport').dataset.scene==='hidden',{timeout:6500});ok('bubble expires even while settings remain open');
  await page.click('#close-menu');await page.click('#character');await wait(570);await page.mouse.move(cx,cy);await page.mouse.down();
  await page.waitForFunction(()=>document.querySelector('#viewport').dataset.scene==='hidden',{timeout:6500});ok('held pointer state cannot indefinitely renew bubble deadline');
  await page.mouse.up();await wait(570);await page.click('#character');await wait(600);
  await page.click('#character',{button:'right'});await page.$eval('#show-quote',e=>e.click());await wait(570);assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'quote');
  await page.click('#quote');await wait(600);assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');ok('explicit quote command remains available and quote click dismisses');
  await page.click('#character',{button:'right'});assert.equal(await page.$eval('#menu',e=>e.hidden),false);ok('right click opens source-style settings');
  await page.mouse.move(1,1);await wait(180);assert.equal(await page.$eval('#menu',e=>e.hidden),false);
  const menuBox=await (await page.$('#menu')).boundingBox();await page.mouse.move(menuBox.x+30,menuBox.y+30);await wait(400);
  assert.equal(await page.$eval('#menu',e=>e.hidden),false);ok('returning to settings within grace period cancels dismissal');
  await page.mouse.move(1,1);await wait(650);assert.equal(await page.$eval('#menu',e=>e.hidden),true);assert.equal(await page.evaluate(()=>window.__settings.at(-1)),false);ok('pointer departure closes settings after grace period');
  await page.click('#character',{button:'right'});await page.$eval('#scale',e=>e.closest('details').open=true);
  const slider=await (await page.$('#scale')).boundingBox();await page.mouse.move(slider.x+slider.width*.3,slider.y+slider.height/2);await page.mouse.down();await page.mouse.move(1,1);await wait(650);
  assert.equal(await page.$eval('#menu',e=>e.hidden),false);ok('slider drag outside keeps settings open until release');
  await page.mouse.up();await wait(650);assert.equal(await page.$eval('#menu',e=>e.hidden),true);ok('slider release outside resumes automatic dismissal');
  await page.click('#character',{button:'right'});await page.keyboard.press('Tab');await page.$eval('#reset-size',e=>e.click());await wait(150);
  await page.$eval('#scale',e=>{e.value='140';e.dispatchEvent(new Event('input',{bubbles:true}));});await wait(150);assert.ok(Math.abs(requested.width-378*1.4)<.01);
  let size=await page.$eval('#character',e=>e.getBoundingClientRect().width);assert.ok(Math.abs(size-208*1.4)<1);ok('character scale 140 percent changes actual native frame and character');
  const before=size;await page.$eval('#bubble-scale',e=>{e.value='250';e.dispatchEvent(new Event('input',{bubbles:true}));});await wait(150);
  size=await page.$eval('#character',e=>e.getBoundingClientRect().width);assert.ok(Math.abs(size-before)<1);assert.ok(Math.abs(requested.width-378*2.5)<.01);ok('bubble scale 250 percent is independent of character size');
  assert.equal(await page.$eval('#scale-value',e=>e.textContent),'140%');assert.equal(await page.$eval('#bubble-scale-value',e=>e.textContent),'250%');ok('size controls report applied source scale');
  assert.equal(await page.evaluate(()=>window.__saved.at(-1).scale),1.4);assert.equal(await page.evaluate(()=>window.__saved.at(-1).bubbleScale),2.5);ok('both source scale values are persisted');
  assert.equal(await page.$eval('#menu',e=>e.hidden),false);assert.equal(await page.evaluate(()=>window.__settings.at(-1)),true);ok('native settings interaction stays pinned during independent resizing');
  await page.click('#reset-size');await wait(150);assert.deepEqual([requested.width,requested.height],[378,378]);await page.click('#close-menu');ok('reset restores standard source proportions');assert.equal(await page.evaluate(()=>window.__settings.at(-1)),false);
  await page.click('#character',{button:'right'});await page.keyboard.press('Escape');assert.equal(await page.$eval('#menu',e=>e.hidden),true);ok('Escape explicitly dismisses settings');
  await page.click('#character',{button:'right'});await page.mouse.click(1,1);assert.equal(await page.$eval('#menu',e=>e.hidden),true);ok('deliberate outside click dismisses settings');
  await page.click('#character',{button:'right'});await page.$eval('#mode',e=>e.closest('details').open=true);await page.click('#mode');await page.click('#close-menu');if(await page.$eval('#viewport',e=>e.dataset.scene)!=='hidden'){await page.click('#bubble-path');await wait(600);}await page.click('#character');await wait(570);
  const defaultBox=await page.$eval('#bubble-path',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));assert.equal(await page.$$eval('.quota-item',e=>e.length),2);assert.equal(await page.$eval('#pager',e=>e.hidden),false);
  await page.click('#next');assert.deepEqual(await page.$$eval('.quota-label',e=>e.map(x=>x.textContent)),['Claude','GPT']);
  const nextBox=await page.$eval('#bubble-path',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));assert.deepEqual(nextBox,defaultBox);ok('model detail pagination never stretches the fixed oval');
  await page.evaluate(()=>window.__face('right'));await wait(100);assert.ok((await page.$eval('#character',e=>e.getBoundingClientRect().left))<20);ok('left docking mirrors full upstream composition');
  await page.click('#character',{button:'right'});await page.keyboard.press('Tab');await page.$eval('#updates',e=>e.open=true);await page.click('#check-update');
  await page.waitForFunction(()=>document.querySelector('#update-status').textContent.includes('最新版本'));
  assert.equal(await page.evaluate(()=>window.__updateCalls),1);assert.equal(await page.$eval('#update-version',e=>e.textContent),'当前版本：'+require('../package.json').version);ok('update controls call real bridge and show current version and result');
  if(process.env.TEST_ARTIFACTS)await page.screenshot({path:path.join(process.env.TEST_ARTIFACTS,'settings-demo.png'),fullPage:true});
  await page.click('#auto-update');await page.waitForFunction(()=>window.__saved.at(-1).autoUpdate===true);ok('automatic update preference is persisted and triggers a check');
  await page.click('#auto-update');await page.click('#close-menu');
  assert.deepEqual(errors,[]);ok('no uncaught runtime errors');
  console.log('SOURCE_CONFORMANCE_CHECKS_OK',checks.length);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
