// Steady punch-ins: every zoom on a clip frames one anchor, nothing moves the
// crop while a zoom holds, the way back lands on the exact wide frame, and
// zooms come about one per 25 s at normal pace (fewer if the agent asks for more).
import {afterAll,describe,expect,test} from 'bun:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {WIDE,ZOOM_EVERY,ZOOM_MIN_GAP,clipRefSchema,presetKnobs,zoomAt,zoomKeysBetween,type ZoomItem} from '@voxtale/editdoc';

import {buildCut,checkCut,styleOf,type Job,type JobClip} from '../src/video/editor/agent/cut';
import type {FrameHost} from '../src/video/editor/agent/frames';
import {jobTools,newWorkspace} from '../src/video/editor/agent/session';
import {isJumpCut,jumpCuts,onCanvas,settleZooms} from '../src/video/zoom';

// 160 words, one every half second; ten to a sentence.
const words=Array.from({length:160},(_,i)=>({id:i,text:i%10===9?`w${i}.`:`w${i}`,start:1+i*0.5,end:1.4+i*0.5}));
const ref=clipRefSchema.parse({id:'c1',hash:'a'.repeat(64),name:'c1.mov',kind:'video',role:'a-roll',roleSource:'creator',duration:90,fps:{num:30,den:1},width:1920,height:1080,hasAudio:true});
const job=():Job=>({id:'j',name:'Z',clips:[{ref,words}] as JobClip[],style:styleOf(undefined)});
const SEGS=Array.from({length:16},(_,k)=>({clip:'c1',from:k*10,to:k*10+9}));
// The speaker sways between takes, and one detection is far off.
const eyesAt=(_c:string,t:number)=>Math.round(t*10)%17===0?{x:0.97,y:0.92}:{x:0.4+0.04*Math.sin(t),y:0.35+0.02*Math.cos(t)};
const keyLine=(zs:ZoomItem[])=>zs.filter(z=>/key line/.test(z.reason??''));

describe('one anchor per clip',()=>{
  // Lines far apart, two of them spanning a cut between sentences.
  const spans=[{clip:'c1',from:5,to:14,why:'hook'},{clip:'c1',from:60,to:66,why:'thesis'},{clip:'c1',from:118,to:125,why:'turn'}];
  const doc=buildCut(job(),SEGS,{zooms:spans,eyesAt});
  const zs=keyLine(doc.tracks.zoom);

  test('every punch-in frames the same point, wherever the eyes were at its cut',()=>{
    expect(zs).toHaveLength(3);
    for(const z of zs){expect(z.x).toBe(zs[0]!.x);expect(z.y).toBe(zs[0]!.y);expect(z.panTo).toBeUndefined();}
    // The median, not the stray detection.
    expect(zs[0]!.x).toBeGreaterThan(0.33);expect(zs[0]!.x).toBeLessThan(0.47);
  });
  test('a line across a cut is one zoom, not one per piece',()=>{
    const hook=zs.find(z=>/hook/.test(z.reason??''))!;
    expect(doc.tracks['a-roll'].filter(i=>i.start<hook.end&&i.end>hook.start).length).toBeGreaterThan(1);
    expect(zs.filter(z=>/hook/.test(z.reason??''))).toHaveLength(1);
  });
  test('no jitter: the crop holds still through a zoom and lands back on the exact wide frame',()=>{
    const z=zs[1]!,end=doc.tracks['a-roll'].at(-1)!.end;
    const held=Array.from({length:30},(_,k)=>zoomAt(doc.tracks.zoom,z.start+z.easeIn+(z.end-z.start-z.easeIn)*(k+0.5)/30));
    for(const s of held)expect(s).toEqual(held[0]!);
    expect(zoomAt(doc.tracks.zoom,z.end+0.01)).toEqual(WIDE);
    // The renderer's keys agree: inside the zoom, every position key is the same.
    const keys=zoomKeysBetween(doc.tracks.zoom,0,end,{width:1920,height:1080}).filter(k=>k.property==='position.x'&&k.time>z.start+1e-3&&k.time<z.end-1e-3);
    expect(new Set(keys.map(k=>k.value)).size).toBeLessThanOrEqual(1);
  });
});

describe('fewer zooms by default',()=>{
  test('the pace sets one zoom per 25 s at normal, fewer calm, more tight',()=>{
    const s=styleOf(undefined).pace;
    expect(s.zoomFrequency).toBe('low');
    expect(ZOOM_EVERY[presetKnobs(s,'normal').zooms]).toBe(25);
    expect(ZOOM_EVERY[presetKnobs(s,'calm').zooms]).toBeGreaterThanOrEqual(25);
    expect(ZOOM_EVERY[presetKnobs(s,'tight').zooms]).toBe(15);
    expect(ZOOM_MIN_GAP.low).toBe(8);
  });
  test('code punches jump cuts at most once per 25 s',()=>{
    // A trimmed word between every sentence: a jump cut at each join.
    const segs=Array.from({length:16},(_,k)=>({clip:'c1',from:k*10,to:k*10+8}));
    const zs=buildCut(job(),segs,{eyesAt}).tracks.zoom.filter(z=>z.owner==='agent');
    expect(zs.length).toBeGreaterThan(0);
    for(let k=1;k<zs.length;k++)expect(zs[k]!.start-zs[k-1]!.start).toBeGreaterThanOrEqual(25-1e-6);
  });
  test('an agent zoom too soon after the last is dropped',()=>{
    const z=(id:string,start:number,end:number):ZoomItem=>({id,start,end,owner:'agent',stage:'zoom',status:'applied',reason:'punch-in on a key line: x',scale:1.12,x:0.4,y:0.35,target:'face',easeIn:0,easeOut:0});
    const {zooms,dropped}=settleZooms([z('a',0,3),z('b',3,5),z('c',9,11),z('d',14,16)],()=>8);
    expect(zooms.map(x=>[x.id,x.start,x.end])).toEqual([['a',0,5],['d',14,16]]);
    expect(dropped.map(x=>x.id)).toEqual(['c']);
  });
});

describe('set_frame crops',()=>{
  test('the anchor sits where the 9:16 crop shows the face',()=>{
    const canvas={width:1080,height:1920};
    expect(onCanvas({x:0.4,y:0.35},{width:1920,height:1080,reframe:{}},canvas)).toEqual({x:0.5,y:0.35});
    // A middle crop keeps a third of the width: 0.4 of the source is 0.5-0.1/0.316 on screen.
    expect(onCanvas({x:0.4,y:0.35},{width:1920,height:1080},canvas).x).toBeCloseTo(0.5-0.1/(1080/1920/(1920/1080)),3);
    expect(onCanvas({x:0.4,y:0.35},{width:1920,height:1080},{width:1920,height:1080})).toEqual({x:0.4,y:0.35});
  });
});

describe('set_zooms pushes back',()=>{
  const dirs:string[]=[];
  afterAll(async()=>{for(const d of dirs)await rm(d,{recursive:true,force:true});});
  const host:FrameHost={filmstrip:async()=>new Uint8Array(),frames:async()=>[],joins:async()=>new Uint8Array(),graphic:async()=>({ok:false,report:''})};
  test('too many zooms for the cut gets a warning; one too close is named as left out',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'zoom-'));dirs.push(dir);
    const ws=newWorkspace({dir,job:job(),frames:host,graphics:false});
    const tools=jobTools(ws);
    const call=async(name:string,args:unknown)=>(await tools.find(t=>t.name===name)!.run(args as never)).text;
    await call('set_cut',{segments:SEGS});
    // A zoom on every other sentence, as the cut this was fixed for had.
    const text=await call('set_zooms',{spans:Array.from({length:8},(_,k)=>({clip:'c1',from:k*20+2,to:k*20+6,why:`line ${k}`}))});
    expect(text).toMatch(/warning: \d+ zooms in \d+s is too many/);
    const few=await call('set_zooms',{spans:[{clip:'c1',from:2,to:6,why:'a'},{clip:'c1',from:12,to:16,why:'b'},{clip:'c1',from:80,to:86,why:'c'}]});
    expect(few).toContain('left out');
    expect(few).toContain(': b');
    expect(few).not.toContain('warning');
  });
});

describe('zooms hide jump cuts',()=>{
  // A trimmed word between every sentence: each join is a jump cut inside one shot.
  const JUMPS=Array.from({length:16},(_,k)=>({clip:'c1',from:k*10,to:k*10+8}));
  test('a jump cut is two pieces of one clip back to back with source skipped, the speaker barely moved',()=>{
    const doc=buildCut(job(),JUMPS,{});
    const [a,b]=doc.tracks['a-roll'];
    expect(isJumpCut(a,b)).toBe(true);
    expect(isJumpCut(a,b,()=>({x:0.4,y:0.35}))).toBe(true);
    // The speaker moved across the frame: a different picture, not a jump.
    expect(isJumpCut(a,b,(_c,t)=>t<a!.out?{x:0.3,y:0.35}:{x:0.6,y:0.35})).toBe(false);
    expect(jumpCuts(doc)).toHaveLength(15);
    expect(jumpCuts(buildCut(job(),SEGS,{}))).toHaveLength(0);
  });
  test('a key line that starts just after a jump cut starts its zoom on the cut',()=>{
    // Words 22-26: about a second after the third piece starts.
    const spans=[{clip:'c1',from:22,to:26,why:'thesis'}];
    const jumped=buildCut(job(),JUMPS,{zooms:spans});
    const z=keyLine(jumped.tracks.zoom)[0]!;
    expect(jumpCuts(jumped).some(j=>Math.abs(j-z.start)<1e-3)).toBe(true);
    // The same line with no jump cut before it zooms on the line, not a second early.
    const clean=buildCut(job(),SEGS,{zooms:spans});
    const y=keyLine(clean.tracks.zoom)[0]!,piece=clean.tracks['a-roll'].find(i=>i.start<=y.start&&y.start<i.end)!;
    expect(y.start-piece.start).toBeGreaterThan(0.6);
  });
  test('set_zooms marks which zooms hide a jump cut, lists the ones still wide, and asks to drop mid-line zooms first',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'zoom-jump-'));
    try {
      const host:FrameHost={filmstrip:async()=>new Uint8Array(),frames:async()=>[],joins:async()=>new Uint8Array(),graphic:async()=>({ok:false,report:''})};
      const ws=newWorkspace({dir,job:job(),frames:host,graphics:false});
      const tools=jobTools(ws);
      const call=async(name:string,args:unknown)=>(await tools.find(t=>t.name===name)!.run(args as never)).text;
      await call('set_cut',{segments:JUMPS});
      // Two lines on a jump cut, three landing mid-line: five zooms where the budget is about three.
      const text=await call('set_zooms',{spans:[
        {clip:'c1',from:2,to:5,why:'hook'},{clip:'c1',from:35,to:37,why:'mid one'},{clip:'c1',from:62,to:65,why:'thesis'},
        {clip:'c1',from:95,to:97,why:'mid two'},{clip:'c1',from:125,to:127,why:'mid three'}]});
      expect(text).toMatch(/thesis \(starts on a jump cut and hides it\)/);
      expect(text).toMatch(/mid one \(starts mid-line\)/);
      // Over budget: the jump cuts still wide are not a to-do list.
      expect(text).toMatch(/\d+ jump cuts inside one shot still wide: the zoom budget is used, so leave them \(fine\)/);
      expect(text).toMatch(/warning: 5 zooms in \d+s is too many\. At normal pace aim for about one per 25s/);
      expect(text).toContain('drop the mid-line ones first');
      expect(text).not.toContain('zooms low');
    } finally {await rm(dir,{recursive:true,force:true});}
  });
  const host:FrameHost={filmstrip:async()=>new Uint8Array(),frames:async()=>[],joins:async()=>new Uint8Array(),graphic:async()=>({ok:false,report:''})};
  const zoomsOn=async(j:Job,segments:unknown,spans:unknown)=>{
    const dir=await mkdtemp(join(tmpdir(),'zoom-budget-'));
    try {
      const tools=jobTools(newWorkspace({dir,job:j,frames:host,graphics:false}));
      const call=async(name:string,args:unknown)=>(await tools.find(t=>t.name===name)!.run(args as never)).text;
      await call('set_cut',{segments});
      return await call('set_zooms',{spans});
    } finally {await rm(dir,{recursive:true,force:true});}
  };
  test('the jump cuts still wide are optional, capped to what the budget has room for, spread out',async()=>{
    const text=await zoomsOn(job(),JUMPS,[{clip:'c1',from:2,to:5,why:'hook'}]);
    // About 70 s of cut: a budget of three, one used; the two picks sit far from the zoom and each other.
    expect(text).toContain('optional: 14 jump cuts inside one shot still wide; the zoom budget could cover 2 more, best spread: 36.3s, 68.0s.');
    expect(text).toContain('a jump cut left wide is fine');
  });
  test('a short (tall, a minute or less) is judged at tight pace: one zoom per 15 s, not 25',async()=>{
    const tall=():Job=>({...job(),clips:[{ref:{...ref,width:1080,height:1920},words}] as JobClip[]});
    const spans=[{clip:'c1',from:2,to:5,why:'hook'},{clip:'c1',from:32,to:35,why:'thesis'}];
    // About 27 s of cut: one zoom by the normal budget, two by a short's.
    const wide=await zoomsOn(job(),JUMPS.slice(0,6),spans);
    expect(wide).toMatch(/warning: 2 zooms in \d+s is too many\. At normal pace aim for about one per 25s/);
    const short=await zoomsOn(tall(),JUMPS.slice(0,6),spans);
    expect(short).not.toContain('warning');
    const crowded=await zoomsOn(tall(),JUMPS.slice(0,13),[0,1,2,3,4].map(k=>({clip:'c1',from:k*30+2,to:k*30+5,why:`line ${k}`})));
    expect(crowded).toMatch(/At short \(tall, 60s or less\): tight pace aim for about one per 15s/);
  });
});

describe('cuts/min counts picture changes',()=>{
  test('joins inside one take (retakes, pauses) do not count toward the style\'s cuts/min; zooms do',()=>{
    const JUMPS=Array.from({length:16},(_,k)=>({clip:'c1',from:k*10,to:k*10+8}));
    const plain=checkCut(job(),buildCut(job(),JUMPS,{}),JUMPS as never).metrics;
    expect(plain.joinsPerMinute).toBeGreaterThan(10);
    // Only the code's own push on the hook changes the picture.
    expect(plain.cutsPerMinute).toBeLessThan((plain.joinsPerMinute as number)/4);
    const zoomed=buildCut(job(),JUMPS,{zooms:[{clip:'c1',from:2,to:5,why:'hook'},{clip:'c1',from:62,to:65,why:'thesis'}]});
    const m=checkCut(job(),zoomed,JUMPS as never).metrics;
    // One clip, no footage or graphics: each zoom is one change of picture.
    expect(m.cutsPerMinute).toBe(+(zoomed.tracks.zoom.length/((m.seconds as number)/60)).toFixed(1));
    expect(keyLine(zoomed.tracks.zoom)).toHaveLength(2);
  });
});
