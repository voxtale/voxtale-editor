import {describe,expect,test} from 'bun:test';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyStagePatch,newEditDoc,packSequence,type ARollItem,type ClipRef,type EditDoc} from '@voxtale/editdoc';
import {existsSync} from 'node:fs';
import {beatTimes,beatWords,boardTokens,cueBoard,cuedShown,driftedBoards} from '../src/video/editor/agent/board';
import {bounds,flatten,hatchPath,roughPaths} from '../src/video/editor/agent/sandbox/remotion/scenes/rough';
import type {Workspace} from '../src/video/editor/agent/tools';
import {styleTools} from '../src/video/editor/local-mcp/style-tools';
import {BUNDLED_FONTS} from '../src/video/fonts';
import {checkScene} from '../src/video/editor/agent/scene-check';
import type {Job} from '../src/video/editor/agent/cut';
import {contrast,PRESETS,resolveDrawing} from '../src/video/editor/agent/sandbox/remotion/scenes/drawing';
import {BUILTIN_SCENES,type BoardElement} from '../src/video/editor/agent/sandbox/remotion/scenes/schemas';
import {findPointer,writePointer} from '../src/video/editor/styles/pointer';

const clip=(id:string):ClipRef=>({id,hash:'a'.repeat(64),name:`${id}.mp4`,kind:'video',role:'a-roll',roleSource:'creator',duration:60,hasAudio:true,timecodeStart:0});
const aroll=(id:string,inS:number,outS:number):ARollItem=>({id,clipId:'cam',in:inS,out:outS,start:0,end:outS-inS,owner:'agent',status:'applied',gainDb:0});
// Words 1..20 on cam, one a second from 1 s.
const job={id:'e',name:'e',clips:[{ref:clip('cam'),words:Array.from({length:20},(_,i)=>({id:i+1,text:`w${i+1}`,start:i+1,end:i+1.5}))}]} as unknown as Job;
function cut(spans:[number,number][]):EditDoc {
  const doc=newEditDoc({id:'e',name:'e',clips:[clip('cam')]});
  const items=packSequence(spans.map(([a,b],i)=>aroll(`a${i}`,a,b)),doc.fps);
  return applyStagePatch(doc,{stage:'assembly',tracks:{'a-roll':{upsert:items}},stamp:{at:'2026-12-06T00:00:00.000Z',prompts:{}}}).doc;
}
const els:BoardElement[]=[
  {kind:'title',text:'T',word:1},
  {kind:'box',id:'a',text:'a',word:3},
  {kind:'box',id:'b',text:'b',word:8},
  {kind:'arrow',from:'a',to:'b',word:9},
  {kind:'text',text:'fixed',at:0.5},
];

describe('board cues',()=>{
  test('no cut: seconds from the anchor word in the source',()=>{
    const r=cueBoard(job,undefined,{clip:'cam',word:1},els,12);
    expect(r.elements.map(e=>e.at)).toEqual([0,2,7,8,0.5]);
    expect(r.dropped).toEqual([]);
  });
  test('a recut moves elements with their words; a cut word drops its element and arrows to it',()=>{
    // Keep 0.5-4.5 s and 7.5-12 s: words 5-7 go, word 8 lands 3 s earlier.
    const r=cueBoard(job,cut([[0.5,4.5],[7.5,12]]),{clip:'cam',word:1},els,12);
    expect(r.elements.find(e=>e.id==='b')!.at).toBeCloseTo(4,5);
    const r2=cueBoard(job,cut([[0.5,4.5],[8.8,12]]),{clip:'cam',word:1},els,12);
    expect(r2.dropped).toEqual(['b']);
    expect(r2.elements.some(e=>e.kind==='arrow')).toBe(false);
    expect(r2.elements.length).toBe(3);
  });
  test('names elements that land after the board ends',()=>{
    expect(cueBoard(job,undefined,{clip:'cam',word:1},els,6).late.join()).toContain('b at 7.0s');
  });
  test('drift: a recut after the render is noticed',()=>{
    const r=cueBoard(job,undefined,{clip:'cam',word:1},els,12);
    const boards={g1:{board:{props:{elements:els},anchor:{clip:'cam',word:1},seconds:12,stills:[],times:r.times}}};
    expect(driftedBoards(job,undefined,boards)).toEqual([]);
    expect(driftedBoards(job,cut([[0.5,4.5],[7.5,12]]),boards)).toEqual([{id:'g1',moved:2,cut:0}]);
  });
});

describe('drawing tokens',()=>{
  test('blueprint is the default; the last preset set wins',()=>{
    expect(resolveDrawing([]).preset).toBe('blueprint');
    expect(resolveDrawing([{preset:'paper'},{preset:'neon'}]).preset).toBe('neon');
  });
  test('precedence: preset < brand < style layer < the board\'s own style',()=>{
    const brand={colors:{accent:'#ff8800',background:'#101010'}};
    expect(resolveDrawing([],brand).palette.accent).toBe('#ff8800');
    expect(resolveDrawing([],brand).board.background).toBe('#101010');
    expect(resolveDrawing([{palette:{accent:'#22ccff'}}],brand).palette.accent).toBe('#22ccff');
    expect(resolveDrawing([{palette:{accent:'#22ccff'}},{palette:{accent:'#ffee00'}}],brand).palette.accent).toBe('#ffee00');
    expect(resolveDrawing([{stroke:{width:6}}]).stroke).toEqual({...PRESETS.blueprint.stroke,width:6});
  });
  test('contrast is fixed: dark ink on a dark board is lifted',()=>{
    const d=resolveDrawing([{palette:{ink:'#1a2a3a'}}]);
    expect(contrast(d.palette.ink,d.board.background)).toBeGreaterThanOrEqual(4.5);
  });
  test('boardTokens: edit style drawing and brand fonts that exist as files',()=>{
    const use={slug:'s',dir:'/x',lines:[],rules:[],drawing:[{preset:'editorial' as const}],brandFonts:{heading:'H.ttf',body:'missing.ttf'},
      graphics:{files:[{name:'H.ttf',path:'/x/brand/H.ttf'}]}} as never;
    const r=boardTokens(use,{radius:12});
    expect(r.tokens.preset).toBe('editorial');
    expect(r.tokens.radius).toBe(12);
    expect(r.tokens.fonts.title).toBe('BrandHeading');
    expect(r.tokens.fonts.label).toBe(PRESETS.editorial.fonts.label);
    expect(r.brandFonts).toEqual([{family:'BrandHeading',file:'brand/H.ttf'}]);
  });
  test('the Board defaults parse',()=>{
    expect(BUILTIN_SCENES.Board.schema.safeParse(BUILTIN_SCENES.Board.defaults).success).toBe(true);
  });
  test('scenes may import ./draw',()=>{
    const src=`import {DrawBoard, Box} from './draw';
import {z} from './kit';
import type {SceneBase} from './types';
export const schema = z.object({});
export const defaultProps: z.infer<typeof schema> = {};
export default function Scene(p: z.infer<typeof schema> & SceneBase) {
  return <DrawBoard durationFrames={p.durationFrames}><Box x={100} y={100} w={300} h={200} label="a" at={0} /></DrawBoard>;
}`;
    expect(checkScene(src)).toMatchObject({ok:true,errors:[]});
  },30_000);
});

describe('folder pointer',()=>{
  test('found walking up from a nested footage folder; other keys kept on write',async()=>{
    const root=await mkdtemp(join(tmpdir(),'vt-pointer-')),deep=join(root,'ep1','raw');
    await mkdir(deep,{recursive:true});
    expect(await findPointer(deep)).toBeUndefined();
    await writeFile(join(root,'voxtale-editor.json'),JSON.stringify({note:'keep'}));
    expect(await findPointer(deep)).toBeUndefined();
    const file=await writePointer(root,'my-channel');
    expect(await findPointer(deep)).toEqual({file,style:'my-channel'});
    expect(JSON.parse(await readFile(file,'utf8'))).toEqual({note:'keep',style:'my-channel'});
  });
});

describe('graphic beats through the cut',()=>{
  test('beatWords finds every word and subWord, once, in order',()=>{
    expect(beatWords({left:{word:3},right:{word:8,items:[{word:9},{word:3}]},title:{subWord:2}})).toEqual([3,8,9,2]);
  });
  test('a compare side lands on its word in the edit, not in the raw footage',()=>{
    // Dec 11: "Lab" was cued on raw time and landed 2.5 s late. Words 5-7 cut: word 8 plays 3 s earlier.
    const raw=beatTimes(job,undefined,{clip:'cam',word:1},[3,8]);
    expect(raw.times).toEqual([2,7]);
    const r=beatTimes(job,cut([[0.5,4.5],[7.5,12]]),{clip:'cam',word:1},[3,8,6]);
    expect(r.times[0]).toBeCloseTo(2,5);
    expect(r.times[1]).toBeCloseTo(4,5);
    expect(r.at.get(6)).toBeNull();
  });
  test('a recut moves a template or scene: drift names it',()=>{
    const cued={kind:'template' as const,anchor:{clip:'cam',word:1},seconds:10,stills:[],cues:[{word:3},{word:8}],times:[2,7]};
    expect(driftedBoards(job,undefined,{g2:{cued}})).toEqual([]);
    expect(driftedBoards(job,cut([[0.5,4.5],[7.5,12]]),{g2:{cued}})).toEqual([{id:'g2',moved:1,cut:0}]);
  });
});

test('WordStack takes word ids for its beats (code turns them into times through the cut)',()=>{
  const p=BUILTIN_SCENES.WordStack.schema.safeParse({...BUILTIN_SCENES.WordStack.defaults,words:[3,8,9]});
  expect(p.success).toBe(true);
  expect(BUILTIN_SCENES.WordStack.schema.safeParse({...BUILTIN_SCENES.WordStack.defaults,words:[1.5]}).success).toBe(false);
});

describe('hand-drawn look',()=>{
  test('sketch is a preset: rough strokes, hachure fill, Kalam lettering; blueprint stays the default',()=>{
    const d=resolveDrawing([{preset:'sketch'}]);
    expect(d.stroke.style).toBe('rough');
    expect(d.fill).toBe('hachure');
    expect(d.fonts.title).toBe('Kalam');
    expect(resolveDrawing([]).preset).toBe('blueprint');
    // rough works on any preset.
    expect(resolveDrawing([{preset:'neon'},{stroke:{style:'rough'}}]).stroke.style).toBe('rough');
    expect(BUILTIN_SCENES.Board.schema.safeParse({...BUILTIN_SCENES.Board.defaults,style:{preset:'sketch',fill:'scribble'}}).success).toBe(true);
  });
  test('Kalam ships with the renderer, under its OFL',()=>{
    for(const f of ['Kalam-Regular.ttf','Kalam-Bold.ttf','OFL-Kalam.txt'])expect(existsSync(join(import.meta.dir,'..','apps','editor-mcp','fonts',f))).toBe(true);
    expect(BUNDLED_FONTS.some(f=>f.family==='Kalam')).toBe(true);
  });
  test('flatten reads lines, curves and arcs, closed or open',()=>{
    const [box]=flatten('M10 10 H110 V60 H10 Z');
    expect(box!.closed).toBe(true);
    expect(box!.pts[0]).toEqual([10,10]);
    expect(box!.pts).toContainEqual([110,60]);
    const [arc]=flatten('M0 0 A50 50 0 0 1 100 0');
    expect(arc!.closed).toBe(false);
    // The half circle bulges 50 px off its chord.
    expect(Math.max(...arc!.pts.map(([,y])=>Math.abs(y)))).toBeCloseTo(50,0);
  });
  test('rough strokes: two passes, the same every frame, a new shape a new wobble',()=>{
    const d='M10 10 L300 10 L300 200 Z';
    const a=roughPaths(d),b=roughPaths(d);
    expect(a).toHaveLength(2);
    expect(a).toEqual(b);
    expect(a[0]).not.toBe(a[1]);
    expect(roughPaths('M10 10 L300 12 L300 200 Z')[0]).not.toBe(a[0]);
    // The wobble, and the closing stroke's overrun past its start, stay near the shape.
    const pts=a.flatMap(p=>[...p.matchAll(/-?\d+(?:\.\d+)?/g)].map(m=>+m[0]));
    expect(Math.min(...pts)).toBeGreaterThan(-20);
    expect(Math.max(...pts)).toBeLessThan(320);
  });
  test('hatch fills the box in parallel lines; scribble is one zigzag path',()=>{
    const box={x:0,y:0,w:200,h:100};
    const h=hatchPath(box);
    expect((h.match(/M/g)??[]).length).toBeGreaterThan(5);
    expect(hatchPath(box)).toBe(h);
    const s=hatchPath(box,{kind:'scribble'});
    expect((s.match(/M/g)??[]).length).toBe(1);
    expect(bounds('M0 0 L200 100').w).toBe(200);
  });
});

describe('a board is watched once drawn',()=>{
  test('cuedShown: just after the last part lands, clear of the exit',()=>{
    expect(cuedShown([0.2,1.5,null,2.4],8)).toBeCloseTo(3.3,6);
    expect(cuedShown([0.2,7.5],8)).toBeCloseTo(7.55,6);
    expect(cuedShown([],4)).toBeCloseTo(0.9,6);
  });
});

describe('drawing look per project',()=>{
  test('boardTokens: this edit\'s own drawing over the style\'s, under the board\'s own style',()=>{
    const use={slug:'s',dir:'/x',lines:[],rules:[],drawing:[{preset:'editorial' as const,radius:4}]} as never;
    expect(boardTokens(use,undefined,{preset:'sketch'}).tokens.preset).toBe('sketch');
    expect(boardTokens(use,undefined,{radius:20}).tokens).toMatchObject({preset:'editorial',radius:20});
    expect(boardTokens(use,{preset:'neon'},{preset:'sketch'}).tokens.preset).toBe('neon');
    expect(boardTokens(undefined,undefined,{preset:'paper'}).tokens.preset).toBe('paper');
  });
  test('set_drawing keeps the look in the open edit by default; naming a style changes the style',async()=>{
    const root=await mkdtemp(join(tmpdir(),'draw-scope-'));
    let kept=0;
    const ws={job:{id:'j',name:'J',clips:[]}} as never as Workspace;
    const tools=styleTools({root:async()=>root,current:()=>({ws,keep:async()=>{kept++;}})});
    const run=(args:object)=>tools.find(t=>t.name==='set_drawing')!.run(args as never,{progress:()=>{}} as never);
    const r=await run({preset:'sketch'});
    expect(r.isError).toBeFalsy();
    expect(r.text).toContain('Drawing of this edit');
    expect(ws.job.drawing).toEqual({preset:'sketch'});
    expect(kept).toBe(1);
    await run({stroke:{width:4}});
    expect(ws.job.drawing).toEqual({preset:'sketch',stroke:{width:4}});
    // No style folder behind this edit: the style scope says so.
    expect((await run({scope:'style',preset:'neon'})).isError).toBe(true);
    // No edit open: the project scope cannot be kept.
    const none=styleTools({root:async()=>root,current:()=>undefined});
    expect((await none.find(t=>t.name==='set_drawing')!.run({preset:'paper'} as never,{progress:()=>{}} as never)).isError).toBe(true);
  });
});
