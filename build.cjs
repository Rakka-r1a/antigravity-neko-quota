// [FIX 2026.11.29] 仅从仓库资源构建，自包含页面无需 CDN 或私有路径。
const fs=require('node:fs'),path=require('node:path');
const {buildSync}=require('esbuild');
const root=__dirname;
const version=JSON.parse(fs.readFileSync(path.join(root,'package.json'),'utf8')).version; // [FIX 2026.11.29] 唯一版本来源。
const result=buildSync({absWorkingDir:root,entryPoints:['src/app-v3.ts'],bundle:true,format:'iife',minify:true,target:'chrome120',define:{__NEKO_VERSION__:JSON.stringify(version)},write:false,metafile:true,legalComments:'inline'});
const js=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const read=name=>fs.readFileSync(path.join(root,name));
const html=read('src/index-v3.html').toString('utf8').replaceAll('__NEKO_VERSION__',version)
 // .replace('__CHARACTER_DATA_URI__','data:image/png;base64,'+read('assets/gemini-bust-v3.png').toString('base64')) // old: 简版立绘
 .replace('__CHARACTER_DATA_URI__','data:image/png;base64,'+read('assets/gemini-bust-v5.png').toString('base64')) // [FIX 2026.11.29] 精细线条与服装饰品。
 .replace('__PRESS_AUDIO_BASE64__',read('assets/press-pop.wav').toString('base64'))
 .replace('__RELEASE_AUDIO_BASE64__',read('assets/release-pop.wav').toString('base64'))
 .replace('<script type="module" src="./app-v3.ts"></script>',()=>'<script>'+js+'</script>');
if(/__\w+__/.test(html.slice(0,15000)))throw Error('存在未替换资源占位符');
fs.mkdirSync(path.join(root,'ui'),{recursive:true});fs.writeFileSync(path.join(root,'ui/app-v3.html'),html);
// [FIX 2026.11.29] 预构建页面包含的第三方模块附带其完整许可证和 NOTICE。
const packages=new Map();
for(const file of Object.keys(result.metafile.inputs)){
 let directory=path.dirname(path.resolve(root,file));
 while(directory.startsWith(root)&&directory!==root){
  if(fs.existsSync(path.join(directory,'package.json'))){
   const pkg=JSON.parse(fs.readFileSync(path.join(directory,'package.json'),'utf8'));
   // [FIX 2026.11.29] 跳过仅声明模块类型的 dist/package.json，继续查找真实依赖包。
   if(!pkg.name){directory=path.dirname(directory);continue;}
   if(!packages.has(pkg.name)){
    const notices=fs.readdirSync(directory).filter(name=>/^(license|copying|notice)(\.[\w-]+)?$/i.test(name)&&fs.statSync(path.join(directory,name)).isFile());
    if(!notices.length)throw Error('缺少依赖许可证：'+pkg.name);
    packages.set(pkg.name,`${pkg.name}@${pkg.version}\n`+notices.map(name=>name+'\n'+fs.readFileSync(path.join(directory,name),'utf8')).join('\n'));
   }break;
  }directory=path.dirname(directory);
 }
}
fs.mkdirSync(path.join(root,'docs'),{recursive:true});
fs.writeFileSync(path.join(root,'docs/BUNDLED_LICENSES.txt'),[...packages].sort(([a],[b])=>a.localeCompare(b)).map(([,notice])=>notice).join('\n\n----------------\n\n'));
console.log('BUILD_OK',Buffer.byteLength(html),'bytes;',packages.size,'bundled dependency licenses');

// [FIX 2026.11.29] 固定提交下载时逐文件校验，不依赖 ZIP 或安装包。
// [FIX 2026.11.29] 安装包的完整新旧许可和 Required Notice 均嵌入 LICENSE，保持旧更新器的文件白名单兼容。
const runtimeFiles=['server.py','quota_backend.py','desktop_start.py','update_backend.py','preview.py','plugin.json','mcp_config.json','package.json','package-lock.json','LICENSE','THIRD_PARTY_NOTICES.md','desktop/main.cjs','desktop/preload.cjs','desktop/geometry.cjs','desktop/worker.py','ui/app-v3.html','assets/logo.svg','assets/press-pop.wav','assets/release-pop.wav','assets/gemini-bust-v5.png','assets/ATTRIBUTION.md','docs/BUNDLED_LICENSES.txt'];
const crypto=require('node:crypto');
// const files=Object.fromEntries(runtimeFiles.map(name=>[name,crypto.createHash('sha256').update(read(name)).digest('hex')])); // old: Windows 换行与 Git 原始文件可能不一致
// [FIX 2026.11.29] 清单必须校验 GitHub 实际发布的 LF 字节，防止正常更新被误判损坏。
const files=Object.fromEntries(runtimeFiles.map(name=>{
 const bytes=read(name),payload=/\.(png|wav)$/.test(name)?bytes:Buffer.from(bytes.toString('utf8').replace(/\r\n/g,'\n'));
 if(!bytes.equals(payload))fs.writeFileSync(path.join(root,name),payload);
 return [name,crypto.createHash('sha256').update(payload).digest('hex')];
}));
fs.writeFileSync(path.join(root,'update-manifest.json'),JSON.stringify({version:JSON.parse(read('package.json')).version,files},null,2)+'\n');

// [FIX 2026.11.29] 私钥不在仓库中；开发构建可不签名，公开自动更新必须携带有效签名。
if(process.env.NEKO_SIGNING_KEY){
 const key=fs.readFileSync(process.env.NEKO_SIGNING_KEY);
 const signature=crypto.sign('sha256',read('update-manifest.json'),{key,padding:crypto.constants.RSA_PKCS1_PADDING});
 fs.writeFileSync(path.join(root,'update-manifest.sig'),signature.toString('base64')+'\n');
 console.log('RELEASE_MANIFEST_SIGNED');
}else console.log('开发构建未签名；不要将未签名清单用于公开自动更新。');
