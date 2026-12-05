// Inbox settings: defaults < JSON config file < env.
//   file: $VOXTALE_INBOX_CONFIG, else ~/.config/voxtale-editor/inbox.json
//   env:  VOXTALE_INBOX_ROOT, VOXTALE_INBOX_RUNNER, VOXTALE_INBOX_DETACHED=1, VOXTALE_INBOX_NOTIFY_HOOK
import {existsSync, readFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join, resolve} from 'node:path';

export type Config={
  root:string;            // all video folders live here
  inbox:string;           // drop folder
  runner:string;          // shell command run for a ready brief (env below)
  detached:boolean;       // runner hands off and exits; the agent writes done/failed in brief.md
  notifyHook:string;      // shell command run on each event ('' = none)
  osNotify:boolean;       // macOS notification via osascript
  mcpPort:number;         // local editor MCP port; 0 = do not check or start it
  repo:string;            // checkout that `bun run mcp` runs from
  settleSeconds:number;   // a file is done when unchanged this long
  groupSeconds:number;    // drops this close together are one video
  pollSeconds:number;
  maxRuns:number;         // runner processes at once
};
// Runner and hook get: INBOX_FOLDER, INBOX_BRIEF, INBOX_SLUG, INBOX_PROMPT_FILE (runner),
// INBOX_EVENT (new|done|failed), INBOX_MESSAGE, INBOX_DETAIL (hook).

export const DEFAULT_RUNNER=
  `claude -p --permission-mode acceptEdits --allowedTools "mcp__voxtale-editor mcp__voxtale Bash Read Write Edit Glob Grep" < "$INBOX_PROMPT_FILE"`;

export const configPath=(env:Record<string,string|undefined>=process.env)=>
  env.VOXTALE_INBOX_CONFIG||join(homedir(),'.config','voxtale-editor','inbox.json');

export const defaults=(repo:string):Config=>{
  const root=join(homedir(),'Movies','VoxTale Edits');
  return {root,inbox:join(root,'Inbox'),runner:DEFAULT_RUNNER,detached:false,notifyHook:'',osNotify:process.platform==='darwin',
    mcpPort:7820,repo,settleSeconds:10,groupSeconds:120,pollSeconds:5,maxRuns:1};
};

const expand=(p:string)=>p.startsWith('~/')?join(homedir(),p.slice(2)):p;

export const loadConfig=(repo:string,env:Record<string,string|undefined>=process.env,file=configPath(env)):Config=>{
  const base=defaults(repo);
  const fromFile:Partial<Config>=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{};
  const c:Config={...base,...fromFile};
  if(env.VOXTALE_INBOX_ROOT)c.root=env.VOXTALE_INBOX_ROOT;
  if(env.VOXTALE_INBOX_RUNNER)c.runner=env.VOXTALE_INBOX_RUNNER;
  if(env.VOXTALE_INBOX_DETACHED)c.detached=/^(1|true|yes)$/i.test(env.VOXTALE_INBOX_DETACHED);
  if(env.VOXTALE_INBOX_NOTIFY_HOOK!==undefined)c.notifyHook=env.VOXTALE_INBOX_NOTIFY_HOOK;
  c.root=resolve(expand(c.root));
  // inbox follows root unless set on its own
  c.inbox=resolve(expand(fromFile.inbox??join(c.root,'Inbox')));
  c.repo=resolve(expand(c.repo));
  return c;
};
