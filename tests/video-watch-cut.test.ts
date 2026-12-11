// watch_cut: frames of the output timeline, layers stacked as the render
// stacks them. Plan by code; one real ffmpeg sheet.
import {afterAll,beforeAll,describe,expect,test} from 'bun:test';
import {existsSync} from 'node:fs';
import {mkdtemp,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {clipRefSchema,pipBox} from '@voxtale/editdoc';
import {ffmpeg,localFrames} from '@voxtale/frames';

import {buildCut,styleOf,type Job,type JobClip} from '../src/video/editor/agent/cut';
import {drawPreview,outlineFilter,previewShots,previewTimes,withGraphicTimes,PREVIEW_MAX} from '../src/video/editor/agent/preview';
import {afterFinishText,editorTools,isWatched,type Workspace} from '../src/video/editor/agent/tools';
import {FFMPEG_FULL_DIRS} from '../src/video/ffmpeg-path';

// Text is drawn with libass: Homebrew's ffmpeg-full, or an ffmpeg named in the env.
const hasAss=FFMPEG_FULL_DIRS.some(d=>existsSync(join(d,'ffmpeg')))||!!process.env.VOXTALE_EDITOR_FFMPEG||!!process.env.SUPERTALE_FFMPEG;

const words='one two three four five six seven eight nine ten eleven twelve'.split(' ').map((text,i)=>({id:i,text,start:1+i*0.6,end:1.4+i*0.6}));
const hash=(c:string)=>c.repeat(64);
const W=640,H=360;
const speaker:JobClip={ref:clipRefSchema.parse({id:'c1',hash:hash('a'),name:'c1.mov',kind:'video',role:'a-roll',roleSource:'index',duration:10,width:W,height:H,hasAudio:true}),words};
const screen:JobClip={ref:clipRefSchema.parse({id:'s1',hash:hash('b'),name:'s1.mov',kind:'video',role:'screen',roleSource:'index',duration:10,width:W,height:H,hasAudio:false}),words:[]};
const job:Job={id:'j',name:'J',clips:[speaker,screen],style:styleOf(undefined)};
const segs=[{clip:'c1',from:0,to:11}];
const cut=()=>buildCut(job,segs,{broll:[{id:'x',broll:'s1',clip:'c1',word:5,seconds:3,in:1,speed:2,pip:'top-left',reason:'r'}]});
const hashOf=(id:string)=>job.clips.find(c=>c.ref.id===id)?.ref.hash;

describe('watch_cut plan',()=>{
  test('times sit mid-slice and stop at the cap',()=>{
    expect(previewTimes(0,8,4)).toEqual([1,3,5,7]);
    expect(previewTimes(0,60,99)).toHaveLength(PREVIEW_MAX);
  });
  test('each frame stacks what the render stacks: speaker, footage at its speed, corner speaker',()=>{
    const doc=cut(),b=doc.tracks['b-roll'][0]!;
    const [before,during]=previewShots(doc,[b.start-0.5,b.start+1],hashOf,()=>undefined);
    expect(before!.layers.map(l=>l.clip)).toEqual([hash('a')]);
    expect(before!.notes).toEqual(['speaker']);
    expect(during!.layers.map(l=>l.clip)).toEqual([hash('a'),hash('b'),hash('a')]);
    // One second in at 2x is two source seconds on.
    expect(during!.layers[1]!.t).toBeCloseTo(b.in+2,3);
    expect(during!.layers[2]!.box).toEqual(pipBox(doc.canvas,'top-left'));
    expect(during!.layers[2]!.t).toBeCloseTo(during!.layers[0]!.t,6);
    expect(during!.notes.join(' ')).toContain('2x');
  });
  test('each graphic shows its box, so text running into it shows',()=>{
    const d=cut(),box={x:0.69,y:0.13,w:0.28,h:0.54};
    const doc={...d,tracks:{...d.tracks,graphics:[{id:'g1',assetId:'g-list',assetRevision:0,start:1,end:4,owner:'agent' as const,status:'applied' as const,placement:'full' as const}]}} as typeof d;
    const [shot]=previewShots(doc,[2],hashOf,()=>undefined,undefined,false,id=>id==='g-list'?box:undefined);
    expect(shot!.outlines).toEqual([{id:'g-list',box}]);
    expect(shot!.notes.join(' ')).toContain('graphic g-list (full, not drawn, box outlined x 0.69-0.97 y 0.13-0.67)');
    // A full card measured as covering the frame has nothing to outline.
    expect(previewShots(doc,[2],hashOf,()=>undefined,undefined,false,()=>null)[0]!.outlines).toBeUndefined();
    expect(outlineFilter([{box}],640,360)).toBe('drawbox=x=442:y=47:w=179:h=194:color=yellow@0.85:t=2');
  });
  test('every graphic in the stretch gets a frame once it is drawn',()=>{
    const d=cut(),g=(id:string,start:number,end:number)=>({id:`g-${id}`,assetId:id,assetRevision:0,start,end,owner:'agent' as const,status:'applied' as const,placement:'full' as const});
    // Dec 11: spread frames missed short boards, or caught them before their parts landed.
    const doc={...d,tracks:{...d.tracks,graphics:[g('board',2.2,4.6),g('late',6.1,6.9)]}} as typeof d;
    const t=withGraphicTimes(doc,previewTimes(0,8,4),0,8,id=>id==='board'?2:undefined);
    expect(t).toHaveLength(4);
    expect(t).toContain(4.2);
    // A graphic shorter than its settle time is looked at before it leaves.
    expect(t.some(x=>x>=6.1&&x<6.9)).toBe(true);
    // One already caught fully drawn keeps the spread frames.
    expect(withGraphicTimes(doc,[1,3,4.3,6.7],0,8,id=>id==='board'?2:undefined)).toEqual([1,3,4.3,6.7]);
  });
  test('after finish, a watched fix keeps finish; an unwatched one names what to watch',()=>{
    const ws={edits:5,watchedAt:5,unseen:[],finished:{summary:'s',problems:[],edits:5}} as never as Workspace;
    expect(afterFinishText(ws)).toBe('');
    Object.assign(ws,{edits:6,unseen:[[2,4.5]]});
    expect(afterFinishText(ws)).toContain('2.0-4.5s');
    expect(afterFinishText(ws)).toContain('finish stands');
    ws.unseen=[];
    expect(afterFinishText(ws)).toMatch(/^Changed since finish and watched: finish stands/);
  });
  test('a gap in the cut is named',()=>{
    const doc=cut(),end=Math.max(...doc.tracks['a-roll'].map(i=>i.end));
    expect(previewShots(doc,[end+5],hashOf,()=>undefined)[0]!.notes[0]).toContain('NO SPEAKER');
  });
});

describe('watch_cut sheet (ffmpeg)',()=>{
  let dir='';
  const ff=ffmpeg();
  const sources:Record<string,string>={};
  beforeAll(async()=>{
    dir=await mkdtemp(join(tmpdir(),'watch-cut-'));
    sources[hash('a')]=join(dir,'a.mp4');
    sources[hash('b')]=join(dir,'b.mp4');
    // Speaker: black. Footage: white.
    await ff(['-f','lavfi','-i',`color=c=black:s=${W}x${H}:r=30:d=10`,'-f','lavfi','-i','sine=f=440:r=48000:d=10','-c:v','libx264','-pix_fmt','yuv420p','-c:a','aac','-shortest',sources[hash('a')]!]);
    await ff(['-f','lavfi','-i',`color=c=white:s=${W}x${H}:r=30:d=10`,'-c:v','libx264','-pix_fmt','yuv420p',sources[hash('b')]!]);
  },60_000);
  afterAll(async()=>{await rm(dir,{recursive:true,force:true});});

  const grey=async(jpg:Uint8Array)=>{
    const p=Bun.spawn(['ffmpeg','-v','error','-i','pipe:0','-f','rawvideo','-pix_fmt','gray','-'],{stdin:'pipe',stdout:'pipe'});
    p.stdin.write(jpg);p.stdin.end();
    const probe=Bun.spawn(['ffprobe','-v','error','-show_entries','stream=width,height','-of','csv=p=0','pipe:0'],{stdin:'pipe',stdout:'pipe'});
    probe.stdin.write(jpg);probe.stdin.end();
    const [w,h]=(await new Response(probe.stdout).text()).trim().split(',').map(Number);
    return {px:new Uint8Array(await new Response(p.stdout).arrayBuffer()),w:w!,h:h!};
  };

  test('the sheet shows the speaker, then the footage with the speaker in its corner',async()=>{
    const doc=cut(),b=doc.tracks['b-roll'][0]!;
    const shots=previewShots(doc,[b.start-0.5,b.start+1],hashOf,()=>undefined);
    const sheet=await drawPreview({shots,canvas:doc.canvas,frames:localFrames({sources,dir:join(dir,'frames')}),dir:join(dir,'preview'),ff});
    const {px,w,h}=await grey(sheet);
    const cell=(w-4)/2;
    const at=(x:number,y:number)=>px[Math.round(y)*w+Math.round(x)]!;
    // Left cell: the speaker (black). Right cell: footage (white) with the speaker (black) top-left.
    expect(at(cell/2,h/2)).toBeLessThan(40);
    expect(at(cell+4+cell*0.7,h*0.7)).toBeGreaterThan(215);
    const k=cell/doc.canvas.width,box=pipBox(doc.canvas,'top-left');
    expect(at(cell+4+(box.x+box.width/2)*k,(box.y+box.height/2)*k)).toBeLessThan(40);
  },60_000);

  test('text behind the speaker: the cut-out speaker goes back over the graphic',async()=>{
    const webm=join(dir,'g.webm');
    await ff(['-f','lavfi','-i',`color=c=white:s=${W}x${H}:r=30:d=1`,'-c:v','libvpx-vp9','-pix_fmt','yuva420p',webm]);
    const shot={t:1,layers:[{clip:hash('a'),t:1,fit:'cover' as const}],graphics:[{webm,t:0.5,behind:true}],notes:[] as string[]};
    // Mask: the left half of the still is the speaker.
    const cutout=async(still:string,out:string)=>{await ff(['-i',still,'-vf','geq=lum=if(lt(X\\,W/2)\\,255\\,0),format=gray',out]);return true;};
    const sheet=await drawPreview({shots:[shot],canvas:{width:W,height:H},frames:localFrames({sources,dir:join(dir,'frames2')}),dir:join(dir,'preview2'),ff,cutout});
    const {px,w,h}=await grey(sheet);
    const at=(x:number,y:number)=>px[Math.round(y)*w+Math.round(x)]!;
    expect(at(w*0.25,h/2)).toBeLessThan(40);
    expect(at(w*0.75,h/2)).toBeGreaterThan(215);
    expect(shot.notes).toContain('speaker cut out over the graphic');
  },60_000);

  test('a graphic seeked between two of its frames is still drawn',async()=>{
    // Dec 11: a seek off the graphic's 30 fps grid started it a hair after 0,
    // overlay emitted the bare frame first, and every graphic went missing.
    const webm=join(dir,'g30.webm');
    await ff(['-f','lavfi','-i',`color=c=white:s=${W}x${H}:r=30:d=4`,'-c:v','libvpx-vp9','-pix_fmt','yuva420p',webm]);
    const shot={t:1,layers:[{clip:hash('a'),t:1,fit:'cover' as const}],graphics:[{webm,t:2.16}],notes:[] as string[]};
    const sheet=await drawPreview({shots:[shot],canvas:{width:W,height:H},frames:localFrames({sources,dir:join(dir,'frames4')}),dir:join(dir,'preview4'),ff});
    const {px,w,h}=await grey(sheet);
    expect(px[Math.round(h/2)*w+Math.round(w/2)]!).toBeGreaterThan(215);
  },60_000);

  test('a placed logo is drawn in the still at its corner, its see-through kept',async()=>{
    // Logo: 80x40 PNG, white left half, see-through right half.
    const png=join(dir,'logo.png');
    await ff(['-f','lavfi','-i','color=c=white@1:s=80x40,format=rgba,geq=r=255:g=255:b=255:a=if(lt(X\\,W/2)\\,255\\,0)','-frames:v','1',png]);
    const doc=cut();
    doc.clips.push(clipRefSchema.parse({id:'brand-logo',hash:hash('c'),name:'logo.png',kind:'image',role:'logo',roleSource:'creator',duration:3600,width:80,height:40,hasAudio:false}));
    doc.logos=[{id:'logo-1',clipId:'brand-logo',start:0,end:2,owner:'agent',x:0.5,y:0.1,w:0.25,opacity:1}];
    const [shot,after]=previewShots(doc,[1,3],hashOf,()=>undefined,id=>id==='brand-logo'?png:undefined);
    expect(shot!.logos).toEqual([{file:png,x:0.5,y:0.1,w:0.25,opacity:1}]);
    expect(shot!.notes).toContain('logo logo-1');
    expect(after!.logos).toBeUndefined();
    expect(previewShots(doc,[1],hashOf,()=>undefined)[0]!.notes).toContain('logo logo-1 (not drawn)');
    const sheet=await drawPreview({shots:[shot!],canvas:doc.canvas,frames:localFrames({sources,dir:join(dir,'frames3')}),dir:join(dir,'preview3'),ff});
    const {px,w,h}=await grey(sheet);
    const at=(x:number,y:number)=>px[Math.round(y)*w+Math.round(x)]!;
    // Logo box: x 0.5-0.75, y 0.1 to 0.1+0.125*16/9 of the frame. Left half white, right half shows the black speaker.
    const y=h*(0.1+0.125*w/h/2);
    expect(at(w*0.56,y)).toBeGreaterThan(215);
    expect(at(w*0.69,y)).toBeLessThan(40);
    expect(at(w*0.3,h/2)).toBeLessThan(40);
  },60_000);

  test('finish sends an unwatched cut back once; a full watch clears it',async()=>{
    const ws:Workspace={dir:join(dir,'ws'),job,segments:[],placements:[],captions:[],zooms:[],broll:[],text:[],chapters:[],graphics:{},graphicsEnabled:false,
      frames:localFrames({sources,dir:join(dir,'frames2')})};
    await Bun.write(join(ws.dir,'.keep'),'');
    const tool=(name:string)=>editorTools(ws).find(t=>t.name===name)!;
    await tool('set_cut').run({segments:segs});
    expect((await tool('finish').run({summary:'A summary long enough to pass.'})).isError).toBe(true);
    const seen=await tool('watch_cut').run({});
    expect(seen.images).toHaveLength(1);
    expect(seen.text).toContain('speaker');
    expect((await tool('finish').run({summary:'A summary long enough to pass.'})).isError).toBeFalsy();
    expect(ws.finished).toBeDefined();
  },60_000);

  test('after a full watch, finish takes a watch of just the stretch that changed',async()=>{
    const ws:Workspace={dir:join(dir,'ws-part'),job,segments:[],placements:[],captions:[],zooms:[],broll:[],text:[],chapters:[],graphics:{},graphicsEnabled:false,
      frames:localFrames({sources,dir:join(dir,'frames-part')})};
    await Bun.write(join(ws.dir,'.keep'),'');
    const tool=(name:string)=>editorTools(ws).find(t=>t.name===name)!;
    await tool('set_cut').run({segments:segs});
    await tool('watch_cut').run({});
    expect(isWatched(ws)).toBe(true);
    await tool('set_zooms').run({spans:[{clip:'c1',from:8,to:10,why:'the close'}]});
    const z=ws.doc!.tracks.zoom.find(x=>x.owner==='agent')!;
    expect(isWatched(ws)).toBe(false);
    expect(ws.unseen).toEqual([[expect.closeTo(z.start,1),expect.closeTo(z.end,1)]]);
    // A watch somewhere else leaves the change unseen; one over it clears it.
    await tool('watch_cut').run({start:0,end:Math.max(0.5,z.start-0.5)});
    expect(isWatched(ws)).toBe(false);
    await tool('watch_cut').run({start:Math.max(0,z.start-0.2),end:z.end+0.2,frames:2});
    expect(ws.unseen).toEqual([]);
    expect((await tool('finish').run({summary:'A summary long enough to pass.'})).isError).toBeFalsy();
  },60_000);

  test('finish names the changed stretches it has not seen',async()=>{
    const ws:Workspace={dir:join(dir,'ws-names'),job,segments:[],placements:[],captions:[],zooms:[],broll:[],text:[],chapters:[],graphics:{},graphicsEnabled:false,
      frames:localFrames({sources,dir:join(dir,'frames-names')})};
    await Bun.write(join(ws.dir,'.keep'),'');
    const tool=(name:string)=>editorTools(ws).find(t=>t.name===name)!;
    await tool('set_cut').run({segments:segs});
    await tool('watch_cut').run({});
    await tool('set_zooms').run({spans:[{clip:'c1',from:8,to:10,why:'the close'}]});
    const r=await tool('finish').run({summary:'A summary long enough to pass.'});
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/Not watched since these changed: \d+\.\d-\d+\.\ds/);
  },60_000);

  const textWs=async(name:string)=>{
    const ws:Workspace={dir:join(dir,name),job,segments:[],placements:[],captions:[],zooms:[],broll:[],text:[],chapters:[],graphics:{},graphicsEnabled:false,
      frames:localFrames({sources,dir:join(dir,`frames-${name}`)})};
    await Bun.write(join(ws.dir,'.keep'),'');
    const run=async(tool:string,args:unknown)=>{
      const r=await editorTools(ws).find(t=>t.name===tool)!.run(args as never);
      if(r.isError)throw new Error(r.text);
      return r;
    };
    return {ws,run};
  };
  // Bright pixels in a still: the speaker is black, so caption letters are the bright ones.
  const bright=async(file:string)=>{const {px}=await grey(await Bun.file(file).bytes());return px.filter(v=>v>180).length;};

  test.skipIf(!hasAss)('captions set before the first watch are drawn in the full watch',async()=>{
    const {ws,run}=await textWs('caps-first');
    await run('set_cut',{segments:segs});
    await run('set_captions',{spans:[{clip:'c1',from:0,to:11}]});
    const r=await run('watch_cut',{});
    expect(r.text).toContain('caption "');
    expect(r.text).not.toContain('not drawn');
    const cap=ws.doc!.tracks.captions[0]!;
    const dir2=join(ws.dir,'preview',String(ws.edits));
    // The frames mid-caption: drawn ones carry letters, the bare ones under them do not.
    const k=r.text.split('\n').slice(1).findIndex(l=>l.includes('caption "'));
    expect(k).toBeGreaterThanOrEqual(0);
    expect(await bright(join(dir2,`shot-${k}.jpg`))).toBe(0);
    expect(await bright(join(dir2,`text-${k}.jpg`))).toBeGreaterThan(50);
    expect(cap.end).toBeGreaterThan(cap.start);
    // Seen drawn: nothing new for changed:true.
    expect((await run('watch_cut',{changed:true})).text).toContain('Nothing on screen changed');
  },60_000);

  test.skipIf(!hasAss)('a caption change after a full watch shows in changed:true, drawn',async()=>{
    const {run}=await textWs('caps-change');
    await run('set_cut',{segments:segs});
    await run('set_captions',{spans:[{clip:'c1',from:0,to:11}]});
    await run('watch_cut',{});
    await run('set_captions',{spans:[{clip:'c1',from:0,to:11}],look:'boxed'});
    const look=await run('watch_cut',{changed:true});
    expect(look.text).toContain('caption look changed');
    expect(look.text).toContain('text drawn');
    expect(look.text).not.toContain('text not drawn');
    expect(look.images).toHaveLength(1);
    // Removed: the bare frame is a change too.
    await run('set_captions',{spans:[]});
    expect((await run('watch_cut',{changed:true})).text).toContain('caption removed');
    // Watched bare, then put back: the lines are new again.
    await run('watch_cut',{});
    await run('set_captions',{spans:[{clip:'c1',from:0,to:11}]});
    const back=await run('watch_cut',{changed:true});
    expect(back.text).toMatch(/1 changed moment.*\n1\. [\d.]+s: caption "/);
    // A look switched then watched in full: drawn there, so changed:true has nothing left.
    await run('set_captions',{spans:[{clip:'c1',from:0,to:11}],look:'karaoke'});
    const full=await run('watch_cut',{});
    expect(full.text).toContain('caption "');
    expect(full.text).not.toContain('not drawn');
    expect((await run('watch_cut',{changed:true})).text).toContain('Nothing on screen changed');
  },60_000);
});
