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
import {CAPTION_HOLD,MOUTH_LINE,chooseCaptionY,graphicArea} from '../src/video/editor/agent/caption-place';
import {inkBox,inkShown} from '../src/video/editor/agent/graphic-box';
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
  test('16:9, face high and chin low: still the bottom; chin and chest under captions are fine',()=>{
    const wide=captionRoom({fontSize:64},{width:1920,height:1080}),hw=64*1.3/1080;
    expect(chooseCaptionY({h:hw,room:wide,face:{top:0.3,bottom:0.85}})).toBeCloseTo(wide.bottom-hw/2,3);
  });
  test('a face off to the side of a short line: the bottom',()=>{
    expect(chooseCaptionY({h,w:0.3,room,face:{top:0.4,bottom:0.8,left:0.7,right:0.95}})).toBeCloseTo(room.bottom-h/2,3);
  });
  test('mouth over the bottom spot, room under it: below the mouth',()=>{
    const y=chooseCaptionY({h,room,face:{top:0.45,bottom:0.75}});
    expect(y-h/2).toBeGreaterThanOrEqual(0.45+MOUTH_LINE*0.3);
    expect(y+h/2).toBeLessThanOrEqual(room.floor);
  });
  test('mouth low in frame: below the mouth over the chin, not above the head',()=>{
    const face={top:0.35,bottom:0.78},mouth=face.top+MOUTH_LINE*(face.bottom-face.top);
    const y=chooseCaptionY({h,room,face});
    expect(y-h/2).toBeGreaterThanOrEqual(mouth);
    expect(y+h/2).toBeLessThanOrEqual(room.floor+1e-9);
  });
  test('no room under the mouth: above the head',()=>{
    const y=chooseCaptionY({h,room,face:{top:0.35,bottom:0.9}});
    expect(y+h/2).toBeLessThanOrEqual(0.35);
    expect(y-h/2).toBeGreaterThanOrEqual(room.top);
  });
  test('a panel over the bottom: just above it, clear of the mouth',()=>{
    const y=chooseCaptionY({h,room,face:{top:0.15,bottom:0.45},boxes:[{x:0.04,y:0.62,w:0.92,h:0.34}]});
    expect(y+h/2).toBeLessThanOrEqual(0.62);
    expect(y-h/2).toBeGreaterThanOrEqual(0.15+MOUTH_LINE*0.3);
  });
  test('the spot moved to before is kept only while the bottom collides',()=>{
    expect(chooseCaptionY({h,room,face:{top:0.15,bottom:0.45},prev:0.3})).toBeCloseTo(room.bottom-h/2,3);
    expect(chooseCaptionY({h,room,face:{top:0.45,bottom:0.75},prev:0.3})).toBe(0.3);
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
// One long shot, face high: the bottom is clear but for panels.
function high():Job {
  const j=job();
  return {...j,clips:[{ref,words,index:{segments:[seg('S1',0,60,{x:0.5,y:0.3,w:0.3,h:0.3})]}} as unknown as JobClip]};
}
const whole=[{clip:'c1',from:0,to:44}];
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
    // Shot 2: the mouth (64%) ends just above the bottom spot's letters: the bottom; chin under captions is fine.
    expect(low).toBe(high);
    // Shot 3: the lower lip is at 70%; the line fits under it, above the platform UI line (80%).
    expect(big).toBeGreaterThan(0.7);
    expect(big).toBeLessThan(0.8);
  });
  test('a panel on screen for 5 s moves the lines under it, and only those',()=>{
    const doc=buildCut(high(),whole,{captions:whole,graphics:[{id:'p1',clip:'c1',word:10,seconds:5,placement:'bottom',reason:'panel'}]});
    const g=doc.tracks.graphics[0]!;
    expect(g.end-g.start).toBeCloseTo(5,1);
    const under=(c:{start:number;end:number})=>c.start<g.end&&c.end>g.start;
    const caps=doc.tracks.captions,bottom=Math.max(...caps.map(c=>c.y!));
    expect(caps.filter(under).length).toBeGreaterThan(1);
    for(const c of caps) {
      if(under(c))expect(c.y!).toBeLessThan(0.65);
      else expect(c.y!).toBe(bottom);
    }
    expect(bottom).toBeGreaterThan(0.65);
  });
  test('a short gap between two panels keeps the lines up; no jumping line to line',()=>{
    const doc=buildCut(high(),whole,{captions:whole,graphics:[
      {id:'p1',clip:'c1',word:30,seconds:1.5,placement:'bottom',reason:'panel'},{id:'p2',clip:'c1',word:35,seconds:2,placement:'bottom',reason:'panel'}]});
    const [a,b]=doc.tracks.graphics;
    const caps=doc.tracks.captions,gap=caps.filter(c=>c.start>=a!.end&&c.end<=b!.start);
    expect(gap.length).toBe(1);
    const up=caps.filter(c=>c.start<b!.end&&c.end>a!.start);
    expect(new Set(up.map(c=>c.y)).size).toBe(1);
    expect(up[0]!.y!).toBeLessThan(0.65);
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

describe('set_captions all (full captions)',()=>{
  const said=(ws:{doc?:{tracks:{captions:{words:string[]}[]}}})=>ws.doc!.tracks.captions.flatMap(c=>c.words);
  test('every kept word, no spans, past the 30-span cap; follows a recut',async()=>{
    const {ws,call}=await start();
    const text=await call('set_captions',{all:true});
    expect(text).toContain('full captions');
    expect(said(ws as never)).toEqual(Array.from({length:45},(_,i)=>`c1:${i}`));
    await call('set_cut',{segments:[{clip:'c1',from:0,to:14},{clip:'c1',from:30,to:44}]});
    expect(said(ws as never)).toEqual([...Array.from({length:15},(_,i)=>`c1:${i}`),...Array.from({length:15},(_,i)=>`c1:${30+i}`)]);
  });
  test('keeps the position; spans again turn it off; both or neither refused',async()=>{
    const {ws,call}=await start();
    await call('set_captions',{all:true,position:'top'});
    expect(ws.doc!.tracks.captions.every(c=>c.y===undefined)).toBe(true);
    await expect(call('set_captions',{all:true,spans:segments})).rejects.toThrow(/leave spans out/);
    await expect(call('set_captions',{})).rejects.toThrow(/spans .* or all:true/);
    await call('set_captions',{spans:[{clip:'c1',from:0,to:4}]});
    expect(ws.captionsAll).toBeUndefined();
    expect(said(ws as never)).toEqual(['c1:0','c1:1','c1:2','c1:3','c1:4']);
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
  test('set_captions places lines clear of the mouth from the eye finder\'s face box',async()=>{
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
    expect([...ys][0]!).toBeGreaterThan(0.68);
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
    expect(ws.doc!.tracks.captions[0]!.y!).toBeGreaterThan(0.68);
  });
});

// Real 16:9 webcam close-up (bold, 84 px, uppercase, outline 10 on 1920x1080): eye-finder boxes brow to chin,
// lower lip at ~0.73. Auto once sent these lines to the top of the frame about twenty times.
describe('16:9 close-up, real face boxes',()=>{
  const fs=84,H=1080,lh=fs*1.3/H,ink=((fs*1.3-fs*0.72)/2-10)/H;
  const wide=captionRoom({fontSize:fs},{width:1920,height:H});
  const bottom=wide.bottom-lh/2;
  const typical=[[0.183,0.845],[0.173,0.844],[0.135,0.808],[0.156,0.836],[0.147,0.881],[0.189,0.828]] as const;
  test('the usual boxes keep the bottom, moved before or not',()=>{
    for(const [top,bot] of typical)for(const prev of [undefined,0.889,0.21])
      expect(chooseCaptionY({h:lh,ink,room:wide,face:{top,bottom:bot},prev})).toBeCloseTo(bottom,3);
  });
  test('a lower head (box to 0.93): a step down under the mouth, never the top',()=>{
    for(const [top,bot] of [[0.21,0.902],[0.223,0.93],[0.23,0.971]] as const) {
      const y=chooseCaptionY({h:lh,ink,room:wide,face:{top,bottom:bot}});
      expect(y).toBeGreaterThan(bottom);
      expect(y+lh/2).toBeLessThanOrEqual(wide.floor+1e-9);
    }
  });
  test('the lower panel over the bottom: off it, over the brow, not under it',()=>{
    const y=chooseCaptionY({h:lh,ink,room:wide,face:{top:0.135,bottom:0.808},boxes:[{x:0.1,y:0.66,w:0.8,h:0.28}]});
    expect(y+lh/2).toBeLessThanOrEqual(0.135+0.62*(0.808-0.135));
  });
  test('a cut whose shots wobble between these boxes: low on screen, few moves, a panel only moves its own lines',()=>{
    const ref16=clipRefSchema.parse({...ref,width:1920,height:1080});
    const box=(t:number,b:number)=>({x:0.5,y:(t+b)/2,w:0.4,h:b-t});
    const shots=[box(0.183,0.845),box(0.21,0.902),box(0.173,0.844),box(0.135,0.808),box(0.223,0.93),box(0.147,0.881)];
    const index={segments:shots.map((f,i)=>seg(`S${i}`,i*10,i*10+10,f))};
    const j=job();
    const doc=buildCut({...j,clips:[{ref:ref16,words,index} as unknown as JobClip]},whole,
      {captions:whole,graphics:[{id:'how',clip:'c1',word:32,seconds:4,placement:'bottom',reason:'panel'}]});
    const g=doc.tracks.graphics[0]!,caps=doc.tracks.captions;
    const under=(c:{start:number;end:number})=>c.start<g.end&&c.end>g.start;
    expect(caps.filter(under).length).toBeGreaterThan(1);
    for(const c of caps)if(under(c))expect(c.y!).toBeLessThan(0.4);else expect(c.y!).toBeGreaterThan(0.75);
    let moves=0;
    for(let i=1;i<caps.length;i++)if(caps[i]!.y!==caps[i-1]!.y)moves++;
    expect(moves).toBeLessThanOrEqual(5);
    expect(CAPTION_HOLD).toBeGreaterThanOrEqual(4);
  });
});

describe('captions dodge every graphic by its measured box',()=>{
  // 4 frames of an 8x4 alpha grid; `on` cells drawn in `frames` of them.
  const grid=(on:[number,number][],frames=4)=>{const a=new Uint8Array(4*32);for(let f=0;f<frames;f++)for(const [x,y] of on)a[f*32+y*8+x]=255;return a;};
  test('inkBox: the drawn panel, as frame shares',()=>{
    expect(inkBox(grid([[5,1],[7,3]]),8,4)).toEqual({x:5/8,y:1/4,w:3/8,h:3/4});
  });
  test('inkShown: the frame nearest the middle with nearly all the ink, in seconds at 2 fps',()=>{
    // A panel that builds up over 6 frames, then holds: full from frame 3.
    const a=new Uint8Array(8*32);
    for(let f=0;f<8;f++)for(let i=0;i<Math.min(f+1,4)*4;i++)a[f*32+i]=255;
    expect(inkShown(a,8,4)).toBe(1.5);
    expect(inkShown(new Uint8Array(4*32),8,4)).toBeUndefined();
  });
  test('inkBox: nothing drawn, or a full card, gives no box',()=>{
    expect(inkBox(new Uint8Array(4*32),8,4)).toBeNull();
    expect(inkBox(grid([[0,0],[7,3]]),8,4)).toBeNull();
  });
  test('inkBox: a flash in one frame of many does not count',()=>{
    const a=grid([[5,1],[6,2]]);
    for(let f=0;f<4;f++)a[f*32]=0;
    const long=new Uint8Array(20*32);long.set(a);long[19*32+0]=255;
    expect(inkBox(long,8,4)).toEqual({x:5/8,y:1/4,w:2/8,h:2/4});
  });
  test('graphicArea: the measured box over the placement guess; a full card covers nothing to dodge',()=>{
    // Dec 11: the list was a full-frame render_graphic with its panel on the right; full meant no box.
    const box={x:0.69,y:0.13,w:0.28,h:0.54};
    expect(graphicArea({assetId:'g-list',placement:'full'},id=>id==='g-list'?box:undefined)).toEqual(box);
    expect(graphicArea({assetId:'g-card',placement:'full'},()=>null)).toBeNull();
    expect(graphicArea({assetId:'g-old',placement:'right'},()=>undefined)).toEqual({x:0.54,y:0.2,w:0.44,h:0.6});
    expect(graphicArea({assetId:'g-old',placement:'full'})).toBeNull();
  });
});
