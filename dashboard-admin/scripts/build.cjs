// Rebuild the EXISTING console, then package its production output; no copied frontend source.
const fs=require('node:fs');
const path=require('node:path');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'), project=path.resolve(root,'..');
const stage=path.join(root,'stage'), dist=path.join(root,'dist');
function clear(target){if(path.dirname(target)!==root || !['stage','dist'].includes(path.basename(target)))throw new Error('Unsafe output directory');fs.rmSync(target,{recursive:true,force:true});fs.mkdirSync(target,{recursive:true});}
function run(args,cwd=project,env={}){execFileSync(process.execPath,args,{cwd,env:{...process.env,...env},stdio:'inherit',windowsHide:true});}
async function build(){
 if(process.platform!=='win32')throw new Error('Run Windows packaging on Windows.');
 run(['scripts/gen-icons.mjs']);
 run([path.join(project,'node_modules/next/dist/bin/next'),'build'],path.join(project,'together-admin'),{ADMIN_DESKTOP_BUILD:'1'});
 clear(stage);clear(dist);
 const server=path.join(stage,'server');
 fs.cpSync(path.join(project,'together-admin/.next/standalone'),server,{recursive:true,dereference:true,filter:src=>!path.basename(src).startsWith('.env')});
 const appRoot=path.join(server,'together-admin');
 fs.cpSync(path.join(project,'together-admin/public'),path.join(appRoot,'public'),{recursive:true});
 fs.cpSync(path.join(project,'together-admin/.next/static'),path.join(appRoot,'.next/static'),{recursive:true});
 // Keep secrets outside the application. This records a local folder location only.
 // Distribution never embeds the developer's filesystem path or credentials.
 fs.writeFileSync(path.join(root,'build/local-config.json'),JSON.stringify(process.argv.includes('--local') ? {mode:'local',project} : {}));
 const {build,Platform,Arch}=require('electron-builder');
 await build({targets:Platform.WINDOWS.createTarget(process.argv.includes('--dir') ? ['dir'] : ['nsis'],Arch.x64),publish:'never',config:{
  appId:'app.together.owner',productName:'TOGETHER-ADMIN',directories:{app:root,output:dist,buildResources:path.join(root,'build')},
  files:['main.cjs','server.cjs','preload.cjs','status.html','status.css','status.js','build/icon.png','build/local-config.json','package.json'],
  // electron-builder excludes a root node_modules from generic directory copies.
  // Copy the traced production modules explicitly so the package is self-contained.
  extraResources:[{from:server,to:'server'},{from:path.join(server,'node_modules'),to:'server/node_modules',filter:['**/*']},{from:path.join(root,'README.md'),to:'README.md'}],asar:true,
  win:{icon:path.join(root,'build/icon.png')},
  nsis:{oneClick:false,perMachine:false,allowToChangeInstallationDirectory:true,createDesktopShortcut:true,createStartMenuShortcut:true,shortcutName:'TOGETHER Admin',runAfterFinish:false,deleteAppDataOnUninstall:false,artifactName:'TOGETHER-ADMIN-Setup.${ext}'},
  electronFuses:{runAsNode:false,enableCookieEncryption:true,enableNodeOptionsEnvironmentVariable:false,enableNodeCliInspectArguments:false,enableEmbeddedAsarIntegrityValidation:true,onlyLoadAppFromAsar:true}
 }});
 const executable=path.join(dist,'win-unpacked','TOGETHER-ADMIN.exe');
 if(!fs.existsSync(executable))throw new Error('Missing packaged TOGETHER-ADMIN.exe');
 const packagedModules=path.join(dist,'win-unpacked/resources/server/node_modules');
 if(!fs.existsSync(path.join(packagedModules,'next/package.json')))throw new Error('Packaged server is missing its Next.js runtime');
 console.log(`Dashboard ready: ${executable}`);
}
build().catch(error=>{console.error(error.message);process.exitCode=1;});
