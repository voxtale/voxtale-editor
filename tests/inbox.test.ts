import {describe, expect, test} from 'bun:test';
import {mkdtempSync, existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, appendFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {briefTemplate, parseBrief, parseStatus, setStatus} from '../apps/inbox/src/brief';
import {loadConfig, type Config} from '../apps/inbox/src/config';
import {folderName, isMedia, isSettled, observe, pickGroup, slugify} from '../apps/inbox/src/files';
import {buildPrompt, RUN_PROMPT_ID} from '../apps/inbox/src/prompt';
import {afterExit, onScan} from '../apps/inbox/src/state';
import {Inbox, type Notice} from '../apps/inbox/src/watcher';
import {listPrompts} from 'voxtale-editor/prompts';

// The docs-ai job, as a brief would say it.
const DOCS_AI=setStatus(briefTemplate('2026-12-04-docs-ai'),'ready')
  .replace('- [ ] YouTube 16:9','- [x] YouTube 16:9')
  .replace('- [ ] X 16:9','- [X] X 16:9')
  .replace('- [ ] Short 9:16','- [x] Short 9:16')
  .replace('- [ ] Packaging','- [x] Packaging')
  .replace('  - face photo:','  - face photo: assets/avatar.jpg')
  .replace('caption look:','caption look: Short look (bold Montserrat) on every output')
  .replace('## Insert screenshots\n','## Insert screenshots\n- https://x.com/someone/status/123, when I mention the tweet\n')
  .replace('av offset:','av offset: +190 ms on BlitzRecorder takes')
  .replace('## Notes\n','## Notes\nKeep the intro tight.\n');

describe('brief', () => {
  test('template starts draft and asks for nothing', () => {
    const b=parseBrief(briefTemplate('x'));
    expect(b.status).toBe('draft');
    expect(Object.values(b.outputs).every(v=>!v)).toBe(true);
    expect(b.packagingCount).toBe(2);
    expect(b.links).toEqual([]);
    expect(b.facePhoto).toBe('');
    expect(b.notes).toBe('');
  });
  test('parses the docs-ai job', () => {
    const b=parseBrief(DOCS_AI);
    expect(b.status).toBe('ready');
    expect(b.outputs).toEqual({youtube:true,x:true,short:true,packaging:true});
    expect(b.facePhoto).toBe('assets/avatar.jpg');
    expect(b.captionLook).toBe('Short look (bold Montserrat) on every output');
    expect(b.links).toEqual([{url:'https://x.com/someone/status/123',note:'when I mention the tweet'}]);
    expect(b.avOffset).toBe('+190 ms on BlitzRecorder takes');
    expect(b.notes).toBe('Keep the intro tight.');
  });
  test('status: unknown or missing is null, case-insensitive, comments ignored', () => {
    expect(parseStatus('status: Ready\n')).toBe('ready');
    expect(parseStatus('status: later\n')).toBeNull();
    expect(parseStatus('# no status\n')).toBeNull();
    expect(parseStatus('<!-- status: ready -->\nstatus: draft')).toBe('draft');
  });
  test('setStatus rewrites in place and keeps the rest', () => {
    const t='status: draft  # mine\nbody\n';
    expect(setStatus(t,'running')).toBe('status: running  # mine\nbody\n');
    expect(setStatus('body\n','done')).toBe('status: done\nbody\n');
  });
  test('several links on lines and a bare link', () => {
    const b=parseBrief('status: ready\n## Insert screenshots\n- https://a.com/x.\nhttps://b.com/y (pricing) and https://c.com\n');
    expect(b.links.map(l=>l.url)).toEqual(['https://a.com/x','https://b.com/y','https://c.com']);
  });
});

describe('files', () => {
  test('footage only', () => {
    expect(isMedia('take1.MOV')).toBe(true);
    expect(isMedia('audio.wav')).toBe(true);
    expect(isMedia('.DS_Store')).toBe(false);
    expect(isMedia('clip.mp4.part')).toBe(false);
    expect(isMedia('notes.txt')).toBe(false);
    expect(isMedia('mp4')).toBe(false);
  });
  test('settles once size and mtime hold, never while empty or growing', () => {
    let s=observe(undefined,{size:10,mtimeMs:1},0);
    expect(isSettled(s,5_000,10_000)).toBe(false);
    s=observe(s,{size:20,mtimeMs:2},8_000);               // still growing
    expect(s.firstSeen).toBe(0);
    expect(isSettled(s,15_000,10_000)).toBe(false);
    s=observe(s,{size:20,mtimeMs:2},18_000);
    expect(isSettled(s,18_000,10_000)).toBe(true);
    expect(isSettled(observe(undefined,{size:0,mtimeMs:1},0),60_000,10_000)).toBe(false);
  });
  test('drops within the window share a group', () => {
    const groups=[{folder:'a',lastDrop:0},{folder:'b',lastDrop:100_000}];
    expect(pickGroup(groups,190_000,120_000)?.folder).toBe('b');
    expect(pickGroup(groups,230_000,120_000)).toBeNull();
    expect(pickGroup([],0,120_000)).toBeNull();
  });
  test('names', () => {
    expect(slugify('Docs AI — Take 1.mov')).toBe('docs-ai-take-1');
    expect(slugify('___.mp4')).toBe('video');
    const taken=new Set(['2026-12-05-a','2026-12-05-a-2']);
    expect(folderName('2026-12-05','a',n=>taken.has(n))).toBe('2026-12-05-a-3');
  });
});

describe('state', () => {
  const base={prev:'draft' as const,child:false,detached:false,rawSettled:true};
  test('draft never runs', () => expect(onScan({...base,now:'draft'})).toEqual({do:'none'}));
  test('ready runs once raw/ settled and no child', () => {
    expect(onScan({...base,now:'ready'})).toEqual({do:'start'});
    expect(onScan({...base,now:'ready',rawSettled:false})).toEqual({do:'none'});
    expect(onScan({...base,now:'ready',child:true})).toEqual({do:'none'});
  });
  test('agent writes done/failed after a detached hand-off: notify once', () => {
    expect(onScan({...base,prev:'running',now:'done',detached:true})).toEqual({do:'notify',status:'done'});
    expect(onScan({...base,prev:'done',now:'done'})).toEqual({do:'none'});
  });
  test('running with no runner: lost unless detached', () => {
    expect(onScan({...base,prev:'running',now:'running'})).toEqual({do:'lost'});
    expect(onScan({...base,prev:'running',now:'running',detached:true})).toEqual({do:'none'});
    expect(onScan({...base,prev:'running',now:'running',child:true})).toEqual({do:'none'});
  });
  test('exit codes', () => {
    expect(afterExit(0,false)).toBe('done');
    expect(afterExit(0,true)).toBe('running');
    expect(afterExit(1,true)).toBe('failed');
    expect(afterExit(null,false)).toBe('failed');
  });
});

describe('prompt', () => {
  test('registered and filled from the brief', () => {
    expect(listPrompts().some(p=>p.id===RUN_PROMPT_ID)).toBe(true);
    const p=buildPrompt({folder:'/v/f',briefPath:'/v/f/brief.md',brief:parseBrief(DOCS_AI),briefText:DOCS_AI,files:['cam.mp4','screen.mov']});
    expect(p).not.toMatch(/\{\{\w+\}\}/);
    for(const s of ['editing_guide','new_version','report.md','raw/cam.mp4, raw/screen.mov','youtube/','x/','short/','packaging/',
      '2 options, face photo: assets/avatar.jpg','https://x.com/someone/status/123 (when I mention the tweet)',
      'Set the A/V offset: +190 ms on BlitzRecorder takes','captions: Short look (bold Montserrat)','headless browser','VoxTale MCP','Keep the intro tight.'])
      expect(p).toContain(s);
  });
  test('nothing ticked falls back to the notes', () => {
    const t=briefTemplate('x');
    expect(buildPrompt({folder:'/f',briefPath:'/f/brief.md',brief:parseBrief(t),briefText:t,files:[]})).toContain('None ticked');
  });
});

describe('config', () => {
  test('env over file over defaults; inbox follows root', () => {
    const dir=mkdtempSync(join(tmpdir(),'inbox-cfg-'));
    const file=join(dir,'inbox.json');
    writeFileSync(file,JSON.stringify({root:dir,runner:'from-file',detached:true}));
    const c=loadConfig('/repo',{VOXTALE_INBOX_RUNNER:'from-env'},file);
    expect(c.root).toBe(dir);expect(c.inbox).toBe(join(dir,'Inbox'));
    expect(c.runner).toBe('from-env');expect(c.detached).toBe(true);expect(c.mcpPort).toBe(7820);
  });
});

// Dry run: real files, a 2 s clip when ffmpeg is here, an echo runner. No MCP, no agent.
describe('dry run', () => {
  const setup=(over:Partial<Config>={})=>{
    const root=mkdtempSync(join(tmpdir(),'inbox-dry-'));
    const c:Config={...loadConfig('/repo',{},join(root,'none.json')),root,inbox:join(root,'Inbox'),osNotify:false,notifyHook:'',
      mcpPort:0,settleSeconds:10,groupSeconds:120,runner:'echo "edit $INBOX_SLUG" && test -f "$INBOX_PROMPT_FILE"',...over};
    let t=1_000_000;
    const notices:Notice[]=[];
    const inbox=new Inbox(c,{now:()=>t,notify:async n=>{notices.push(n);},ensureMcp:async()=>true,log:()=>{}});
    return {c,inbox,notices,advance:(ms:number)=>{t+=ms;},root};
  };
  const clip=(path:string)=>{
    const r=Bun.spawnSync(['ffmpeg','-v','error','-f','lavfi','-i','testsrc=size=160x90:rate=10:duration=2','-pix_fmt','yuv420p','-y',path]);
    if(r.exitCode!==0)writeFileSync(path,'x'.repeat(1000));
  };

  test('drop -> folder + draft brief; nothing runs; ready -> running -> done', async () => {
    const {c,inbox,notices,advance,root}=setup();
    mkdirSync(c.inbox,{recursive:true});
    clip(join(c.inbox,'Docs AI.mp4'));
    await inbox.tick();                                   // first sight: not settled yet
    expect(existsSync(join(c.inbox,'Docs AI.mp4'))).toBe(true);
    advance(11_000);await inbox.tick();
    const folders=readdirSync(root).filter(n=>/^\d{4}-/.test(n));
    expect(folders).toHaveLength(1);
    const dir=join(root,folders[0]!);
    expect(folders[0]).toMatch(/-docs-ai$/);
    expect(readdirSync(join(dir,'raw'))).toEqual(['Docs AI.mp4']);
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('draft');
    expect(notices.map(n=>n.event)).toEqual(['new']);

    // second file 60 s later joins the same video
    writeFileSync(join(c.inbox,'screen.mov'),'y'.repeat(500));
    advance(60_000);await inbox.tick();advance(11_000);await inbox.tick();
    expect(readdirSync(join(dir,'raw')).sort()).toEqual(['Docs AI.mp4','screen.mov']);

    advance(60_000);await inbox.tick();await inbox.idle();   // still draft: nothing runs
    expect(existsSync(join(dir,'.inbox','prompt.md'))).toBe(false);

    writeFileSync(join(dir,'brief.md'),DOCS_AI);
    await inbox.tick();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('running');
    await inbox.idle();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('done');
    expect(readFileSync(join(dir,'.inbox','runner.log'),'utf8')).toContain(`edit ${folders[0]}`);
    expect(readFileSync(join(dir,'.inbox','prompt.md'),'utf8')).toContain('raw/Docs AI.mp4, raw/screen.mov');
    expect(notices.map(n=>n.event)).toEqual(['new','done']);

    // a later drop starts a new video: the brief is no longer draft
    writeFileSync(join(c.inbox,'next.mp4'),'z'.repeat(500));
    await inbox.tick();advance(11_000);await inbox.tick();
    expect(readdirSync(root).filter(n=>/^\d{4}-/.test(n))).toHaveLength(2);
  });

  test('a still-growing raw/ file holds the run; a failing runner marks failed', async () => {
    const {c,inbox,notices,advance,root}=setup({runner:'exit 3'});
    const dir=join(root,'2026-12-05-take');
    mkdirSync(join(dir,'raw'),{recursive:true});
    writeFileSync(join(dir,'raw','cam.mp4'),'a'.repeat(100));
    writeFileSync(join(dir,'brief.md'),DOCS_AI);
    await inbox.tick();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('ready');
    advance(5_000);appendFileSync(join(dir,'raw','cam.mp4'),'more');await inbox.tick();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('ready');
    advance(11_000);await inbox.tick();await inbox.idle();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('failed');
    expect(notices.map(n=>n.event)).toEqual(['failed']);
    expect(c.detached).toBe(false);
  });

  test('detached runner: stays running until the agent writes done', async () => {
    const {inbox,notices,root}=setup({runner:'true',detached:true});
    const dir=join(root,'2026-12-05-take');
    mkdirSync(join(dir,'raw'),{recursive:true});
    writeFileSync(join(dir,'brief.md'),DOCS_AI);
    await inbox.tick();await inbox.idle();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('running');
    await inbox.tick();
    expect(notices).toEqual([]);
    writeFileSync(join(dir,'brief.md'),setStatus(DOCS_AI,'done'));
    await inbox.tick();await inbox.tick();
    expect(notices.map(n=>n.event)).toEqual(['done']);
  });

  test('restart mid-run (not detached) marks failed', async () => {
    const {inbox,notices,root}=setup();
    const dir=join(root,'2026-12-05-take');
    mkdirSync(join(dir,'raw'),{recursive:true});
    writeFileSync(join(dir,'brief.md'),setStatus(DOCS_AI,'running'));
    await inbox.tick();
    expect(parseStatus(readFileSync(join(dir,'brief.md'),'utf8'))).toBe('failed');
    expect(notices.map(n=>n.event)).toEqual(['failed']);
  });
});
