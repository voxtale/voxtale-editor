// Editing pace (EditDoc v11, set_pace): the default cuts as before, calm cuts
// less and tight more, a section's pace holds only over its words, and the
// pace lives in project.json and edit.json, so it survives versions.
import {afterAll,describe,expect,test} from 'bun:test';
import {createHash} from 'node:crypto';
import {existsSync} from 'node:fs';
import {mkdir,mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {clipRefSchema,EDITDOC_VERSION,paceAt,paceIsDefault,paceSchema,parseEditDoc,presetKnobs,projectPace,type Pace} from '@voxtale/editdoc';
import {buildCut,checkCut,styleOf,type Job,type Segment} from '../src/video/editor/agent/cut';
import type {FrameHost} from '../src/video/editor/agent/frames';
import {jobTools,newWorkspace} from '../src/video/editor/agent/session';
import {wordsInCut} from '../src/video/editor/agent/pace-tools';
import {keepProject,loadProject,projectAt} from '../src/video/editor/local-mcp/project';
import {changedMoments} from '../src/video/editor/agent/changes';
import {newVersion,restoreVersion} from '../src/video/editor/local-mcp/versions';

const ref=(id:string)=>clipRefSchema.parse({id,hash:createHash('sha256').update(id).digest('hex'),name:`${id}.mov`,kind:'video',role:'a-roll',roleSource:'creator',
  duration:60,fps:{num:30,den:1},width:1920,height:1080,hasAudio:true});
// 40 words of 0.3 s; the pause after word i cycles through short and long ones.
const GAPS=[0.05,0.3,0.6,1.0,0.1,0.45,1.6,0.05,0.2,0.8];
let t=1;
const words=Array.from({length:40},(_,id)=>{const w={id,text:id%5===4?`w${id}.`:`w${id}`,start:+t.toFixed(3),end:+(t+0.3).toFixed(3)};t=w.end+GAPS[id%GAPS.length]!;return w;});
const job=(pace?:Pace):Job=>({id:'j',name:'P',clips:[{ref:ref('c1'),words}],style:styleOf(undefined),...(pace?{pace}:{})});
const SEGS:Segment[]=[{clip:'c1',from:0,to:19},{clip:'c1',from:20,to:39,pace:'slow'}];
const WHOLE:Segment[]=[{clip:'c1',from:0,to:39}];
const r=(n:number)=>Math.round(n*1000)/1000;
const arollOf=(j:Job,s=SEGS)=>buildCut(j,s).tracks['a-roll'].map(i=>[r(i.in),r(i.out),r(i.start),r(i.end)]);
const pace=(p:Partial<Pace>)=>paceSchema.parse(p);

// Recorded from the editor before pace existed (2f6a7e6): the default must cut exactly this.
const GOLDEN_AROLL=[[0.9,3.3,0,2.4],[4.067,5.767,2.4,4.1],[7.1,8.5,4.1,5.5],[9.067,11.467,5.5,7.9],[12.2,13.9,7.9,9.6],[15.267,16.667,9.6,11],[17.2,22.133,11,15.933],[23.4,30.3,15.933,22.833],[31.533,33.033,22.833,24.333]];
// Zooms changed on purpose since: code's punch-ins start at least ZOOM_EVERY apart (25 s at the default's low),
// so of the four jump-cut punches recorded then ([2.4,4.1] [5.5,7.9] [9.6,11] [15.933,22.833]) only the first stays.
const GOLDEN_ZOOM=[[2.4,4.1,1.12]];

describe('default pace: the edit as before',()=>{
  test('no pace cuts exactly the recorded cut, and writes no pace',()=>{
    const doc=buildCut(job(),SEGS);
    expect(doc.tracks['a-roll'].map(i=>[r(i.in),r(i.out),r(i.start),r(i.end)])).toEqual(GOLDEN_AROLL);
    expect(doc.tracks.zoom.map(z=>[r(z.start),r(z.end),z.scale])).toEqual(GOLDEN_ZOOM);
    expect(doc.pace).toBeUndefined();
  });
  test('normal with no knobs resolves to the style and cuts the same',()=>{
    const p=pace({});
    expect(paceIsDefault(p)).toBe(true);
    const s=styleOf(undefined).pace;
    expect(projectPace(s,p)).toEqual(presetKnobs(s,'normal'));
    expect(projectPace(s,p)).toMatchObject({pauseOver:s.maxPauseSeconds,breathBefore:0.08,breathAfter:0.14,minTrim:0.25,minSegment:s.minShotSeconds/2,pauseWarn:1,zooms:s.zoomFrequency,cutsPerMinute:s.targetCutsPerMinute});
    expect(arollOf(job(p))).toEqual(GOLDEN_AROLL);
    expect(buildCut(job(p),SEGS).tracks.zoom.map(z=>[r(z.start),r(z.end),z.scale])).toEqual(GOLDEN_ZOOM);
  });
  test('check_cut reports no pace metric by default',()=>{
    const j=job();
    expect(checkCut(j,buildCut(j,SEGS),SEGS).metrics).not.toHaveProperty('pace');
  });
});

describe('presets',()=>{
  const normal=arollOf(job(),WHOLE),calm=arollOf(job(pace({preset:'calm'})),WHOLE),tight=arollOf(job(pace({preset:'tight'})),WHOLE);
  const playing=(a:number[][])=>a.reduce((n,x)=>n+x[3]!-x[2]!,0);
  test('calm cuts fewer pauses, tight more',()=>{
    expect(calm.length).toBeLessThan(normal.length);
    expect(tight.length).toBeGreaterThan(normal.length);
  });
  test('calm runs longer, tight shorter: same words, more or less air',()=>{
    expect(playing(calm)).toBeGreaterThan(playing(normal));
    expect(playing(tight)).toBeLessThan(playing(normal));
  });
  test('a knob wins over its preset: calm but trim pauses over 2 s keeps even the 1.6 s ones',()=>{
    const loose=arollOf(job(pace({preset:'calm',knobs:{pauseOver:2}})),WHOLE);
    expect(loose.length).toBeLessThan(calm.length);
    expect(projectPace(styleOf(undefined).pace,pace({preset:'calm',knobs:{pauseOver:1.5}})).pauseOver).toBe(1.5);
  });
  test('the doc carries the pace, as v11',()=>{
    const p=pace({preset:'calm'});
    const doc=buildCut(job(p),WHOLE);
    expect(doc.pace).toEqual(p);
    expect(doc.version).toBe(EDITDOC_VERSION);
    expect(parseEditDoc(JSON.parse(JSON.stringify(doc))).doc.pace).toEqual(p);
  });
});

describe('checks read the pace',()=>{
  test('check_cut names the pace only when one is set',()=>{
    const j=job(pace({preset:'tight'}));
    expect(checkCut(j,buildCut(j,SEGS),SEGS).metrics).toHaveProperty('pace');
  });
  // Words 24-26 span 1.45 s, over normal's 1.25 s line (half the style's shortest shot).
  const segs:Segment[]=[{clip:'c1',from:0,to:23},{clip:'c1',from:24,to:26},{clip:'c1',from:27,to:39}];
  const short=(j:Job)=>checkCut(j,buildCut(j,segs),segs).problems.some(p=>/segment 2 is only/.test(p));
  test('the short-segment line moves with the pace at that segment',()=>{
    expect(short(job())).toBe(false);
    const two={minSegment:2};
    expect(short(job(pace({knobs:two})))).toBe(true);
    expect(short(job(pace({sections:[{clipId:'c1',from:24,to:26,knobs:two}]})))).toBe(true);
    expect(short(job(pace({sections:[{clipId:'c1',from:0,to:23,knobs:two}]})))).toBe(false);
  });
});

describe('sections',()=>{
  // Words 10-19 tight; the rest normal.
  const p=pace({sections:[{clipId:'c1',from:10,to:19,preset:'tight'}]});
  const s=styleOf(undefined).pace;
  test('the knobs change only inside the range, and the last section wins',()=>{
    expect(paceAt(s,p,'c1',9)).toEqual(presetKnobs(s,'normal'));
    expect(paceAt(s,p,'c1',10)).toEqual(presetKnobs(s,'tight'));
    expect(paceAt(s,p,'c1',19)).toEqual(presetKnobs(s,'tight'));
    expect(paceAt(s,p,'c1',20)).toEqual(presetKnobs(s,'normal'));
    expect(paceAt(s,p,'c2',12)).toEqual(presetKnobs(s,'normal'));
    const two=pace({preset:'calm',sections:[{clipId:'c1',from:0,to:30,preset:'tight'},{clipId:'c1',from:5,to:8,knobs:{pauseOver:2}}]});
    expect(paceAt(s,two,'c1',6)).toEqual({...presetKnobs(s,'calm'),pauseOver:2});
    expect(paceAt(s,two,'c1',9).pauseOver).toBe(presetKnobs(s,'tight').pauseOver);
    expect(paceAt(s,two,'c1',31)).toEqual(presetKnobs(s,'calm'));
  });
  test('a tight section cuts more only over its words',()=>{
    const base=buildCut(job(),WHOLE).tracks['a-roll'],sec=buildCut(job(p),WHOLE).tracks['a-roll'];
    const outside=(a:typeof base)=>a.filter(i=>i.out<=words[10]!.start-0.2||i.in>=words[19]!.end+1.4).map(i=>[r(i.in),r(i.out)]);
    expect(sec.length).toBeGreaterThan(base.length);
    expect(outside(sec)).toEqual(outside(base));
  });
  test('wordsInCut turns output seconds into the words played there',()=>{
    const j=job(),doc=buildCut(j,WHOLE);
    const [first,second]=doc.tracks['a-roll'];
    expect(wordsInCut(j,doc,0,first!.end)).toEqual([{clipId:'c1',from:0,to:3}]);
    expect(wordsInCut(j,doc,first!.end,second!.end)).toEqual([{clipId:'c1',from:4,to:6}]);
  });
});

const host:FrameHost={filmstrip:async()=>new Uint8Array(),frames:async()=>[],joins:async()=>new Uint8Array(),graphic:async()=>({ok:false,report:''})};
const dirs:string[]=[];
afterAll(async()=>{for(const d of dirs)await rm(d,{recursive:true,force:true});});
async function start() {
  const folder=await mkdtemp(join(tmpdir(),'pace-'));dirs.push(folder);
  await mkdir(join(folder,'.edit'));
  const a=projectAt(folder);
  const ws=newWorkspace({dir:a.dir,job:job(),frames:host,graphics:false});
  const tools=jobTools(ws);
  const call=async(name:string,args:unknown)=>{
    const res=await tools.find(x=>x.name===name)!.run(args as never);
    if(res.isError)throw new Error(res.text);
    return res.text;
  };
  return {a,ws,call};
}

describe('set_pace',()=>{
  test('with nothing passed reports the default',async()=>{
    const {call}=await start();
    expect(await call('set_pace',{})).toContain('pace normal (the default');
  });
  test('rebuilds the cut at once; sections by output seconds become word ranges',async()=>{
    const {ws,call}=await start();
    await call('set_cut',{segments:[{clip:'c1',from:0,to:39}]});
    const before=ws.doc!.tracks['a-roll'].length;
    const text=await call('set_pace',{preset:'calm',knobs:{pauseOver:1.5}});
    expect(text).toContain('pace calm + {"pauseOver":1.5}');
    expect(ws.doc!.tracks['a-roll'].length).toBeLessThan(before);
    expect(ws.doc!.pace).toEqual(pace({preset:'calm',knobs:{pauseOver:1.5}}));
    const first=ws.doc!.tracks['a-roll'][0]!;
    const want=wordsInCut(ws.job,ws.doc!,0,first.end).map(w=>({...w,preset:'tight' as const,note:'hook'}));
    await call('set_pace',{sections:[{start:0,end:first.end,preset:'tight',note:'hook'}]});
    expect(ws.job.pace!.preset).toBe('calm');
    expect(ws.job.pace!.sections).toEqual(want);
    expect(want[0]!.from).toBe(0);
    expect(await call('set_pace',{})).toMatch(/section 1: c1 words 0-\d+ tight \(hook\)/);
    await call('set_pace',{preset:'normal',knobs:{},sections:[]});
    expect(paceIsDefault(ws.job.pace)).toBe(true);
  });
  test('refuses words the clip does not have, and keeps the pace it had',async()=>{
    const {ws,call}=await start();
    await call('set_cut',{segments:[{clip:'c1',from:0,to:39}]});
    await call('set_pace',{preset:'tight'});
    await expect(call('set_pace',{sections:[{clip:'c1',from:30,to:99}]})).rejects.toThrow();
    expect(ws.job.pace!.preset).toBe('tight');
    expect(ws.job.pace!.sections).toEqual([]);
  });
});

describe('versions keep the pace',()=>{
  test('new_version freezes project.json and edit.json with it; restore brings it back',async()=>{
    const {a,ws,call}=await start();
    await call('set_cut',{segments:[{clip:'c1',from:0,to:39}]});
    await call('set_pace',{preset:'calm'});
    await keepProject(a,{job:ws.job,sources:{}} as never,ws);
    expect(existsSync(join(a.dir,'edit.json'))).toBe(true);
    await newVersion(a.dir,'calm');
    // The working edit goes tight; v1 stays calm.
    await call('set_pace',{preset:'tight'});
    await keepProject(a,{job:ws.job,sources:{}} as never,ws);
    const v1=JSON.parse(await readFile(join(a.dir,'versions','v1','project.json'),'utf8'));
    expect(v1.job.pace.preset).toBe('calm');
    expect(parseEditDoc(JSON.parse(await readFile(join(a.dir,'versions','v1','edit.json'),'utf8'))).doc.pace?.preset).toBe('calm');
    expect(JSON.parse(await readFile(join(a.dir,'project.json'),'utf8')).job.pace.preset).toBe('tight');
    await restoreVersion(a.dir,1);
    expect(JSON.parse(await readFile(join(a.dir,'project.json'),'utf8')).job.pace.preset).toBe('calm');
    expect(parseEditDoc(JSON.parse(await readFile(join(a.dir,'edit.json'),'utf8'))).doc.pace?.preset).toBe('calm');
  });
  test('a v10 doc with no pace still reads, lifted to v11',()=>{
    const doc=buildCut(job(),WHOLE);
    const old={...JSON.parse(JSON.stringify(doc)),version:10};
    delete old.pace;
    const up=parseEditDoc(old).doc;
    expect(up.version).toBe(EDITDOC_VERSION);
    expect(up.pace).toBeUndefined();
  });
});

describe('resume keeps what the agent watched and its drawing look',()=>{
  test('changed:true after a resume compares with the last watch; set_drawing\'s project look comes back',async()=>{
    const {a,ws,call}=await start();
    await call('set_cut',{segments:[{clip:'c1',from:0,to:39}]});
    ws.seenDoc=structuredClone(ws.doc!);
    ws.job.drawing={preset:'sketch'};
    await keepProject(a,{job:ws.job,sources:{}} as never,ws);
    expect(existsSync(join(a.dir,'seen.json'))).toBe(true);
    const back=(await loadProject(a)).ws;
    expect(back.seenDoc?.tracks['a-roll'].length).toBe(ws.doc!.tracks['a-roll'].length);
    expect(changedMoments(back.seenDoc,back.doc!)).toEqual([]);
    expect(back.job.drawing).toEqual({preset:'sketch'});
  });
});
