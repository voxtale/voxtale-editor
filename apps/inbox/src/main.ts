// Video inbox: drop footage in <root>/Inbox, fill in the brief, set it ready.
//
//   bun run inbox                 watch (Ctrl-C to stop)
//   bun run inbox once            one pass, wait for runs it started, exit
//   bun run inbox config          print the settings in effect
//   bun run inbox prompt <folder> print the agent prompt for a video folder
//   bun run inbox install         write the launchd agent and load it (starts at login)
//   bun run inbox uninstall       unload and remove it
import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import {mkdir, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';
import {parseBrief} from './brief';
import {configPath, loadConfig} from './config';
import {buildPrompt} from './prompt';
import {ensureMcp, Inbox, notify} from './watcher';

const REPO=resolve(import.meta.dir,'..','..','..');
const LABEL='com.voxtale.editor.inbox';
const PLIST=join(homedir(),'Library','LaunchAgents',`${LABEL}.plist`);
const [cmd='run',...rest]=process.argv.slice(2);
const c=loadConfig(REPO);
const log=(line:string)=>console.log(`${new Date().toISOString()} ${line}`);

const xml=(s:string)=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');

switch(cmd){
  case 'run':
  case 'once':{
    const inbox=new Inbox(c,{now:Date.now,notify,ensureMcp,log});
    log(`watching ${c.inbox} (root ${c.root})`);
    if(cmd==='once'){await inbox.tick();await inbox.idle();break;}
    for(;;){
      await inbox.tick().catch(e=>log(`tick failed: ${e instanceof Error?e.stack:e}`));
      await Bun.sleep(c.pollSeconds*1000);
    }
  }
  case 'config':
    console.log(JSON.stringify({file:configPath(),exists:existsSync(configPath()),...c},null,2));
    break;
  case 'prompt':{
    const dir=resolve(rest[0]??'.'),briefPath=join(dir,'brief.md');
    const text=await readFile(briefPath,'utf8');
    const files=existsSync(join(dir,'raw'))?(await readdir(join(dir,'raw'))).filter(n=>!n.startsWith('.')).sort():[];
    console.log(buildPrompt({folder:dir,briefPath,brief:parseBrief(text),briefText:text,files}));
    break;
  }
  case 'install':{
    const logs=join(homedir(),'Library','Logs','voxtale-inbox.log');
    const plist=readFileSync(join(REPO,'tools','inbox',`${LABEL}.plist`),'utf8')
      .replaceAll('__BUN__',xml(process.execPath)).replaceAll('__MAIN__',xml(join(REPO,'apps','inbox','src','main.ts')))
      .replaceAll('__REPO__',xml(REPO)).replaceAll('__PATH__',xml(process.env.PATH??'/usr/bin:/bin'))
      .replaceAll('__LOG__',xml(logs)).replaceAll('__HOME__',xml(homedir()));
    await mkdir(join(homedir(),'Library','LaunchAgents'),{recursive:true});
    await writeFile(PLIST,plist);
    console.log(`wrote ${PLIST}`);
    if(rest.includes('--no-load'))break;
    const uid=process.getuid!();
    try{execFileSync('launchctl',['bootout',`gui/${uid}/${LABEL}`],{stdio:'ignore'});}catch{}
    execFileSync('launchctl',['bootstrap',`gui/${uid}`,PLIST],{stdio:'inherit'});
    console.log(`loaded ${LABEL}; log: ${logs}`);
    break;
  }
  case 'uninstall':{
    try{execFileSync('launchctl',['bootout',`gui/${process.getuid!()}/${LABEL}`],{stdio:'inherit'});}catch{}
    await rm(PLIST,{force:true});
    console.log(`removed ${PLIST}`);
    break;
  }
  default:
    console.error(`unknown command: ${cmd} (run, once, config, prompt <folder>, install [--no-load], uninstall)`);
    process.exit(2);
}
