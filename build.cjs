// [FIX 2026.11.29] 仅从仓库资源构建，自包含页面无需 CDN 或私有路径。
const fs=require('node:fs'),path=require('node:path');
const {buildSync}=require('esbuild');
const root=__dirname;
const result=buildSync({absWorkingDir:root,entryPoints:['src/app-v3.ts'],bundle:true,format:'iife',minify:true,target:'chrome120',write:false,metafile:true,legalComments:'inline'});
const js=result.outputFiles[0].text.replace(/<\/script/gi,'<\\/script');
const read=name=>fs.readFileSync(path.join(root,name));
const html=read('src/index-v3.html').toString('utf8')
 .replace('__CHARACTER_DATA_URI__','data:image/png;base64,'+read('assets/gemini-bust-v3.png').toString('base64'))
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
