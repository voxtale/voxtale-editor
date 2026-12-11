// Where to look after an edit: the output seconds at which the edit now looks
// different from the version the agent last watched. Framing first (a zoom or
// footage shot added or changed: the costliest to get wrong), then text and
// graphics just after their entrance, then the caption look mid-line. Items
// match by what they are and where, not by id, so a rebuild that renames
// items without changing them is not a change. Pure: no I/O.
import {shown,type EditDoc} from '@voxtale/editdoc';

export interface Moment {
  /** Output second. */
  t:number;
  /** 0 framing, 1 text and graphics, 2 captions. */
  rank:0|1|2;
  why:string;
}

/** Most frames one check looks at. */
export const CHANGED_MAX=6;
/** Two moments closer than this are one frame. */
const NEAR=0.3;
/** Seconds after an entrance the frame is taken: the item has finished animating in by then on every template. */
const SETTLED=0.8;

const r2=(x:number)=>Math.round(x*100)/100;
const key=(o:Record<string,unknown>,fields:string[])=>JSON.stringify(fields.map(f=>{const v=o[f];return typeof v==='number'?r2(v):v??null;}));

function fresh<T extends {start:number;end:number;status:string}>(before:T[]|undefined,after:T[],fields:string[]):T[] {
  const was=new Set(shown(before??[]).map(i=>key(i as Record<string,unknown>,fields)));
  return shown(after).filter(i=>!was.has(key(i as Record<string,unknown>,fields)));
}

const ZOOM=['start','end','scale','x','y','panTo','easeIn','easeOut'];
const BROLL=['start','end','clipId','in','fit','crop','pip','speed','opacity'];
const TEXT=['start','end','template','text','subtext','position','look'];
const GRAPHIC=['start','end','assetId','assetRevision','placement'];
const CAPTION=['start','end','text'];

/** The changed moments of `after` against `before` (none = the agent has not watched yet: everything counts). */
export function changedMoments(before:EditDoc|undefined,after:EditDoc,max=CHANGED_MAX,shownAt?:(assetId:string)=>number|undefined):Moment[] {
  const end=Math.max(0,...after.tracks['a-roll'].map(i=>i.end),...after.tracks.voiceover.map(i=>i.end));
  const inCut=(t:number)=>t>=0&&t<end-1e-3;
  const out:Moment[]=[];
  for(const z of fresh(before?.tracks.zoom,after.tracks.zoom,ZOOM)) {
    // Mid-hold: past the ease in, before the ease out.
    const a=z.start+Math.min(z.easeIn,(z.end-z.start)/2),b=z.end-Math.min(z.easeOut,(z.end-z.start)/2);
    out.push({t:(a+b)/2,rank:0,why:`zoom ${z.scale.toFixed(2)}x ${z.start.toFixed(1)}-${z.end.toFixed(1)}s`});
  }
  // A zoom taken away: the wide frame is new there.
  for(const z of fresh(after.tracks.zoom,before?.tracks.zoom??[],ZOOM))out.push({t:(z.start+z.end)/2,rank:0,why:`zoom removed ${z.start.toFixed(1)}-${z.end.toFixed(1)}s`});
  for(const b of fresh(before?.tracks['b-roll'],after.tracks['b-roll'],BROLL))
    out.push({t:(b.start+b.end)/2,rank:0,why:`footage ${b.id}${b.crop?' cropped':''}${b.pip?` with speaker ${b.pip}`:''}`});
  for(const x of fresh(before?.tracks.text,after.tracks.text,TEXT))
    out.push({t:x.start+Math.min(SETTLED,(x.end-x.start)/2),rank:1,why:`text ${x.template} "${x.text}"`});
  for(const g of fresh(before?.tracks.graphics,after.tracks.graphics,GRAPHIC))
    // Where it shows most (a board once its parts have landed), else just after it enters.
    out.push({t:g.start+Math.min(shownAt?.(g.assetId)??SETTLED,Math.max((g.end-g.start)-0.2,(g.end-g.start)/2)),rank:1,why:`graphic ${g.assetId}`});
  const caps=shown(after.tracks.captions);
  const lookChanged=before&&JSON.stringify(before.styleRef.snapshot.brand.captionStyle)!==JSON.stringify(after.styleRef.snapshot.brand.captionStyle);
  // A new look shows on any line: the longest one, mid-sentence.
  const pick=lookChanged?caps:fresh(before?.tracks.captions,after.tracks.captions,CAPTION);
  const line=[...pick].sort((a,b)=>(b.end-b.start)-(a.end-a.start))[0];
  if(line)out.push({t:(line.start+line.end)/2,rank:2,why:lookChanged?'caption look changed':`caption "${line.text}"`});
  // Captions taken away: the frame is bare there now.
  const gone=line?undefined:fresh(after.tracks.captions,before?.tracks.captions??[],CAPTION).sort((a,b)=>(b.end-b.start)-(a.end-a.start))[0];
  if(gone)out.push({t:(gone.start+gone.end)/2,rank:2,why:`caption removed "${gone.text}"`});
  // Framing first, but graphics keep up to half the frames: on a first watch
  // the zooms alone would fill them all.
  const all=out.filter(m=>inCut(m.t)).sort((a,b)=>a.rank-b.rank||a.t-b.t);
  const graphics=all.filter(m=>m.why.startsWith('graphic ')).length;
  const framing=max-Math.min(graphics,Math.floor(max/2));
  const kept:Moment[]=[],skipped:Moment[]=[];
  const take=(m:Moment)=>{if(kept.length<max&&!kept.some(k=>Math.abs(k.t-m.t)<NEAR))kept.push({...m,t:r2(m.t)});};
  for(const m of all) {
    if(m.rank===0&&kept.filter(k=>k.rank===0).length>=framing){skipped.push(m);continue;}
    take(m);
  }
  for(const m of skipped)take(m);
  return kept.sort((a,b)=>a.t-b.t);
}

const AROLL=['start','end','clipId','in','out'];
/** Less than this left of a changed stretch is rounding, not something to watch. */
const SLIVER=0.05;
/** Two changed spans closer than this are one stretch to watch. */
const JOIN=0.5;

/** Spans as one sorted list with touching or near ones merged. */
export function mergeSpans(spans:[number,number][]):[number,number][] {
  const out:[number,number][]=[];
  for(const [a,b] of [...spans].filter(([a,b])=>b>a).sort((x,y)=>x[0]-y[0])) {
    const last=out.at(-1);
    if(last&&a<=last[1]+JOIN)last[1]=Math.max(last[1],b);
    else out.push([a,b]);
  }
  return out;
}

/** `spans` with [a,b] taken out. */
export function withoutSpan(spans:[number,number][],a:number,b:number):[number,number][] {
  return spans.flatMap(([s,e]):[number,number][]=>e<=a||s>=b?[[s,e]]:[...(s<a?[[s,a] as [number,number]]:[]),...(e>b?[[b,e] as [number,number]]:[])]).filter(([s,e])=>e-s>SLIVER);
}

/**
 * The output stretches where `after` looks different from `before`: each
 * picture or text item added, changed or gone (both where it was and where it
 * is). A recut moves everything after it, so that whole tail counts; a new
 * frame shape or caption look counts everywhere. Sound alone is not a
 * picture change: music, effects and levels do not count. Pure.
 */
export function changedSpans(before:EditDoc,after:EditDoc):[number,number][] {
  const end=Math.max(0,...after.tracks['a-roll'].map(i=>i.end),...after.tracks.voiceover.map(i=>i.end));
  if(JSON.stringify(before.canvas)!==JSON.stringify(after.canvas)
    ||JSON.stringify(before.styleRef.snapshot.brand.captionStyle)!==JSON.stringify(after.styleRef.snapshot.brand.captionStyle))return end>0?[[0,end]]:[];
  const spans:[number,number][]=[];
  const both=<T extends {start:number;end:number;status:string}>(a:T[],b:T[],fields:string[])=>{
    for(const i of [...fresh(a,b,fields),...fresh(b,a,fields)])spans.push([i.start,Math.min(i.end,end)]);
  };
  both(before.tracks['a-roll'],after.tracks['a-roll'],AROLL);
  both(before.tracks['b-roll'],after.tracks['b-roll'],BROLL);
  both(before.tracks.zoom,after.tracks.zoom,ZOOM);
  both(before.tracks.text,after.tracks.text,TEXT);
  both(before.tracks.graphics,after.tracks.graphics,GRAPHIC);
  both(before.tracks.captions,after.tracks.captions,CAPTION);
  return mergeSpans(spans.map(([a,b])=>[r2(Math.max(0,a)),r2(Math.min(b,end))] as [number,number]).filter(([a,b])=>b>a));
}
