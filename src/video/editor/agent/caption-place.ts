// Caption placement clear of the speaker's face (caption position "auto").
// Code only, no model. Reads the face box the index found for each shot,
// through the cover fit and the zoom (faceOnScreen), and puts the caption
// block below the chin when there is room, else above the head. One place
// per shot and zoom state, kept while it still fits: lines never jump about.
import {CAPTION_LINE_HEIGHT,captionLineCount,captionLook,captionRoom,shown,type CaptionItem,type EditDoc} from '@voxtale/editdoc';
import {faceOnScreen} from './face-text';
import type {Face} from './kit';

/** Space between the face box and the caption block, fraction of the frame height (at least). */
export const CAPTION_FACE_GAP=0.02;
/** Extra space as a share of the face's height: a detector's box ends near the chin and brow. */
const FACE_PAD=0.08;

/** Face extent on screen, top and bottom, fractions of the frame height. */
interface Span {top:number;bottom:number}

const r3=(n:number)=>Math.round(n*1000)/1000;

/**
 * Centre (fraction of frame height) for a caption block `h` tall, given the
 * face's extent over the stretch (null = no face on screen) and the centre
 * used before (kept when it still fits).
 */
export function chooseCaptionY(o:{h:number;room:{top:number;bottom:number;floor:number};face:Span|null;prev?:number|undefined}):number {
  const {h,room,face}=o;
  const pad=face?Math.max(CAPTION_FACE_GAP,FACE_PAD*(face.bottom-face.top)):0;
  const clear=(top:number)=>!face||top+h<=face.top-pad+1e-9||top>=face.bottom+pad-1e-9;
  const fits=(top:number)=>top>=room.top-1e-9&&top+h<=room.floor+1e-9&&clear(top);
  const centre=(top:number)=>r3(top+h/2);
  if(o.prev!==undefined&&fits(o.prev-h/2))return o.prev;
  const bottom=room.bottom-h;
  if(fits(bottom))return centre(bottom);
  if(face) {
    const below=face.bottom+pad;
    if(fits(below))return centre(below);
    const above=face.top-pad-h;
    if(fits(above))return centre(above);
    // No clear room: the side that covers less of the face, the top on a tie (hair and brow, not the mouth).
    const cover=(top:number)=>Math.max(0,Math.min(top+h,face.bottom)-Math.max(top,face.top));
    const hi=room.top,lo=room.floor-h;
    return centre(cover(lo)<cover(hi)?lo:hi);
  }
  return centre(bottom);
}

/**
 * The caption track with each line's `y` set when the style's position is
 * "auto"; with a named position, `y` is cleared. `faceOf` gives the face box
 * (centre and size, source frame fractions) at a source second of a clip.
 */
export function placeCaptions(doc:EditDoc,faceOf:(clip:string,at:number)=>Face|undefined):EditDoc {
  const caps=doc.tracks.captions;
  if(doc.styleRef.snapshot.brand.captionStyle.position!=='auto') {
    if(!caps.some(c=>c.y!==undefined))return doc;
    return {...doc,tracks:{...doc.tracks,captions:caps.map(({y:_,...c})=>c)}};
  }
  const look=captionLook(doc),room=captionRoom(look,doc.canvas),lh=look.fontSize*CAPTION_LINE_HEIGHT/doc.canvas.height;
  const at=<T extends {start:number;end:number;status:string}>(xs:T[],t:number)=>shown(xs).find(i=>i.start<=t+1e-6&&t<i.end-1e-6);
  // A stretch: captions in a row on one shot and one zoom state share a place.
  const key=(c:CaptionItem)=>{const t=(c.start+c.end)/2;return `${at(doc.tracks['a-roll'],t)?.id??'-'}|${at(doc.tracks.zoom,t)?.id??'-'}|${at(doc.tracks['b-roll'],t)?.id??'-'}|${at(doc.tracks.graphics,t)?.id??'-'}`;};
  const faceDuring=(c:CaptionItem):Span|null=>{
    const len=c.end-c.start,ts=[c.start+Math.min(0.02,len/4),c.start+len/2,c.end-Math.min(0.02,len/4)];
    const fs=ts.map(t=>faceOnScreen(doc,t,faceOf)).filter(f=>!!f);
    return fs.length?{top:Math.min(...fs.map(f=>f.y)),bottom:Math.max(...fs.map(f=>f.y+f.h))}:null;
  };
  const order=caps.map((c,i)=>({c,i})).filter(({c})=>c.status!=='suggested'&&c.end>c.start).sort((a,b)=>a.c.start-b.c.start);
  const groups:{key:string;idx:number[];n:number;face:Span|null}[]=[];
  for(const {c,i} of order) {
    const k=key(c),f=faceDuring(c),n=captionLineCount(c,look),g=groups.at(-1);
    if(g&&g.key===k) {
      g.idx.push(i);g.n=Math.max(g.n,n);
      if(f)g.face=g.face?{top:Math.min(g.face.top,f.top),bottom:Math.max(g.face.bottom,f.bottom)}:f;
    } else groups.push({key:k,idx:[i],n,face:f});
  }
  const ys=new Map<number,number>();
  let prev:number|undefined;
  for(const g of groups) {
    prev=chooseCaptionY({h:g.n*lh,room,face:g.face,prev});
    for(const i of g.idx)ys.set(i,prev);
  }
  return {...doc,tracks:{...doc.tracks,captions:caps.map((c,i)=>{
    const y=ys.get(i);
    if(y!==undefined)return {...c,y};
    const {y:_,...rest}=c;
    return rest;
  })}};
}
