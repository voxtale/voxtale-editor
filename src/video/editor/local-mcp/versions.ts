// Edit versions in <folder>/.edit/versions/: the files that make an edit
// (project.json, state.json, session.json, edit.json, agent-edit.json) frozen
// as vN/, never overwritten. The files in .edit/ are the working version.
// `newVersion` freezes the working one and goes on from an exact copy;
// `restoreVersion` freezes it too, then copies an old one back as the next
// version, so restoring loses nothing. `trashVersions` sends frozen versions
// the agent tried and dropped to the system Trash (recoverable), never the
// working one; `trashScratch` does the same for its preview stills.
import {execFile} from 'node:child_process';
import {existsSync} from 'node:fs';
import {copyFile,mkdir,readFile,readdir,rename,rm,writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {basename,extname,join,relative,resolve,sep} from 'node:path';
import {promisify} from 'node:util';

/** The files that are the edit; caches (transcripts, proxies, looks, renders) are shared by every version. */
export const VERSION_FILES=['project.json','state.json','session.json','edit.json','agent-edit.json'] as const;
/** Folders of the agent's scratch stills: watch_cut, sheet, previews. Nothing reads them back. */
export const SCRATCH_DIRS=['preview','views'] as const;

export interface VersionMeta {n:number;at:string;note?:string;
  /** Restored from this version. */
  from?:number;
  /** Videos rendered from this version, oldest first. */
  renders?:{file:string;at:string}[]}
export interface VersionIndex {
  /** The working version's number (the files in .edit/). */
  current:number;
  /** Frozen versions, oldest first. */
  frozen:VersionMeta[];
  /** The working version's note and origin. */
  working?:Omit<VersionMeta,'n'|'at'>;
  /** Frozen versions sent to the Trash. */
  trashed?:number[]}

const dirOf=(edit:string)=>join(edit,'versions');
const indexFile=(edit:string)=>join(dirOf(edit),'index.json');
const vDir=(edit:string,n:number)=>join(dirOf(edit),`v${n}`);

export async function readVersions(edit:string):Promise<VersionIndex> {
  return existsSync(indexFile(edit))?JSON.parse(await readFile(indexFile(edit),'utf8')):{current:1,frozen:[]};
}
const writeIndex=async(edit:string,i:VersionIndex)=>{await mkdir(dirOf(edit),{recursive:true});await writeFile(indexFile(edit),JSON.stringify(i,null,1));};

/** Copy the edit files from one folder to another; a file missing in `from` is missing in `to`. */
async function copyEdit(from:string,to:string,o:{exclusive?:boolean}={}):Promise<void> {
  await mkdir(to,{recursive:true});
  for(const f of VERSION_FILES) {
    const src=join(from,f),dst=join(to,f);
    if(existsSync(src))await copyFile(src,dst,o.exclusive?1:0);  // 1 = COPYFILE_EXCL: never overwrite a frozen version
    else await rm(dst,{force:true});
  }
}

/** Freeze the working files as v<current> and number the working copy current+1. */
async function freeze(edit:string,i:VersionIndex,now:Date):Promise<VersionIndex> {
  if(existsSync(vDir(edit,i.current)))throw new Error(`version ${i.current} is already frozen in ${vDir(edit,i.current)}; versions/index.json is out of step`);
  await copyEdit(edit,vDir(edit,i.current),{exclusive:true});
  return {...i,current:i.current+1,frozen:[...i.frozen,{n:i.current,at:now.toISOString(),...i.working}],working:undefined};
}

/** The content of each edit file, null where it is missing. */
export type EditFiles=Record<(typeof VERSION_FILES)[number],string|null>;
export async function readEditFiles(dir:string):Promise<EditFiles> {
  const out={} as EditFiles;
  for(const f of VERSION_FILES)out[f]=existsSync(join(dir,f))?await readFile(join(dir,f),'utf8'):null;
  return out;
}
/** The files that say what the edit is. project.json and session.json are written again on every call, so they never count as a change. */
const MARKS=['edit.json','state.json'] as const;
export const sameEdit=(a:EditFiles,b:EditFiles)=>MARKS.every(f=>a[f]===b[f]);
/** The newest frozen version still on disk: what a new freeze would repeat. */
async function lastFrozen(edit:string,i:VersionIndex):Promise<EditFiles|undefined> {
  const n=i.frozen.at(-1)?.n;
  return n!==undefined&&existsSync(vDir(edit,n))?readEditFiles(vDir(edit,n)):undefined;
}

/** A version call's result; `same`: the working edit matched the last version, so nothing new was frozen. */
export type VersionResult=VersionIndex&{same?:boolean};

/**
 * Start the next version: the working edit is kept as it is (frozen), and
 * the working files go on unchanged as the new number, for this request's
 * changes. `note` says what the new version is for. When the working edit
 * is the last version unchanged, nothing is frozen twice: the note goes on
 * the working version.
 */
export async function newVersion(edit:string,note?:string,now=new Date()):Promise<VersionResult> {
  if(!existsSync(join(edit,'project.json')))throw new Error('no project here: open one first');
  const before=await readVersions(edit);
  const last=await lastFrozen(edit,before);
  if(last&&sameEdit(last,await readEditFiles(edit)))return noteWorking(edit,note);
  const i=await freeze(edit,before,now);
  const next={...i,...(note?{working:{note}}:{})};
  await writeIndex(edit,next);
  return next;
}

/** Name the working version without freezing anything (the server kept the version already). */
export async function noteWorking(edit:string,note?:string):Promise<VersionResult> {
  const i=await readVersions(edit);
  const next={...i,...(note?{working:{...i.working,note}}:{})};
  await writeIndex(edit,next);
  return {...next,same:true};
}

/**
 * The server's own version, for an agent that forgot new_version: `files`
 * is the edit as it was before the call that changed it, frozen as
 * v<current>; the working files (already changed) go on as current+1.
 * Nothing is frozen when there was no cut yet or it repeats the last version.
 */
export async function keepBefore(edit:string,files:EditFiles,note:string,now=new Date()):Promise<VersionIndex|undefined> {
  if(files['edit.json']===null)return undefined;
  const i=await readVersions(edit);
  const last=await lastFrozen(edit,i);
  if(last&&sameEdit(last,files))return undefined;
  const dir=vDir(edit,i.current);
  if(existsSync(dir))throw new Error(`version ${i.current} is already frozen in ${dir}; versions/index.json is out of step`);
  await mkdir(dir,{recursive:true});
  for(const f of VERSION_FILES){const c=files[f];if(c!==null)await writeFile(join(dir,f),c,{flag:'wx'});}
  const next:VersionIndex={...i,current:i.current+1,frozen:[...i.frozen,{n:i.current,at:now.toISOString(),...i.working,note:i.working?.note??note}],working:undefined};
  await writeIndex(edit,next);
  return next;
}

/** The working version's default render: final-v<n>.mp4, so each version's video keeps its own name. */
export async function renderName(edit:string):Promise<string> {
  return `final-v${(await readVersions(edit)).current}.mp4`;
}

/** Note a render on the working version, so versions lists it (a file rendered again moves to the end). */
export async function recordRender(edit:string,file:string,now=new Date()):Promise<void> {
  const i=await readVersions(edit),w=i.working??{};
  await writeIndex(edit,{...i,working:{...w,renders:[...(w.renders??[]).filter(r=>r.file!==file),{file,at:now.toISOString()}]}});
}

/** Make an old version the working one again, as the next number; the working edit is frozen first. */
export async function restoreVersion(edit:string,n:number,note?:string,now=new Date()):Promise<VersionIndex> {
  const before=await readVersions(edit);
  if(n===before.current)throw new Error(`v${n} is the working version already`);
  if(!before.frozen.some(v=>v.n===n))throw new Error(`no version ${n}${before.trashed?.includes(n)?' (it is in the Trash: put it back from there)':''}; versions: ${before.frozen.map(v=>`v${v.n}`).join(', ')||'none frozen yet'}`);
  if(!existsSync(vDir(edit,n)))throw new Error(`version ${n} is missing on disk (${vDir(edit,n)})`);
  const i=await freeze(edit,before,now);
  await copyEdit(vDir(edit,n),edit);
  const next={...i,working:{from:n,...(note?{note}:{})}};
  await writeIndex(edit,next);
  return next;
}

/** Move a file or folder to the system Trash: the Finder's (Put Back works), else ~/.Trash; on Windows the Recycle Bin. */
export async function moveToTrash(file:string):Promise<void> {
  const run=promisify(execFile);
  if(process.platform==='win32') {
    const dirs=(await readdir(file).then(()=>true,()=>false))?'DeleteDirectory':'DeleteFile';
    const q=`'${file.replace(/'/g,"''")}'`;
    await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',
      `try { Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::${dirs}(${q}, 'OnlyErrorDialogs', 'SendToRecycleBin', 'ThrowException') } catch { [Console]::Error.WriteLine($_.Exception.Message); exit 1 }`])
      .catch((e:{stderr?:string})=>{throw new Error(`Windows could not move ${basename(file)} to the Recycle Bin: ${e.stderr?.trim()||'unknown reason'}`);});
    return;
  }
  try {await run('osascript',['-e',`tell application "Finder" to delete (POSIX file ${JSON.stringify(file)})`]);}
  catch {
    const ext=extname(file);
    await mkdir(join(homedir(),'.Trash'),{recursive:true});
    await rename(file,join(homedir(),'.Trash',`${basename(file,ext)} ${Date.now()}${ext}`));
  }
}
export type Trash=(file:string)=>Promise<void>;

/** Send frozen versions to the Trash. The working version always stays, so an edit never loses its last version. */
// Never the last version left.
export async function trashVersions(edit:string,ns:number[],trash:Trash=moveToTrash):Promise<{trashed:number[];index:VersionIndex}> {
  const i=await readVersions(edit);
  for(const n of ns) {
    if(n===i.current)throw new Error(`v${n} is the working version: restore another one first`);
    if(!i.frozen.some(v=>v.n===n))throw new Error(`no frozen version ${n}`);
  }
  const want=[...new Set(ns)];
  for(const n of want)await trash(vDir(edit,n));
  const next={...i,frozen:i.frozen.filter(v=>!want.includes(v.n)),trashed:[...(i.trashed??[]),...want]};
  await writeIndex(edit,next);
  return {trashed:want,index:next};
}

/** Send the agent's scratch stills to the Trash: whole scratch folders, or files inside them; anything else is refused. */
export async function trashScratch(edit:string,paths:string[]|'all',trash:Trash=moveToTrash):Promise<string[]> {
  const root=resolve(edit);
  const list=paths==='all'?SCRATCH_DIRS.map(d=>join(root,d)).filter(existsSync):paths.map(p=>resolve(root,p));
  for(const p of list) {
    const rel=relative(root,p).split(sep);
    if(rel[0]==='..'||!(SCRATCH_DIRS as readonly string[]).includes(rel[0]!))throw new Error(`refused: only scratch stills in .edit/${SCRATCH_DIRS.join('/ or .edit/')}/: ${p}`);
    if(!existsSync(p))throw new Error(`not found: ${p}`);
  }
  for(const p of list)await trash(p);
  return list.map(p=>relative(root,p));
}

/** The versions, one per line, newest last. */
export function versionsText(i:VersionIndex):string {
  const when=(at:string)=>at.slice(0,16).replace('T',' ');
  const renders=(v?:Pick<VersionMeta,'renders'>)=>(v?.renders??[]).map(r=>`\n    rendered ${r.file}  ${when(r.at)}`).join('');
  const line=(v:VersionMeta)=>`v${v.n}  ${when(v.at)}${v.from?`  restored from v${v.from}`:''}${v.note?`  ${v.note}`:''}${renders(v)}`;
  return [...i.frozen.map(line),`v${i.current}  working${i.working?.from?`  restored from v${i.working.from}`:''}${i.working?.note?`  ${i.working.note}`:''}${renders(i.working)}`,
    ...(i.trashed?.length?[`in the Trash: ${i.trashed.map(n=>`v${n}`).join(', ')}`]:[])].join('\n');
}
