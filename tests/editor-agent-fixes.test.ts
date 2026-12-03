// Fixes found by an agent editing a real clip: key-line zooms on their line,
// 1-based segment numbers, holds in the short-segment check, retakes need a
// restart, a sheet of the current render counts as a watch, set_frame crop size.
import {afterAll,beforeAll,describe,expect,test} from 'bun:test';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {clipRefSchema} from '@voxtale/editdoc';

import {buildCut,checkCut,styleOf,type Job,type JobClip,type Segment} from '../src/video/editor/agent/cut';
import {cropLine} from '../src/video/editor/agent/track-tools';
import {ff} from '../src/video/editor/agent/look';
import {sheetOf} from '../src/video/editor/local-mcp/project';
import type {Workspace} from '../src/video/editor/agent/tools';

const clipOf=(words:{id:number;text:string;start:number;end:number}[],duration=60):JobClip=>({
  ref:clipRefSchema.parse({id:'c1',hash:'a'.repeat(64),name:'c1.mov',kind:'video',role:'a-roll',roleSource:'index',duration,width:1920,height:1080,hasAudio:true}),words});
const jobOf=(c:JobClip):Job=>({id:'j',name:'J',clips:[c],style:styleOf(undefined)});
/** Words 0.4s long, `gap` apart; `at` overrides gaps before given word ids. */
const say=(text:string,gap=0.1,at:Record<number,number>={})=>{
  let t=1;
  return text.split(' ').map((w,id)=>{t+=at[id]??(id?gap:0);const r={id,text:w,start:t,end:t+0.4};t+=0.4;return r;});
};

describe('key-line zoom covers its line',()=>{
  // One 30-word segment, ~15s; the zoom line is words 10-14 (~2.5s).
  const words=say(Array.from({length:30},(_,k)=>`w${k}`).join(' '));
  const job=jobOf(clipOf(words));
  const segs=[{clip:'c1',from:0,to:29}];
  test('a punch on a few words inside a long segment zooms for those words, not the segment',()=>{
    const doc=buildCut(job,segs,{zooms:[{clip:'c1',from:10,to:14,why:'the line'}]});
    const z=doc.tracks.zoom.find(x=>/key line/.test(x.reason??''))!;
    const item=doc.tracks['a-roll'][0]!;
    const at=(src:number)=>item.start+(src-item.in);
    expect(z.end-z.start).toBeLessThan(4);
    expect(z.start).toBeLessThanOrEqual(at(words[10]!.start)+1e-6);
    expect(z.start).toBeGreaterThan(at(words[10]!.start)-0.5);
    expect(z.end).toBeGreaterThanOrEqual(at(words[14]!.end)-1e-6);
    expect(z.end).toBeLessThan(at(words[14]!.end)+0.5);
    expect(item.end-item.start).toBeGreaterThan(12);
  });
  test('a push over a line eases in over the line only',()=>{
    const doc=buildCut(job,segs,{zooms:[{clip:'c1',from:10,to:14,why:'x',kind:'push'}]});
    const z=doc.tracks.zoom.find(x=>/key line/.test(x.reason??''))!;
    expect(z.end-z.start).toBeLessThan(4);
    expect(z.easeIn).toBeCloseTo(z.end-z.start,2);
  });
});

describe('segment numbers and holds in check_cut',()=>{
  // Sentences 1s apart so each word range is its own segment.
  const words=say('this is a long opening line that runs on. ok. and here is the next long line of the talk.',0.1,{9:1,10:1});
  const job=jobOf(clipOf(words));
  test('segments are numbered from 1, as joins are',()=>{
    const segs:Segment[]=[{clip:'c1',from:0,to:8},{clip:'c1',from:9,to:9},{clip:'c1',from:10,to:19}];
    const c=checkCut(job,buildCut(job,segs),segs);
    expect(c.problems).toContain('segment 2 is only 0.40s');
    expect(c.joins[0]).toMatch(/^join 1 /);
  });
  test('a hold counts in the length',()=>{
    const segs:Segment[]=[{clip:'c1',from:0,to:8},{clip:'c1',from:9,to:9,hold:1},{clip:'c1',from:10,to:19}];
    const c=checkCut(job,buildCut(job,segs),segs);
    expect(c.problems.some(p=>/segment \d+ is only/.test(p))).toBe(false);
  });
});

describe('leftover retake check',()=>{
  const check=(words:ReturnType<typeof say>)=>{
    const job=jobOf(clipOf(words)),segs=[{clip:'c1',from:0,to:words.length-1}];
    return checkCut(job,buildCut(job,segs),segs).problems.filter(p=>/leftover retake/.test(p));
  };
  test('the same phrase in two whole sentences is not a retake',()=>{
    expect(check(say('i am a fan of coffee. my sister is a fan of tea.'))).toEqual([]);
  });
  test('the same phrase in one run of talk with no break is not a retake',()=>{
    expect(check(say('a fan of coffee and also a fan of tea in the morning'))).toEqual([]);
  });
  test('a restart after a pause is',()=>{
    expect(check(say('i am a fan of the i am a fan of coffee.',0.1,{6:0.6})).length).toBeGreaterThan(0);
  });
  test('a restart after a filler is',()=>{
    expect(check(say('i am a fan of the um i am a fan of coffee.')).length).toBeGreaterThan(0);
  });
  test('said straight again is',()=>{
    expect(check(say('so a fan of a fan of coffee.'))).toHaveLength(1);
  });
});

describe('a sheet of the current render is a watch',()=>{
  let dir='';
  beforeAll(async()=>{
    dir=await mkdtemp(join(tmpdir(),'sheet-watch-'));
    await ff(['-f','lavfi','-i','color=c=black:s=160x90:r=10','-t','2','-pix_fmt','yuv420p',join(dir,'final.mp4')]);
  });
  afterAll(async()=>{await rm(dir,{recursive:true,force:true});});
  test('sheet of the file rendered at this save marks the cut watched',async()=>{
    const a={folder:dir,dir:join(dir,'.edit')};
    const ws={edits:4,watchedAt:2,rendered:{file:join(dir,'final.mp4'),edits:4}} as unknown as Workspace;
    await sheetOf(a,undefined,ws);
    expect(ws.watchedAt).toBe(4);
  },30_000);
  test('a render from before the last change does not',async()=>{
    const a={folder:dir,dir:join(dir,'.edit')};
    const ws={edits:5,watchedAt:2,rendered:{file:join(dir,'final.mp4'),edits:4}} as unknown as Workspace;
    await sheetOf(a,undefined,ws);
    expect(ws.watchedAt).toBe(2);
  },30_000);
});

describe('set_frame crop size',()=>{
  test('16:9 into 9:16 keeps a 608x1080 crop, enlarged 1.78x',()=>{
    expect(cropLine({width:1920,height:1080},{width:1080,height:1920})).toBe('crop 608x1080 of 1920x1080, enlarged 1.78x');
  });
  test('a 720p source into a 1080x1920 frame is blown up further',()=>{
    expect(cropLine({width:1280,height:720},{width:1080,height:1920})).toBe('crop 405x720 of 1280x720, enlarged 2.67x');
  });
  test('the same shape at the same size is the whole frame',()=>{
    expect(cropLine({width:1920,height:1080},{width:1920,height:1080})).toBe('whole frame of 1920x1080, not scaled');
  });
});
