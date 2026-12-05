// The inbox loop. Each tick:
//  1. Inbox/: a footage file that stopped growing moves to <root>/<date>-<slug>/raw/
//     (drops close together share a folder); a new folder gets brief.md (draft) and a "brief needed" notice.
//  2. Video folders: a brief set to ready (with raw/ settled) runs the runner; its exit writes done/failed.
import {spawn, type ChildProcess} from 'node:child_process';
import {createWriteStream, existsSync} from 'node:fs';
import {mkdir, readdir, readFile, rename, stat, writeFile} from 'node:fs/promises';
import {connect} from 'node:net';
import {basename, extname, join} from 'node:path';
import {briefTemplate, parseBrief, parseStatus, setStatus, type Status} from './brief';
import type {Config} from './config';
import {folderName, isMedia, isSettled, isVideoFolder, localDate, observe, pickGroup, slugify, type Group, type Seen} from './files';
import {buildPrompt} from './prompt';
import {afterExit, onScan} from './state';

export type Event='new'|'done'|'failed';
export type Notice={event:Event;folder:string;message:string;detail:string};

type Persisted={groups:Group[];statuses:Record<string,Status|null>};

export type Deps={
  now:()=>number;
  notify:(n:Notice,c:Config)=>Promise<void>;
  ensureMcp:(c:Config)=>Promise<boolean>;
  log:(line:string)=>void;
};

export class Inbox{
  private seen=new Map<string,Seen>();
  private children=new Map<string,ChildProcess>();
  private exits:Promise<void>[]=[];
  private state:Persisted={groups:[],statuses:{}};
  private loaded=false;
  constructor(readonly c:Config,private deps:Deps){}

  private get stateFile(){return join(this.c.root,'.inbox','state.json');}

  private async load(){
    if(this.loaded)return;this.loaded=true;
    if(existsSync(this.stateFile))this.state={groups:[],statuses:{},...JSON.parse(await readFile(this.stateFile,'utf8'))};
  }
  private async save(){
    await mkdir(join(this.c.root,'.inbox'),{recursive:true});
    // keep only groups that can still take a drop
    const now=this.deps.now();
    this.state.groups=this.state.groups.filter(g=>now-g.lastDrop<=this.c.groupSeconds*1000*2);
    await writeFile(this.stateFile,JSON.stringify(this.state,null,1));
  }

  async tick(){
    await this.load();
    await mkdir(this.c.inbox,{recursive:true});
    await this.scanInbox();
    await this.scanFolders();
    await this.save();
  }

  // Wait for runner processes started so far (tests, `once`).
  async idle(){while(this.exits.length)await Promise.all(this.exits.splice(0));}

  private async probe(path:string){
    const s=await stat(path).catch(()=>null);
    if(!s?.isFile())return null;
    const now=this.deps.now();
    const seen=observe(this.seen.get(path),{size:s.size,mtimeMs:s.mtimeMs},now);
    this.seen.set(path,seen);
    return seen;
  }

  private async scanInbox(){
    const names=(await readdir(this.c.inbox)).filter(isMedia).sort();
    for(const name of names){
      const src=join(this.c.inbox,name);
      const seen=await this.probe(src);
      if(!seen||!isSettled(seen,this.deps.now(),this.c.settleSeconds*1000))continue;
      const folder=await this.folderFor(name,seen.firstSeen);
      const raw=join(this.c.root,folder,'raw');
      await mkdir(raw,{recursive:true});
      const dest=join(raw,await freeName(raw,name));
      await rename(src,dest);
      this.seen.delete(src);this.seen.set(dest,seen);   // already settled: a ready brief need not wait again
      this.deps.log(`moved ${name} -> ${folder}/raw/`);
    }
  }

  // The open group (if the drop is close enough and its brief is still draft), else a new folder.
  private async folderFor(name:string,dropAt:number):Promise<string>{
    const window=this.c.groupSeconds*1000;
    const open=this.state.groups.filter(g=>this.statusOf(g.folder)==='draft');
    const g=pickGroup(open,dropAt,window);
    if(g){g.lastDrop=Math.max(g.lastDrop,dropAt);return g.folder;}
    const folder=folderName(localDate(this.deps.now()),slugify(name),n=>existsSync(join(this.c.root,n)));
    const dir=join(this.c.root,folder);
    await mkdir(join(dir,'raw'),{recursive:true});
    await writeFile(join(dir,'brief.md'),briefTemplate(folder));
    this.state.groups.push({folder,lastDrop:dropAt});
    this.state.statuses[folder]='draft';
    await this.deps.notify({event:'new',folder:dir,message:`Brief needed: ${folder}`,
      detail:`New footage in ${dir}/raw/. Fill in ${dir}/brief.md, then set its status line to ready.`},this.c);
    return folder;
  }

  private statusOf(folder:string):Status|null{return this.state.statuses[folder]??null;}

  private async rawSettled(dir:string):Promise<{settled:boolean;files:string[]}>{
    const raw=join(dir,'raw');
    const files=existsSync(raw)?(await readdir(raw)).filter(n=>!n.startsWith('.')).sort():[];
    let settled=true;
    for(const f of files){
      const s=await this.probe(join(raw,f));
      if(s&&!isSettled(s,this.deps.now(),this.c.settleSeconds*1000))settled=false;
    }
    return {settled,files};
  }

  private async scanFolders(){
    const names=existsSync(this.c.root)?(await readdir(this.c.root)).filter(isVideoFolder).sort():[];
    for(const folder of names){
      const dir=join(this.c.root,folder),briefPath=join(dir,'brief.md');
      if(!existsSync(briefPath))continue;
      const text=await readFile(briefPath,'utf8');
      const now=parseStatus(text);
      const prev=this.state.statuses[folder];
      const {settled,files}=now==='ready'?await this.rawSettled(dir):{settled:true,files:[]};
      const step=onScan({prev,now,child:this.children.has(folder),detached:this.c.detached,rawSettled:settled});
      if(step.do==='start'&&this.children.size<this.c.maxRuns){await this.start(folder,dir,briefPath,text,files);continue;}
      if(step.do==='notify')await this.finished(folder,dir,step.status);
      if(step.do==='lost'){
        await writeStatus(briefPath,'failed');
        await this.finished(folder,dir,'failed','the runner was lost (the inbox restarted mid-run)');
        continue;
      }
      if(step.do!=='start')this.state.statuses[folder]=now;
    }
  }

  private async finished(folder:string,dir:string,status:'done'|'failed',why=''){
    this.state.statuses[folder]=status;
    const report=join(dir,'report.md');
    await this.deps.notify({event:status,folder:dir,
      message:status==='done'?`Edit done: ${folder}`:`Edit failed: ${folder}`,
      detail:[why,existsSync(report)?`Report: ${report}`:`Folder: ${dir}`].filter(Boolean).join('. ')},this.c);
  }

  private async start(folder:string,dir:string,briefPath:string,text:string,files:string[]){
    await writeStatus(briefPath,'running');
    this.state.statuses[folder]='running';
    if(this.c.mcpPort&&!(await this.deps.ensureMcp(this.c))){
      await writeStatus(briefPath,'failed');
      await this.finished(folder,dir,'failed',`the local editor MCP did not come up on port ${this.c.mcpPort}`);
      return;
    }
    const meta=join(dir,'.inbox');
    await mkdir(meta,{recursive:true});
    const promptFile=join(meta,'prompt.md');
    await writeFile(promptFile,buildPrompt({folder:dir,briefPath,brief:parseBrief(text),briefText:text,files}));
    const log=createWriteStream(join(meta,'runner.log'),{flags:'a'});
    log.write(`\n--- ${new Date(this.deps.now()).toISOString()} ${this.c.runner}\n`);
    const child=spawn('/bin/sh',['-c',this.c.runner],{cwd:dir,stdio:['ignore','pipe','pipe'],
      env:{...process.env,INBOX_FOLDER:dir,INBOX_BRIEF:briefPath,INBOX_SLUG:folder,INBOX_PROMPT_FILE:promptFile}});
    child.stdout!.pipe(log,{end:false});child.stderr!.pipe(log,{end:false});
    this.children.set(folder,child);
    this.deps.log(`started ${folder}`);
    this.exits.push(new Promise<void>(res=>{
      const done=async(code:number|null)=>{
        log.end();
        const current=parseStatus(await readFile(briefPath,'utf8').catch(()=>''));
        // the agent may already have written done/failed: its word wins on a clean exit
        const next=code===0&&(current==='done'||current==='failed')?current:afterExit(code,this.c.detached);
        if(current!==next)await writeStatus(briefPath,next);
        this.children.delete(folder);
        if(next==='running')this.state.statuses[folder]='running';
        else await this.finished(folder,dir,next,next==='failed'?`runner exit ${code}, log: ${join(meta,'runner.log')}`:'');
        await this.save();
        this.deps.log(`runner for ${folder} exited ${code} -> ${next}`);
        res();
      };
      child.once('error',()=>void done(-1));
      child.once('exit',code=>void done(code));
    }));
  }
}

const writeStatus=async(path:string,s:Status)=>writeFile(path,setStatus(await readFile(path,'utf8'),s));

const freeName=async(dir:string,name:string):Promise<string>=>{
  if(!existsSync(join(dir,name)))return name;
  const ext=extname(name),base=basename(name,ext);
  for(let i=2;;i++)if(!existsSync(join(dir,`${base}-${i}${ext}`)))return `${base}-${i}${ext}`;
};

// ---- real-world deps ----

export const portOpen=(port:number,host='127.0.0.1',timeoutMs=1000)=>new Promise<boolean>(res=>{
  const s=connect({port,host});
  const end=(ok:boolean)=>{s.destroy();res(ok);};
  s.setTimeout(timeoutMs,()=>end(false));
  s.once('connect',()=>end(true));
  s.once('error',()=>end(false));
});

// Start `bun run mcp` from the repo when nothing listens on the port; leave it running.
export const ensureMcp=async(c:Config):Promise<boolean>=>{
  if(await portOpen(c.mcpPort))return true;
  await mkdir(join(c.root,'.inbox'),{recursive:true});
  const out=createWriteStream(join(c.root,'.inbox','mcp.log'),{flags:'a'});
  await new Promise(r=>out.once('open',r));
  const child=spawn(process.execPath,['run','mcp'],{cwd:c.repo,detached:true,stdio:['ignore',out,out],
    env:{...process.env,VOXTALE_EDITOR_PORT:String(c.mcpPort)}});
  child.unref();
  for(let i=0;i<60;i++){
    await Bun.sleep(1000);
    if(await portOpen(c.mcpPort))return true;
  }
  return false;
};

export const notify=async(n:Notice,c:Config)=>{
  const runs:Promise<unknown>[]=[];
  if(c.osNotify)runs.push(run('osascript',['-e','on run argv','-e','display notification (item 2 of argv) with title "VoxTale inbox" subtitle (item 1 of argv)','-e','end run',n.message,n.detail]));
  if(c.notifyHook)runs.push(run('/bin/sh',['-c',c.notifyHook],{INBOX_EVENT:n.event,INBOX_MESSAGE:n.message,INBOX_DETAIL:n.detail,
    INBOX_FOLDER:n.folder,INBOX_BRIEF:join(n.folder,'brief.md'),INBOX_SLUG:basename(n.folder)}));
  await Promise.all(runs);
};

const run=(cmd:string,args:string[],env:Record<string,string>={})=>new Promise<number|null>(res=>{
  const p=spawn(cmd,args,{stdio:'ignore',env:{...process.env,...env}});
  p.once('error',()=>res(-1));p.once('exit',res);
});
