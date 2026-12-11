// Where a rendered graphic draws: the box its see-through WebM covers over its
// whole run, measured from the alpha channel. Captions dodge this box and
// previews outline it, so a panel's real size counts, not a guess per placement.
import {mkdir,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import type {Box} from './face-text';

/** Measured at this size; one grid cell is 1/W of the width. */
export const BOX_GRID={w:96,h:54};
/** Frames a second sampled across the graphic. */
const RATE=2;
/** Alpha above this (0-255) counts as drawn. */
const INK=40;
/** A box over this share of the frame is a full-screen card: the picture itself (captions sit on it as on footage). */
export const FULL_SHARE=0.85;

/** A pixel counts when drawn in at least this share of the sampled frames: a card flying in across the frame does not. */
const HELD=0.15;

/**
 * Box of the pixels a graphic holds (drawn in HELD of the grey alpha frames, w*h bytes each), as frame
 * fractions; null when nothing is drawn or the box covers the frame (a full card).
 */
export function inkBox(alpha:Uint8Array,w=BOX_GRID.w,h=BOX_GRID.h):Box|null {
  const n=Math.floor(alpha.length/(w*h)),count=new Uint16Array(w*h);
  for(let f=0;f<n;f++)for(let i=0;i<w*h;i++)if(alpha[f*w*h+i]!>INK)count[i]!++;
  const need=Math.max(1,Math.ceil(n*HELD));
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++)
    if(count[y*w+x]!>=need){if(x<x0)x0=x;if(x>x1)x1=x;if(y<y0)y0=y;if(y>y1)y1=y;}
  if(x1<0)return null;
  const box={x:x0/w,y:y0/h,w:(x1+1-x0)/w,h:(y1+1-y0)/h};
  return box.w*box.h>FULL_SHARE?null:box;
}

/** The ffmpeg arguments that write a graphic's alpha, sampled, as raw grey frames. */
export function alphaArgs(webm:string,out:string):string[] {
  return ['-c:v','libvpx-vp9','-i',webm,'-vf',`fps=${RATE},alphaextract,scale=${BOX_GRID.w}:${BOX_GRID.h}:flags=area`,'-f','rawvideo','-pix_fmt','gray','-y',out];
}

/**
 * Seconds into a graphic where most of it is drawn: of the sampled frames
 * with at least 90% of the most ink, the one nearest the middle (a panel that
 * builds up shows full; a card drawn all through shows mid-run). undefined
 * when nothing is drawn.
 */
export function inkShown(alpha:Uint8Array,w=BOX_GRID.w,h=BOX_GRID.h,rate=RATE):number|undefined {
  const n=Math.floor(alpha.length/(w*h));
  const ink=Array.from({length:n},(_,f)=>{let c=0;for(let i=0;i<w*h;i++)if(alpha[f*w*h+i]!>INK)c++;return c;});
  const most=Math.max(0,...ink);
  if(!most)return undefined;
  const mid=(n-1)/2;
  const best=ink.map((c,f)=>({c,f})).filter(x=>x.c>=most*0.9).sort((a,b)=>Math.abs(a.f-mid)-Math.abs(b.f-mid)||a.f-b.f)[0]!;
  return best.f/rate;
}

/** Measure a rendered graphic: its box (see inkBox) and where most of it shows (inkShown); undefined when it cannot be measured. */
export async function graphicInk(ff:(args:string[])=>Promise<void>,webm:string,dir:string):Promise<{box:Box|null;shown?:number}|undefined> {
  try {
    await mkdir(dir,{recursive:true});
    const out=join(dir,'alpha.gray');
    await ff(alphaArgs(webm,out));
    const alpha=new Uint8Array(await readFile(out)),shown=inkShown(alpha);
    return {box:inkBox(alpha),...(shown!==undefined?{shown}:{})};
  } catch {return undefined;}
}

/** Measure a rendered graphic's box (see inkBox); undefined when it cannot be measured. */
export async function graphicBox(ff:(args:string[])=>Promise<void>,webm:string,dir:string):Promise<Box|null|undefined> {
  return (await graphicInk(ff,webm,dir))?.box;
}
