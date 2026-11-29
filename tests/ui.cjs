// [FIX 2026.11.28] 以真实上游 XAML/PowerShell 为基准，验收最终页面比例与状态机。
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const puppeteer=require('puppeteer-core');
const plugin=path.resolve(__dirname,'..');
const bubblePath='M 27,85 A 128,79 0 1 1 283,85 A 128,79 0 0 1 196,160 A 20,10 0 0 1 161,164 A 128,79 0 0 1 27,85 Z',frame=378,girl=208;
const executable=process.env.CHROME_PATH||[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA].filter(Boolean).flatMap(base=>['Google/Chrome/Application/chrome.exe','Microsoft/Edge/Application/msedge.exe'].map(p=>path.join(base,p))).find(p=>fs.existsSync(p));
if(!executable)throw Error('请用 CHROME_PATH 指定 Chrome 或 Chromium 可执行文件');
const html=fs.readFileSync(path.join(plugin,'ui/app-v3.html'),'utf8');
const reset=new Date(Date.now()+6*86400000).toISOString();
const fixture={ok:true,fetchedAt:new Date().toISOString(),groups:[{title:'Gemini',remainingPercent:1,resetTime:reset},{title:'Claude',remainingPercent:100,resetTime:reset},{title:'GPT',remainingPercent:100,resetTime:reset}],models:[{label:'Gemini Pro',remainingPercent:1,resetTime:reset},{label:'Gemini Flash',remainingPercent:1,resetTime:reset},{label:'Claude',remainingPercent:100,resetTime:reset},{label:'GPT',remainingPercent:100,resetTime:reset}],account:{promptCredits:500,flowCredits:100}};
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
  window.__fixture=fixture;window.__moves=[];window.__finished=0;window.__played=[];window.__saved=[];window.__held=[];window.__settings=[];window.__quotaCalls=0;
  const Original=window.AudioContext;window.AudioContext=class extends Original{createBufferSource(){const node=super.createBufferSource(),start=node.start.bind(node);node.start=(when=0)=>{window.__played.push({duration:node.buffer.duration,when});return start(when);};return node;}};
  window.nekoDesktop={quota:async()=>{window.__quotaCalls++;return window.__fixture;},state:async()=>{try{return JSON.parse(localStorage.getItem('verified-native-state')||'{}');}catch{return {};}},save:async settings=>{window.__saved.push(JSON.parse(JSON.stringify(settings)));localStorage.setItem('verified-native-state',JSON.stringify(settings));},moveBy:(x,y)=>window.__moves.push([x,y]),finishMove:()=>window.__finished++,dock:side=>window.__dock=side,resize:size=>{window.nativeResize(size).catch(()=>{});},settingsOpen:value=>window.__settings.push(value),hold:value=>window.__held.push(value),passthrough:value=>window.__pass=value,onShown:fn=>window.__shown=fn,onFacing:fn=>window.__face=fn};
 },fixture);
 try{
  await page.goto(`http://127.0.0.1:${server.address().port}/?demo=1`);await page.waitForSelector('.quota-percent');
  await page.evaluate(()=>document.body.style.background='#191919'); // [FIX 2026.11.28] 演示截图使用与用户参考图一致的底色。
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');assert.equal(await page.$eval('#bubble-mount',e=>getComputedStyle(e).visibility),'hidden');ok('source default: startup is character only');
  assert.equal(await page.$eval('#bubble-path',e=>e.getAttribute('d')),bubblePath);ok('bubble is exact upstream fixed path');
  assert.ok(Math.abs((await page.$eval('#character',e=>e.getBoundingClientRect().width))-girl)<.1);ok('208 by 208 character frame matches upstream');
  assert.deepEqual([requested.width,requested.height],[frame,frame]);ok('378 square source canvas requested');
  const rect=await (await page.$('#character')).boundingBox();const cx=rect.x+rect.width*.52,cy=rect.y+rect.height*.55;
  await page.mouse.move(cx,cy);await page.mouse.down();await wait(270);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');
  const matrix=await page.$eval('#pose',e=>getComputedStyle(e).transform);assert.match(matrix,/1\.05/);assert.match(matrix,/0\.88/);ok('source press scales 1.05 by 0.88 and does not show quota');
  await page.waitForFunction(()=>window.__played.length===1);assert.ok(Math.abs((await page.evaluate(()=>window.__played[0].duration))-.095)<.001);ok('original soft press WAV plays on pointerdown');
  if(process.env.TEST_ARTIFACTS){fs.mkdirSync(process.env.TEST_ARTIFACTS,{recursive:true});await page.screenshot({path:path.join(process.env.TEST_ARTIFACTS,'pressed-demo.png'),fullPage:true});}
  await page.mouse.up();await wait(570);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'quota');assert.equal(await page.$$eval('.quota-item',e=>e.length),2);ok('quota appears after release with two source-sized rows');
  await page.waitForFunction(()=>window.__played.length===2);assert.ok(Math.abs((await page.evaluate(()=>window.__played[1].duration))-.145)<.001);ok('original soft release WAV plays after release');
  assert.equal(await page.$eval('#quote',e=>e.hidden),true);ok('background low quota does not create face-covering speech');
  const labels=await page.$$eval('.quota-label',e=>e.map(x=>x.textContent));assert.deepEqual(labels,['Gemini','Claude / GPT']);ok('identical Claude and GPT values merge for compact display');
  const pathBounds=await page.$eval('#bubble-path',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));assert.ok(pathBounds.width/pathBounds.height>1.5);ok('bubble remains horizontal ellipse');
  if(process.env.TEST_ARTIFACTS)await page.screenshot({path:path.join(process.env.TEST_ARTIFACTS,'quota-demo.png'),fullPage:true});
  await page.waitForFunction(()=>document.querySelector('#viewport').dataset.scene==='hidden',{timeout:6500});ok('source five-second scene timeout hides the bubble');
  await page.mouse.move(cx,cy);await page.mouse.down();await page.mouse.move(cx+25,cy-20,{steps:5});await page.mouse.up();await wait(100);
  assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');assert.ok(await page.evaluate(()=>window.__moves.length>0&&window.__finished===1));assert.equal(await page.evaluate(()=>window.__held.at(-1)),false);ok('drag releases capture without opening quota');
  await page.click('#character');await wait(570);await page.click('#bubble-path');await wait(180);assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'quote');
  assert.equal(await page.$eval('#quote',e=>e.hidden),false);await page.click('#quote');await wait(550);assert.equal(await page.$eval('#viewport',e=>e.dataset.scene),'hidden');ok('source bubble cycle: quota then quote then hidden');
  await page.click('#character',{button:'right'});assert.equal(await page.$eval('#menu',e=>e.hidden),false);ok('right click opens source-style settings');
  await page.mouse.move(1,1);await wait(700);
  assert.equal(await page.$eval('#menu',e=>e.hidden),false);assert.equal(await page.evaluate(()=>window.__pass),false);ok('settings stay open and interactive when pointer leaves');
  await page.$eval('#scale',e=>e.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true})));
  await page.evaluate(()=>{document.body.dispatchEvent(new PointerEvent('pointerup',{bubbles:true}));document.body.dispatchEvent(new MouseEvent('click',{bubbles:true}));});
  assert.equal(await page.$eval('#menu',e=>e.hidden),false);ok('range gesture released outside does not dismiss settings');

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
  await page.click('#character',{button:'right'});await page.click('#mode');await page.click('#close-menu');await page.click('#character');await wait(570);
  const defaultBox=await page.$eval('#bubble-path',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));assert.equal(await page.$$eval('.quota-item',e=>e.length),2);assert.equal(await page.$eval('#pager',e=>e.hidden),false);
  await page.click('#next');assert.deepEqual(await page.$$eval('.quota-label',e=>e.map(x=>x.textContent)),['Claude','GPT']);
  const nextBox=await page.$eval('#bubble-path',e=>({width:e.getBoundingClientRect().width,height:e.getBoundingClientRect().height}));assert.deepEqual(nextBox,defaultBox);ok('model detail pagination never stretches the fixed oval');
  await page.evaluate(()=>window.__face('right'));await wait(100);assert.ok((await page.$eval('#character',e=>e.getBoundingClientRect().left))<20);ok('left docking mirrors full upstream composition');
  assert.deepEqual(errors,[]);ok('no uncaught runtime errors');
  console.log('SOURCE_CONFORMANCE_CHECKS_OK',checks.length);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1;server.close();});
