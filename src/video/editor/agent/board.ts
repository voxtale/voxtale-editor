// Graphics whose parts land on words (Board elements, make_graphic beats, WordStack words).
// Drawn diagram boards (the Board scene): each element lands on its own word.
// Code turns those words into seconds from the board's start through the cut,
// so a recut that moves a word moves its element; an element whose word is cut
// is left out. Boards keep their cue words, so a later recut can tell which
// boards drifted and render them again.
import {outputTimes,snap,type EditDoc} from '@voxtale/editdoc';
import type {Job} from './cut';
import {resolveDrawing,type Drawing,type DrawingOverrides} from './sandbox/remotion/scenes/drawing';
import {PICTURE_KINDS,type BoardElement} from './sandbox/remotion/scenes/schemas';
import type {StyleUse} from '../styles/use';

/** Board scenes run up to this long; other scenes 15 s. */
export const BOARD_MAX_SECONDS=90;
export const SCENE_MAX_SECONDS=15;

/** A rendered board: what to render it again with, and the cue times it was rendered at. */
export interface BoardRecord {
  props:Record<string,unknown>;
  anchor:{clip:string;word:number};
  seconds:number;
  stills:number[];
  /** Seconds from the board start per element (null: its word was not in the cut). */
  times:(number|null)[];
}

/**
 * Seconds into a timed graphic (board or cued panel) when all of it is drawn:
 * just after its last part lands, kept clear of the exit fade. A frame taken
 * earlier shows a bare ground.
 */
export function cuedShown(times:(number|null)[],seconds:number):number {
  const last=Math.max(0,...times.filter((t):t is number=>t!==null));
  return Math.max(0,Math.min(seconds-0.45,last+0.9));
}

export interface Cued {elements:BoardElement[];times:(number|null)[];dropped:string[];late:string[]}

/** One timed part of a graphic: a spoken word (anchor clip, or `clip`), or fixed seconds from its start. */
export interface Cue {word?:number;clip?:string;at?:number}

/**
 * A template graphic (make_graphic) or a scene with word cues (WordStack `words`): what to render it again
 * with, and the cue times it rendered at, so a recut that moves its words renders it again like a board.
 */
export interface CuedRecord {
  kind:'template'|'scene';
  template?:unknown;
  scene?:{name:string;props:Record<string,unknown>};
  anchor:{clip:string;word:number};
  seconds:number;
  stills:number[];
  cues:Cue[];
  times:(number|null)[];
}

/** Every word id under a `word` or `subWord` key of a template, in order, once each. */
export function beatWords(x:unknown,out:number[]=[]):number[] {
  if(Array.isArray(x))x.forEach(v=>beatWords(v,out));
  else if(x&&typeof x==='object')for(const [k,v] of Object.entries(x)) {
    if((k==='word'||k==='subWord')&&typeof v==='number'){if(!out.includes(v))out.push(v);}
    else beatWords(v,out);
  }
  return out;
}

/**
 * Seconds into a graphic for each of its beat words, through the cut: word id -> seconds (null: cut).
 * A beat clock reads it, so the parts land on the words as they play in the edit, not in the raw footage.
 */
export function beatTimes(job:Job,doc:EditDoc|undefined,anchor:{clip:string;word:number},words:number[]):{cues:Cue[];times:(number|null)[];at:Map<number,number|null>} {
  const cues=words.map(word=>({word}));
  const times=cueTimes(job,doc,anchor,cues);
  return {cues,times,at:new Map(words.map((w,i)=>[w,times[i]??null]))};
}

const wordStart=(job:Job,clip:string,word:number)=>job.clips.find(c=>c.ref.id===clip)?.words.find(w=>w.id===word)?.start;

/**
 * Seconds from the board start for each element. In the cut when there is one and the anchor plays in it;
 * else from the source (anchor word to element word). An element with no word keeps its own `at` (default 0).
 */
export function cueTimes(job:Job,doc:EditDoc|undefined,anchor:{clip:string;word:number},elements:Cue[]):(number|null)[] {
  const a=wordStart(job,anchor.clip,anchor.word);
  if(a===undefined)throw new Error(`no word ${anchor.word} in ${anchor.clip}`);
  const a0=doc?outputTimes(doc,anchor.clip,a)[0]:undefined;
  return elements.map(e=>{
    if(e.word===undefined)return e.at??0;
    const clip=e.clip??anchor.clip,s=wordStart(job,clip,e.word);
    if(s===undefined)throw new Error(`cue: no word ${e.word} in ${clip}`);
    if(a0===undefined)return clip===anchor.clip?Math.max(0,+(s-a).toFixed(3)):(e.at??0);
    const t=outputTimes(doc!,clip,s)[0];
    return t===undefined?null:Math.max(0,+(snap(t,doc!.fps)-snap(a0,doc!.fps)).toFixed(3));
  });
}

/**
 * Every cue of a board, in order: one per element, then one per label word and motion word
 * (element order). The extras let a recut that moves a label or a motion word re-render the board.
 */
export function boardCues(elements:BoardElement[]):Cue[] {
  const main=elements.map(e=>({...(e.word!==undefined?{word:e.word}:{}),...(e.clip?{clip:e.clip}:{}),...(e.at!==undefined?{at:e.at}:{})}));
  const extra:Cue[]=[];
  for(const e of elements) {
    if(e.labelWord!==undefined)extra.push({word:e.labelWord,...(e.clip?{clip:e.clip}:{})});
    if(e.motion?.word!==undefined)extra.push({word:e.motion.word,...(e.motion.clip??e.clip?{clip:e.motion.clip??e.clip}:{})});
  }
  return [...main,...extra];
}

/**
 * Elements with `at` set from their words; those whose word is cut are left out, those past the end are named.
 * A group's part with no word and no `at` draws just after its group, in order. Parts of a group left out go too.
 * Label and motion words set `labelAt` and `motion.at`; one that is cut falls back (label with its shape, motion once drawn).
 */
export function cueBoard(job:Job,doc:EditDoc|undefined,anchor:{clip:string;word:number},elements:BoardElement[],seconds:number):Cued {
  const times=cueTimes(job,doc,anchor,boardCues(elements));
  const n=elements.length,own=times.slice(0,n);
  let x=n;
  const name=(e:BoardElement,i:number)=>e.id??`${e.kind} ${i+1}${e.text?` "${e.text.slice(0,30)}"`:''}`;
  const byId=new Map(elements.map((e,i)=>[e.id,i] as const).filter(([id])=>id));
  // Parts follow their group: drawn just after it, 0.15 s apart, unless they have their own cue.
  const order=new Map<string,number>();
  elements.forEach((e,i)=>{
    const g=e.in!==undefined?byId.get(e.in):undefined;
    if(g===undefined||g===i||e.word!==undefined||e.at!==undefined)return;
    const k=order.get(e.in!)??0;order.set(e.in!,k+1);
    const gt=own[g];
    own[i]=gt===null||gt===undefined?null:+(gt+0.15*(k+1)).toFixed(3);
  });
  const dropped:string[]=[],late:string[]=[],kept:BoardElement[]=[],gone=new Set<string>();
  elements.forEach((e,i)=>{
    let t=own[i];
    const extra=(w:number|undefined)=>w===undefined?undefined:times[x++];
    const label=extra(e.labelWord),motion=extra(e.motion?.word);
    if(e.in&&gone.has(e.in))t=null;
    if(t===null||t===undefined){dropped.push(name(e,i));if(e.id)gone.add(e.id);return;}
    if(t>seconds-0.4)late.push(`${name(e,i)} at ${t.toFixed(1)}s`);
    kept.push({...e,at:t,...(label!==undefined&&label!==null?{labelAt:Math.max(t,label)}:{}),
      ...(e.motion?{motion:{...e.motion,...(motion!==undefined&&motion!==null?{at:Math.max(t,motion)}:{})}}:{})});
  });
  // Arrows to an element that was left out go too.
  const ids=new Set(kept.map(e=>e.id).filter(Boolean));
  const ok=(ref?:string)=>!ref||/^\s*[\d.]+\s*,\s*[\d.]+\s*$/.test(ref)||ids.has(ref);
  const elementsKept=kept.filter(e=>e.kind!=='arrow'||(ok(e.from)&&ok(e.to)));
  return {elements:elementsKept,times,dropped,late};
}

const STOP=new Set('a an the and or but of to in on at for with by from as is are was were be been it its this that these those you your we our they their i my me he she him her them so if then than not no do does did can will just into out up down over about very more most less all any some each every one what which who how why when where there here have has had get got'.split(' '));
/** Content words of a text, lower case, plural s dropped. */
export function contentWords(text:string):string[] {
  return (text.toLowerCase().match(/[a-z0-9']+/g)??[]).map(w=>w.replace(/'s$/,'')).filter(w=>w.length>1&&!STOP.has(w)).map(w=>w.length>3&&w.endsWith('s')&&!w.endsWith('ss')?w.slice(0,-1):w);
}

/**
 * Why a board may only repeat the captions (warnings, never errors): no picture in it at all (text, boxes
 * and pills only), or its words mostly the ones spoken around it. `spoken`: the words said while it is up.
 */
export function boardLint(elements:BoardElement[],spoken:string):string[] {
  const out:string[]=[];
  const pictures=new Set(PICTURE_KINDS as readonly string[]);
  if(elements.length&&!elements.some(e=>pictures.has(e.kind)))out.push('only text boxes and pills: draw the idea (paths, circles, groups, a figure, motion); see editing_guide "Picture the idea"');
  const ids=new Map(elements.filter(e=>e.id).map(e=>[e.id!,e]));
  for(const e of elements) {
    const m=e.motion,name=e.id??e.kind;
    if(m?.type==='follow'&&!m.along&&!m.points?.length&&!m.d)out.push(`${name}: follow needs a track: along (a path, circle or gear id), points or d`);
    if(m?.along&&!['path','circle','gear'].includes(ids.get(m.along)?.kind??''))out.push(`${name}: follow along "${m.along}" is not a path, circle or gear id`);
    if(e.mesh&&ids.get(e.mesh)?.kind!=='gear')out.push(`${name}: mesh "${e.mesh}" is not a gear id`);
  }
  const said=new Set(contentWords(spoken));
  const words=[...new Set(elements.flatMap(e=>contentWords([e.text,e.sub,...(e.lines??[])].filter(Boolean).join(' '))))];
  if(said.size&&words.length>=4) {
    const echo=words.filter(w=>said.has(w)).length/words.length;
    if(echo>=0.6)out.push(`${Math.round(echo*100)}% of its words are the ones spoken over it: it repeats the captions; picture the idea instead of writing it`);
  }
  return out;
}

/** Where an edit's drawing look comes from, lowest first: the folder pointer's, then the edit style's, then the edit's own (set_drawing scope project). */
export function styleLayers(use:StyleUse|undefined,project?:DrawingOverrides):DrawingOverrides[] {
  return [...use?.drawing??[],...(project?[project]:[])];
}

/** The board's look: preset < brand < folder pointer < edit style < this edit's own drawing < the board's own `style` prop. */
export function boardTokens(use:StyleUse|undefined,own:DrawingOverrides|undefined,project?:DrawingOverrides):{tokens:Drawing;brandFonts:{family:string;file:string}[]} {
  const files=use?.graphics?.files??[],font=(f?:string)=>f&&files.some(x=>x.name===f)?f:undefined;
  const heading=font(use?.brandFonts?.heading),body=font(use?.brandFonts?.body);
  const brandFonts=[...(heading?[{family:'BrandHeading',file:`brand/${heading}`}]:[]),...(body?[{family:'BrandBody',file:`brand/${body}`}]:[])];
  const tokens=resolveDrawing([...styleLayers(use,project),own],{...(use?.brandColors?{colors:use.brandColors}:{}),fonts:{...(heading?{heading:'BrandHeading'}:{}),...(body?{body:'BrandBody'}:{})}});
  return {tokens,brandFonts};
}

/** Boards, templates and cued scenes whose cue times the current cut has moved (more than a frame) since they rendered. */
export function driftedBoards(job:Job,doc:EditDoc|undefined,boards:Record<string,{board?:BoardRecord;cued?:CuedRecord}>):{id:string;moved:number;cut:number}[] {
  const out:{id:string;moved:number;cut:number}[]=[];
  for(const [id,g] of Object.entries(boards)) {
    const b=g.board??g.cued;
    if(!b)continue;
    let now:(number|null)[];
    try {now=cueTimes(job,doc,b.anchor,g.board?boardCues((g.board.props.elements??[]) as BoardElement[]):g.cued!.cues);} catch {continue;}
    let moved=0,cut=0;
    now.forEach((t,i)=>{const was=b.times[i];if(t===null&&was!==null)cut++;else if(t!==null&&(was===null||was===undefined||Math.abs(t-was)>1/30+1e-6))moved++;});
    if(moved||cut)out.push({id,moved,cut});
  }
  return out;
}

export const driftText=(d:{id:string;moved:number;cut:number}[])=>d.length
  ?`Graphics the recut moved: ${d.map(x=>`${x.id} (${[x.moved?`${x.moved} part(s) moved`:'',x.cut?`${x.cut} cut`:''].filter(Boolean).join(', ')})`).join('; ')}. render re-renders them to follow their words; the same make_graphic or render_scene call does it now, with stills.`
  :'';
