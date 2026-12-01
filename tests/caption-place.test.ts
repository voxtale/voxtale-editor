// Caption fonts (libass face per weight) and caption position (auto: clear of the face).
import {afterAll,describe,expect,test} from 'bun:test';
import {existsSync} from 'node:fs';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {captionRoom,captionStyleSchema,clipRefSchema,withCaptionPreset} from '@voxtale/editdoc';
import {assFont,assScript} from '../src/video/render-edit';
import {BUNDLED_FONTS} from '../src/video/fonts';
import {fontFace} from '../src/video/editor/agent/sandbox/remotion/scenes/root';
import {chooseCaptionY} from '../src/video/editor/agent/caption-place';
import {buildCut,styleOf,type Job,type JobClip} from '../src/video/editor/agent/cut';
import type {FrameHost} from '../src/video/editor/agent/frames';
import {jobTools,newWorkspace} from '../src/video/editor/agent/session';
import {cachedFace} from '../src/video/editor/agent/tools';
import type {EyeFinder,Eyes} from '../src/video/editor/agent/eyes';

describe('caption font faces',()=>{
  test('Inter weights map to the shipped face by its own name, bold flag only for Inter Bold',()=>{
    expect(assFont('Inter',400)).toBe('\\fnInter\\b0');
    expect(assFont('Inter',500)).toBe('\\fnInter Medium\\b0');
    expect(assFont('Inter',600)).toBe('\\fnInter SemiBold\\b0');
    expect(assFont('Inter',700)).toBe('\\fnInter\\b1');
    expect(assFont('inter',800)).toBe('\\fnInter ExtraBold\\b0');
    expect(assFont('Inter',900)).toBe('\\fnInter Black\\b0');
    expect(assFont('Inter',200)).toBe('\\fnInter\\b0');
  });
  test('a shipped family without the weight takes its nearest face, never a faked bold',()=>{
    expect(assFont('Pixelify Sans',900)).toBe('\\fnPixelify Sans\\b0');
  });
  test('every bundled font maps each weight to its own face, and the file ships',()=>{
    expect(assFont('Montserrat',900)).toBe('\\fnMontserrat Black\\b0');
    expect(assFont('Montserrat',700)).toBe('\\fnMontserrat\\b1');
    expect(assFont('poppins',800)).toBe('\\fnPoppins ExtraBold\\b0');
    expect(assFont('Oswald',900)).toBe('\\fnOswald\\b1');
    expect(assFont('Oswald',600)).toBe('\\fnOswald SemiBold\\b0');
    expect(assFont('Bebas Neue',900)).toBe('\\fnBebas Neue\\b0');
    expect(assFont('Abril Fatface',800)).toBe('\\fnAbril Fatface\\b0');
    const dir=join(import.meta.dir,'..','apps/editor-mcp/fonts');
    const style:Record<number,string>={400:'Regular',500:'Medium',600:'SemiBold',700:'Bold',800:'ExtraBold',900:'Black'};
    for(const f of BUNDLED_FONTS)for(const w of Object.keys(f.faces).map(Number)) {
      const file=`${f.family.replace(/ /g,'')}-${style[w]}.ttf`;
      expect(existsSync(join(dir,file))).toBe(true);
      expect(fontFace(file)).toMatchObject({family:f.family,weight:w});
    }
  });
  test('Montserrat is the caption default; a lighter weight draws its SemiBold, not a system font',()=>{
    expect(captionStyleSchema.parse({}).font).toBe('Montserrat');
    expect(assFont('Montserrat',400)).toBe('\\fnMontserrat SemiBold\\b0');
    expect(assFont('Montserrat',500)).toBe('\\fnMontserrat SemiBold\\b0');
    const doc=buildCut(job(),segments,{captions:segments});
    expect(assScript(doc,30)).toContain('\\fnMontserrat Black\\b0');
  });
  test('other fonts get regular or bold, never a weight number libass maps to condensed or italic',()=>{
    expect(assFont('Avenir Next',900)).toBe('\\fnAvenir Next\\b1');
    expect(assFont('Helvetica Neue',600)).toBe('\\fnHelvetica Neue\\b1');
    expect(assFont('Futura',500)).toBe('\\fnFutura\\b0');
  });
});

const room=captionRoom({fontSize:64},{width:1080,height:1920});
const h=0.05;
describe('caption y',()=>{
  test('no face: the bottom spot',()=>{
    expect(chooseCaptionY({h,room,face:null})).toBeCloseTo(room.bottom-h/2,3);
  });
  test('face high in frame: the bottom spot is already clear',()=>{
    expect(chooseCaptionY({h,room,face:{top:0.15,bottom:0.45}})).toBeCloseTo(room.bottom-h/2,3);
  });
  test('chin over the bottom spot, room under it: below the chin',()=>{
    const y=chooseCaptionY({h,room,face:{top:0.4,bottom:0.7}});
    expect(y-h/2).toBeGreaterThanOrEqual(0.7);
    expect(y+h/2).toBeLessThanOrEqual(room.floor);
  });
  test('no room under the chin: above the head',()=>{
    const y=chooseCaptionY({h,room,face:{top:0.35,bottom:0.78}});
    expect(y+h/2).toBeLessThanOrEqual(0.35);
    expect(y-h/2).toBeGreaterThanOrEqual(room.top);
  });
  test('a place that still fits is kept',()=>{
    expect(chooseCaptionY({h,room,face:{top:0.15,bottom:0.45},prev:0.75})).toBe(0.75);
    expect(chooseCaptionY({h,room,face:null,prev:0.3})).toBe(0.3);
  });
  test('a face filling the frame: the top, over brow and hair, not the mouth',()=>{
    const y=chooseCaptionY({h,room,face:{top:0.05,bottom:0.95}});
    expect(y).toBeCloseTo(room.top+h/2,3);
  });
});

// A portrait talking head with three shots: face high, face low (chin over the bottom spot), face filling the lower frame.
const ref=clipRefSchema.parse({id:'c1',hash:'a'.repeat(64),name:'c.mov',kind:'video',role:'a-roll',roleSource:'index',duration:60,width:1080,height:1920,hasAudio:true});
const words=Array.from({length:45},(_,i)=>({id:i,text:i%5===4?`w${i}.`:`w${i}`,start:1+i*0.6,end:1.4+i*0.6}));
const seg=(id:string,start:number,end:number,face:{x:number;y:number;w:number;h:number})=>({id,start,end,face,description:'',shotType:'close'});
const index={segments:[seg('S1',0,10,{x:0.5,y:0.3,w:0.3,h:0.3}),seg('S2',10,19,{x:0.5,y:0.55,w:0.3,h:0.3}),seg('S3',19,60,{x:0.5,y:0.57,w:0.45,h:0.43})]};
function job(position?:'auto'|'top'):Job {
  const base=styleOf(undefined);
  const cs=withCaptionPreset(base.brand.captionStyle,'bold');
  return {id:'j',name:'J',clips:[{ref,words,index} as unknown as JobClip],
    style:{...base,pace:{...base.pace,captions:'full',zoomFrequency:'none'},brand:{...base.brand,captionStyle:position?{...cs,position}:cs}}};
}
const segments=[{clip:'c1',from:0,to:14},{clip:'c1',from:15,to:29},{clip:'c1',from:30,to:44}];
const shotOf=(t:number)=>t<1+15*0.6-0.2?0:t<1+30*0.6-0.2?1:2;

describe('auto caption position from the face track',()=>{
  test('auto is the default',()=>{
    expect(captionStyleSchema.parse({}).position).toBe('auto');
  });
  test('each shot gets one place clear of its face, kept steady within the shot',()=>{
    const doc=buildCut(job(),segments,{captions:segments});
    const caps=doc.tracks.captions;
    expect(caps.length).toBeGreaterThan(3);
    const byShot=new Map<number,Set<number>>();
    for(const c of caps) {
      expect(c.y).toBeDefined();
      const a=doc.tracks['a-roll'].find(i=>i.start<=c.start+1e-6&&c.start<i.end)!;
      const k=shotOf(a.in+(c.start-a.start));
      byShot.set(k,(byShot.get(k)??new Set()).add(c.y!));
    }
    for(const ys of byShot.values())expect(ys.size).toBe(1);
    const [high,low,big]=[0,1,2].map(k=>[...byShot.get(k)!][0]!);
    // Shot 1: the face ends at 45%, the usual bottom spot is clear.
    expect(high).toBeGreaterThan(0.6);
    // Shot 2: the chin is at 70%, under the bottom spot: captions go below it.
    expect(low).toBeGreaterThan(0.7);
    // Shot 3: the face reaches 78.5%, no room below: above the head (starts at 35.5%).
    expect(big).toBeLessThan(0.355);
  });
  test('the renderer and preview stills draw the line at its y',()=>{
    const doc=buildCut(job(),segments,{captions:segments});
    const c=doc.tracks.captions.at(-1)!;
    const ys=[...assScript(doc,30).matchAll(/\\pos\(540\.0,([\d.]+)\)/g)].map(m=>Number(m[1]));
    expect(ys.some(y=>Math.abs(y-c.y!*1920)<1)).toBe(true);
  });
  test('a named position clears y and draws where it always did',()=>{
    const doc=buildCut(job('top'),segments,{captions:segments});
    expect(doc.tracks.captions.every(c=>c.y===undefined)).toBe(true);
  });
});

const host:FrameHost={filmstrip:async()=>new Uint8Array(),frames:async()=>[],joins:async()=>new Uint8Array(),graphic:async()=>({ok:false,report:''})};
const dirs:string[]=[];
afterAll(async()=>{for(const d of dirs)await rm(d,{recursive:true,force:true});});
async function start(kept=false) {
  const dir=await mkdtemp(join(tmpdir(),'cap-pos-'));dirs.push(dir);
  const ws=newWorkspace({dir,job:job(),frames:host,graphics:false,...(kept?{captionLookKept:true}:{})});
  const tools=jobTools(ws);
  const call=async(name:string,args:unknown)=>{
    const r=await tools.find(t=>t.name===name)!.run(args as never);
    if(r.isError)throw new Error(r.text);
    return r.text;
  };
  await call('set_cut',{segments});
  return {ws,call};
}

describe('set_captions position',()=>{
  test('sets the style position; captions follow it',async()=>{
    const {ws,call}=await start();
    const text=await call('set_captions',{spans:segments,position:'top'});
    expect(text).toContain('position top');
    expect(ws.job.style.brand.captionStyle.position).toBe('top');
    expect(ws.doc!.tracks.captions.every(c=>c.y===undefined)).toBe(true);
    await call('set_captions',{spans:segments,position:'auto'});
    expect(ws.doc!.tracks.captions.every(c=>c.y!==undefined)).toBe(true);
  });
  test('left out, the position stays; a look keeps it too',async()=>{
    const {ws,call}=await start();
    await call('set_captions',{spans:segments,position:'middle'});
    await call('set_captions',{spans:segments,look:'clean'});
    expect(ws.job.style.brand.captionStyle).toMatchObject({position:'middle',weight:600});
  });
  test('font: a bundled family, kept across a look change, drawn by its face',async()=>{
    const {ws,call}=await start();
    expect(await call('set_captions',{spans:segments,font:'Montserrat'})).toContain('font Montserrat');
    await call('set_captions',{spans:segments,look:'bold'});
    expect(ws.job.style.brand.captionStyle).toMatchObject({font:'Montserrat',weight:900});
    expect(assScript(ws.doc!,30)).toContain('\\fnMontserrat Black\\b0');
  });
  test('the creator owns it once chosen',async()=>{
    const {ws,call}=await start(true);
    await expect(call('set_captions',{spans:segments,position:'top'})).rejects.toThrow(/creator chose/);
    expect(ws.job.style.brand.captionStyle.position).toBe('auto');
    await expect(call('set_captions',{spans:segments,font:'Anton'})).rejects.toThrow(/creator chose/);
    await call('set_captions',{spans:segments});
  });
});

describe('faces found with the eyes (no face index, as the local MCP opens)',()=>{
  test('the nearest box of that clip within reach, none from another clip',()=>{
    const box={x:0.5,y:0.55,w:0.3,h:0.3};
    const cache=new Map<string,Eyes|null>([['c1@1.00',{x:0.5,y:0.5,box}],['c1@40.00',{x:0.5,y:0.5,box:{...box,y:0.2}}],['c2@5.00',null]]);
    expect(cachedFace(cache,'c1',3)).toEqual(box);
    expect(cachedFace(cache,'c1',25)).toBeUndefined();
    expect(cachedFace(cache,'c2',5)).toBeUndefined();
  });
  test('set_captions places lines below the chin from the eye finder\'s face box',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'cap-eyes-'));dirs.push(dir);
    const j=job();j.clips=[{ref,words} as unknown as JobClip];
    const eyes:EyeFinder=async(_clip,times)=>times.map(()=>({x:0.5,y:0.5,box:{x:0.5,y:0.55,w:0.3,h:0.3}}));
    const ws=newWorkspace({dir,job:j,frames:host,graphics:false,eyes});
    const tools=jobTools(ws);
    const call=async(name:string,args:unknown)=>{const r=await tools.find(t=>t.name===name)!.run(args as never);if(r.isError)throw new Error(r.text);return r.text;};
    await call('set_cut',{segments});
    await call('set_captions',{spans:segments});
    const ys=new Set(ws.doc!.tracks.captions.map(c=>c.y));
    expect(ys.size).toBe(1);
    expect([...ys][0]!).toBeGreaterThan(0.7);
  });
  test('eyes saved without a box are asked again once',async()=>{
    const dir=await mkdtemp(join(tmpdir(),'cap-eyes-'));dirs.push(dir);
    const j=job();j.clips=[{ref,words} as unknown as JobClip];
    let asked=0,boxes=false;
    const eyes:EyeFinder=async(_clip,times)=>{asked+=times.length;return times.map(()=>({x:0.5,y:0.5,...(boxes?{box:{x:0.5,y:0.55,w:0.3,h:0.3}}:{})}));};
    const ws=newWorkspace({dir,job:j,frames:host,graphics:false,eyes});
    const run=(name:string,args:unknown)=>jobTools(ws).find(t=>t.name===name)!.run(args as never);
    await run('set_cut',{segments});
    expect([...ws.eyeCache!.values()].every(e=>e&&!e.box)).toBe(true);
    boxes=true;
    await run('set_cut',{segments});
    expect([...ws.eyeCache!.values()].every(e=>e?.box)).toBe(true);
    const before=asked;
    await run('set_captions',{spans:segments});
    expect(asked).toBe(before);
    expect(ws.doc!.tracks.captions[0]!.y!).toBeGreaterThan(0.7);
  });
});
