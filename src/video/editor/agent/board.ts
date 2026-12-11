// Graphics whose parts land on words (Board elements, make_graphic beats, WordStack words).
// Drawn diagram boards (the Board scene): each element lands on its own word.
// Code turns those words into seconds from the board's start through the cut,
// so a recut that moves a word moves its element; an element whose word is cut
// is left out. Boards keep their cue words, so a later recut can tell which
// boards drifted and render them again.
import {outputTimes,snap,type EditDoc} from '@voxtale/editdoc';
import type {Job} from './cut';
import {resolveDrawing,type Drawing,type DrawingOverrides} from './sandbox/remotion/scenes/drawing';
import type {BoardElement} from './sandbox/remotion/scenes/schemas';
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

/** Elements with `at` set from their words; those whose word is cut are left out, those past the end are named. */
export function cueBoard(job:Job,doc:EditDoc|undefined,anchor:{clip:string;word:number},elements:BoardElement[],seconds:number):Cued {
  const times=cueTimes(job,doc,anchor,elements);
  const name=(e:BoardElement,i:number)=>e.id??`${e.kind} ${i+1}${e.text?` "${e.text.slice(0,30)}"`:''}`;
  const dropped:string[]=[],late:string[]=[],kept:BoardElement[]=[];
  elements.forEach((e,i)=>{
    const t=times[i];
    if(t===null||t===undefined){dropped.push(name(e,i));return;}
    if(t>seconds-0.4)late.push(`${name(e,i)} at ${t.toFixed(1)}s`);
    kept.push({...e,at:t});
  });
  // Arrows to an element that was left out go too.
  const ids=new Set(kept.map(e=>e.id).filter(Boolean));
  const ok=(ref?:string)=>!ref||/^\s*[\d.]+\s*,\s*[\d.]+\s*$/.test(ref)||ids.has(ref);
  const elementsKept=kept.filter(e=>e.kind!=='arrow'||(ok(e.from)&&ok(e.to)));
  return {elements:elementsKept,times,dropped,late};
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
    try {now=cueTimes(job,doc,b.anchor,g.board?(g.board.props.elements??[]) as BoardElement[]:g.cued!.cues);} catch {continue;}
    let moved=0,cut=0;
    now.forEach((t,i)=>{const was=b.times[i];if(t===null&&was!==null)cut++;else if(t!==null&&(was===null||was===undefined||Math.abs(t-was)>1/30+1e-6))moved++;});
    if(moved||cut)out.push({id,moved,cut});
  }
  return out;
}

export const driftText=(d:{id:string;moved:number;cut:number}[])=>d.length
  ?`Graphics the recut moved: ${d.map(x=>`${x.id} (${[x.moved?`${x.moved} part(s) moved`:'',x.cut?`${x.cut} cut`:''].filter(Boolean).join(', ')})`).join('; ')}. render re-renders them to follow their words; the same make_graphic or render_scene call does it now, with stills.`
  :'';
