import {describe,expect,test} from 'bun:test';
import {mkdtemp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {applyStagePatch,newEditDoc,packSequence,type ARollItem,type ClipRef,type EditDoc} from '@voxtale/editdoc';
import {existsSync} from 'node:fs';
import {beatTimes,beatWords,boardCues,boardLint,boardTokens,cueBoard,cuedShown,driftedBoards} from '../src/video/editor/agent/board';
import {followAt,gearDepth,gearPath,gearPitch,gearRatio,mapPath,meshGear,motionAt,pointsPath,stickFigure,track,trackPoint,type Gear} from '../src/video/editor/agent/sandbox/remotion/scenes/picture';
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

describe('pictures on a board',()=>{
  test('mapPath moves a 100 box path into place, relative and H/V made absolute, arcs scaled',()=>{
    expect(mapPath('M0 0L100 100',10,20,200,50)).toBe('M10 20L210 70');
    expect(mapPath('m10 10h20v20z',0,0,100,100)).toBe('M10 10L30 10L30 30Z');
    expect(mapPath('M0 50A50 50 0 0 1 100 50',0,0,200,100)).toBe('M0 50A100 50 0 0 1 200 50');
  });
  test('pointsPath: straight, closed, or smooth through every point',()=>{
    expect(pointsPath([[0,0],[10,0],[10,10]],{closed:true})).toBe('M0 0L10 0L10 10Z');
    const c=pointsPath([[0,0],[50,40],[100,0]],{curve:true});
    expect(c.startsWith('M0 0C')).toBe(true);
    expect(c).toContain(' 50 40C');
    expect(c.endsWith(' 100 0')).toBe(true);
    expect(pointsPath([[1,1]])).toBe('');
  });
  test('motion is a function of time only, rests before it starts, and stops after its count',()=>{
    const m={type:'spin' as const,every:4};
    expect(motionAt(m,1.3,720,3)).toEqual(motionAt(m,1.3,720,3));
    expect(motionAt(m,1,720,0).rotate).toBeCloseTo(90,0);
    expect(motionAt({type:'bob'},-1,720,0)).toMatchObject({x:0,y:0,rotate:0,scale:1,opacity:1});
    const slide={type:'slide' as const,dx:300,every:2,delay:1};
    expect(motionAt(slide,0.5,720,0).opacity).toBe(0);
    expect(motionAt(slide,2,720,0).x).toBeGreaterThan(100);
    const counted={type:'pulse' as const,every:1,times:2};
    expect(motionAt(counted,5.3,720,0).scale).toBe(1);
    expect(motionAt({type:'bubble'},0.4,720,0).bubbles.length).toBeGreaterThan(0);
  });
  test('a figure turns its arms about the shoulder; its paths never change',()=>{
    const a=stickFigure(100,100,200,'work'),b=stickFigure(100,100,200,'work');
    expect(a).toEqual(b);
    expect(a.follow[0]).not.toBe(a.follow[1]);
    expect(stickFigure(100,100,200,'wave').right).not.toBe(a.right);
  });
});

describe('follow and gears',()=>{
  test('a track measures its length and faces along each piece; a closed one wraps',()=>{
    const open=track('M0 0L100 0L100 50');
    expect(open.total).toBe(150);
    expect(trackPoint(open,50)).toEqual({x:50,y:0,angle:0});
    expect(trackPoint(open,125)).toMatchObject({x:100,y:25,angle:90});
    expect(trackPoint(open,999)).toMatchObject({x:100,y:50});
    const loop=track('M0 0L100 0L100 100L0 100Z');
    expect(loop.closed).toBe(true);
    expect(loop.total).toBe(400);
    expect(trackPoint(loop,450)).toMatchObject({x:50,y:0});
    // An arc flattens: a circle of radius 50 is about 314 px round.
    expect(track('M0 50A50 50 0 1 0 100 50A50 50 0 1 0 0 50Z').total).toBeCloseTo(Math.PI*100,-1);
  });
  test('a ride is a function of time: laps, a train of copies, a gap, and a counted run that rests',()=>{
    expect(followAt({every:4},1,400,true)).toEqual([{s:100,opacity:1}]);
    // Speed in px/s sets the lap: 200 px at 100 px/s is a 2 s lap.
    expect(followAt({speed:100},1,200,true)[0]!.s).toBeCloseTo(100,6);
    // Copies spread evenly round the lap.
    expect(followAt({every:4,copies:4},0,400,true).map(c=>c.s)).toEqual([0,100,200,300]);
    // An open loop fades at its ends; a closed one does not.
    expect(followAt({every:4},0.01,400,false)[0]!.opacity).toBeLessThan(0.1);
    expect(followAt({every:4},2,400,false)[0]!.opacity).toBe(1);
    // With a gap, a later copy hides until its turn.
    const g=followAt({every:4,copies:3,gap:1},0.5,400,false);
    expect(g.map(c=>c.opacity>0)).toEqual([true,false,false]);
    // Once along, then it rests at the end.
    expect(followAt({every:2,times:1},5,300,false)).toEqual([{s:300,opacity:1}]);
    expect(followAt({every:2,times:1},1,300,false)[0]!.s).toBeCloseTo(150,6);
    // Before it starts it waits at the start.
    expect(followAt({every:2,delay:1},0,300,false)[0]!.s).toBe(0);
  });
  test('gear: teeth round the rim, a hole, depth by teeth',()=>{
    const g:Gear={cx:100,cy:100,r:50,teeth:10,depth:12,phase:0};
    const d=gearPath(g);
    expect(flatten(d).length).toBe(2);
    expect(flatten(d)[0]!.pts.length).toBe(40);
    expect(gearPitch(g)).toBe(44);
    expect(gearDepth(50,8)).toBe(15);
    expect(gearDepth(50,40)).toBeLessThan(6);
  });
  test('a meshed gear sits the pitch radii away, a tooth in its partner\'s gap, turning the other way at the ratio',()=>{
    const a:Gear={cx:100,cy:100,r:50,teeth:12,depth:10,phase:0.13};
    const frac=(g:Gear,ang:number)=>((((ang-g.phase)/(2*Math.PI/g.teeth))%1)+1)%1;
    for(const [teeth,angle] of [[24,0],[8,90],[12,-35]] as const) {
      const b=meshGear(a,teeth,angle),phi=angle*Math.PI/180;
      expect(gearPitch(b)).toBeCloseTo(gearPitch(a)*teeth/12,6);
      expect(Math.hypot(b.cx-a.cx,b.cy-a.cy)).toBeCloseTo(gearPitch(a)+gearPitch(b),6);
      expect(b.depth).toBe(a.depth);
      // Teeth line up: where a has a tooth's share f at the contact, b has a gap (f + 1/2) facing it.
      const fa=frac(a,phi),fb=frac(b,phi+Math.PI);
      expect(((fa+fb)%1+1)%1).toBeCloseTo(0.5,6);
      // Turning a by any angle and b by ratio times it keeps them meshed.
      const turn=0.37,a2={...a,phase:a.phase+turn},b2={...b,phase:b.phase+turn*gearRatio(12,teeth)};
      expect((((frac(a2,phi)+frac(b2,phi+Math.PI))%1)+1)%1).toBeCloseTo(0.5,6);
    }
    expect(gearRatio(12,24)).toBe(-0.5);
  });
  test('lint: a follow with no track, or naming no path, and a mesh naming no gear',()=>{
    const els:BoardElement[]=[{kind:'gear',id:'g1'},{kind:'gear',id:'g2',mesh:'nope'},{kind:'circle',id:'belt'},
      {kind:'box',id:'u',motion:{type:'follow'}},{kind:'box',id:'v',motion:{type:'follow',along:'u'}},{kind:'box',id:'w',motion:{type:'follow',along:'belt',copies:4}}];
    expect(boardLint(els,'')).toEqual(['g2: mesh "nope" is not a gear id','u: follow needs a track: along (a path, circle or gear id), points or d','v: follow along "u" is not a path, circle or gear id']);
  });
});

describe('picture cues',()=>{
  const pic:BoardElement[]=[
    {kind:'group',id:'g',x:0.1,y:0.1,w:0.4,h:0.4,word:3},
    {kind:'path',in:'g',points:[[0,0],[1,1]]},
    {kind:'circle',in:'g',x:0.5,y:0.5,w:0.2},
    {kind:'path',in:'g',points:[[0,1],[1,0]],word:9},
    {kind:'icon',icon:'bulb',x:0.6,y:0.2,w:0.1,text:'idea',word:5,labelWord:7,motion:{type:'pulse',word:8}},
  ];
  test('parts follow their group, labels and motion land on their own words',()=>{
    const r=cueBoard(job,undefined,{clip:'cam',word:1},pic,12);
    expect(r.elements.map(e=>e.at)).toEqual([2,2.15,2.3,8,4]);
    expect(r.elements[4]!.labelAt).toBe(6);
    expect(r.elements[4]!.motion?.at).toBe(7);
    expect(boardCues(pic).length).toBe(7);
  });
  test('a cut group takes its parts with it; a cut label or motion word falls back',()=>{
    const r=cueBoard(job,cut([[0.5,2.5],[3.8,12]]),{clip:'cam',word:1},pic,12);
    expect(r.dropped).toEqual(['g','path 2','circle 3','path 4']);
    expect(r.elements.map(e=>e.kind)).toEqual(['icon']);
    const r2=cueBoard(job,cut([[0.5,6.5],[7.8,12]]),{clip:'cam',word:1},pic,12);
    const icon=r2.elements.find(e=>e.kind==='icon')!;
    expect(icon.labelAt).toBeUndefined();
    expect(icon.motion?.at).toBeDefined();
  });
  test('a moved motion word makes the board drift',()=>{
    const r=cueBoard(job,undefined,{clip:'cam',word:1},pic,12);
    const g={b:{board:{props:{elements:pic},anchor:{clip:'cam',word:1},seconds:12,stills:[],times:r.times}}};
    expect(driftedBoards(job,undefined,g)).toEqual([]);
    expect(driftedBoards(job,cut([[0.5,7.5],[7.9,12]]),g).length).toBe(1);
  });
});

describe('board lint',()=>{
  test('boxes holding the spoken words warn; a picture with few words does not',()=>{
    const spoken='a factory makes the same thing many units and a lab is never the same twice';
    const boxes:BoardElement[]=[{kind:'box',text:'Factory',sub:'same thing, many units'},{kind:'box',text:'Lab',sub:'never the same twice'}];
    const w=boardLint(boxes,spoken);
    expect(w.length).toBe(2);
    expect(w[0]).toContain('only text boxes');
    expect(w[1]).toContain('repeats the captions');
    const picture:BoardElement[]=[{kind:'path',points:[[0,0],[1,0]]},{kind:'icon',icon:'flask'},{kind:'text',text:'x1,000'}];
    expect(boardLint(picture,spoken)).toEqual([]);
    expect(boardLint([],spoken)).toEqual([]);
  });
});
