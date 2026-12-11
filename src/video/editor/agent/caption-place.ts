// Caption placement for caption position "auto". Code only, no model.
// The bottom of the frame (its safe area) is the place; captions leave it only
// for a real collision: the block would cover the mouth (the lower face down
// to the lips; chin, neck and chest are fine to cover), or a text card or
// graphic panel on screen then. They leave it only for the stretch the
// collision lasts, for the lowest spot that is clear (below the mouth, just
// above a panel, the lower middle) before above the head; the top is the last
// resort. A moved stretch keeps its spot through the next one when it still
// fits, and a short bottom stretch between two moved ones keeps it too
// (CAPTION_HOLD): lines never jump about.
import {CAPTION_LINE_HEIGHT,captionLineCount,captionLook,captionPlacement,captionRoom,captionText,shown,textBox,textContent,textLook,
  type CaptionItem,type EditDoc,type GraphicItem} from '@voxtale/editdoc';
import {faceOnScreen,type Box} from './face-text';
import type {Face} from './kit';

/** Space between the face and the caption letters, fraction of the frame height. */
export const CAPTION_FACE_GAP=0.01;
/** Space between a text card or panel and the caption block, fraction of the frame height. */
const PANEL_GAP=0.012;
/**
 * Where the lower lip ends, as a share of the face box from its top: below it
 * is chin, neck and chest, fine to cover. Measured on a webcam close-up (box
 * brow to chin 0.18-0.85, lower lip at 0.73).
 */
export const MOUTH_LINE=0.8;
/** Seconds: a bottom stretch shorter than this between two moved stretches keeps the moved spot. */
export const CAPTION_HOLD=4;
/** The lips start here (share of the face box): covering them costs most when nothing is clear. */
const MOUTH_BAND=0.62;
/** Nothing clear: leave the bottom only for a spot that covers less than this share of what the bottom covers. */
const LEAVE_BOTTOM=0.5;

/** Face extent on screen, fractions of the frame; `left`/`right` unset = spans the caption's width. */
export interface Span {top:number;bottom:number;left?:number;right?:number}

/**
 * Rough box a graphic panel covers by its placement (templates.ts panels).
 * "full" is the picture itself: captions sit on it as on footage.
 */
const PANEL:Record<GraphicItem['placement'],Box|null>={
  full:null,
  // Measured on a rendered lower panel (16:9): 0.125-0.87 across, 0.68-0.92 down.
  bottom:{x:0.1,y:0.66,w:0.8,h:0.28},
  top:{x:0.1,y:0.04,w:0.8,h:0.26},
  // Side panels sit beside the speaker, their content around the middle; often just a label.
  left:{x:0.02,y:0.2,w:0.44,h:0.6},
  right:{x:0.54,y:0.2,w:0.44,h:0.6},
  center:{x:0.2,y:0.3,w:0.6,h:0.4},
};

/** A rendered graphic's measured box by asset id: null = draws nothing apart or fills the frame; undefined = not measured. */
export type GraphicBoxOf=(assetId:string)=>Box|null|undefined;

/**
 * The box a graphic covers: measured from its render when known (every graphic, a full-frame
 * overlay with a panel in it too), else the rough box of its placement.
 */
export function graphicArea(g:Pick<GraphicItem,'assetId'|'placement'>,boxOf?:GraphicBoxOf):Box|null {
  const m=boxOf?.(g.assetId);
  return m!==undefined?m:PANEL[g.placement];
}

const r3=(n:number)=>Math.round(n*1000)/1000;
const EPS=1e-9;

/**
 * `h`/`w`: the block (lines at their line height); `ink`: the empty band at
 * its top and bottom where no letter is drawn (line spacing less the outline),
 * fraction of the frame height. Collisions are measured on the letters.
 */
interface Fit {h:number;w?:number|undefined;ink?:number|undefined;room:{top:number;bottom:number;floor:number};face:Span|null;boxes?:Box[]|undefined}

/** Does a caption block with its top at `top` stay in the room and clear of the mouth and every panel? */
function fitter(o:Fit) {
  const {room,face}=o,boxes=o.boxes??[],inset=Math.min(o.h/4,Math.max(0,o.ink??0)),h=o.h-inset;
  const w=Math.min(1,o.w??1),cx0=0.5-w/2,cx1=0.5+w/2;
  const across=(a:number,b:number)=>a<cx1-EPS&&b>cx0+EPS;
  const f=face&&across(face.left??0,face.right??1)?face:null;
  const fh=f?f.bottom-f.top:0,mouth=f?f.top+MOUTH_LINE*fh:0;
  const hit=boxes.filter(b=>across(b.x,b.x+b.w));
  // `top` is the block's top; its letters run from top+inset to top+h (h already less the inset).
  const clearFace=(top:number)=>!f||top+h<=f.top-CAPTION_FACE_GAP+EPS||top+inset>=mouth+CAPTION_FACE_GAP-EPS;
  const clearBoxes=(top:number)=>hit.every(b=>top+h<=b.y-PANEL_GAP+EPS||top+inset>=b.y+b.h+PANEL_GAP-EPS);
  const inRoom=(top:number)=>top>=room.top-EPS&&top+o.h<=room.floor+EPS;
  const fits=(top:number)=>inRoom(top)&&clearFace(top)&&clearBoxes(top);
  const over=(top:number,a:number,b:number)=>Math.max(0,Math.min(top+h,b)-Math.max(top+inset,a));
  // When nothing is clear: covering the lips or a panel's content costs three times brow and hair.
  const cost=(top:number)=>(f?3*over(top,f.top+MOUTH_BAND*fh,mouth)+over(top,f.top,f.top+MOUTH_BAND*fh):0)+3*hit.reduce((s,b)=>s+over(top,b.y,b.y+b.h),0);
  // Spots worth trying, lowest first is best: bottom, the floor, under the mouth, beside each panel, above the head, the top.
  const spots=[room.bottom-o.h,room.floor-o.h,...(f?[mouth+CAPTION_FACE_GAP-inset]:[]),...hit.flatMap(b=>[b.y+b.h+PANEL_GAP-inset,b.y-PANEL_GAP-h]),...(f?[f.top-CAPTION_FACE_GAP-h]:[]),room.top]
    .filter(inRoom);
  return {fits,cost,spots};
}

/** Does a block centred at `y` fit clear (see chooseCaptionY)? */
export function captionFits(o:Fit&{y:number}):boolean {return fitter(o).fits(o.y-o.h/2);}

/**
 * Centre (fraction of frame height) for a caption block `h` tall (and `w`
 * wide, centred; unset = full width) over a stretch: the bottom spot unless
 * it covers the mouth or one of `boxes` (text cards, panels); then `prev`
 * (the spot the stretch before moved to) while it still fits, else the lowest
 * clear spot; nothing clear, the spot that covers least, the mouth weighing most.
 */
export function chooseCaptionY(o:Fit&{prev?:number|undefined}):number {
  const {fits,cost,spots}=fitter(o);
  const centre=(top:number)=>r3(top+o.h/2);
  const bottom=o.room.bottom-o.h;
  if(fits(bottom))return centre(bottom);
  if(o.prev!==undefined&&fits(o.prev-o.h/2))return o.prev;
  const clear=spots.filter(fits);
  if(clear.length)return centre(Math.max(...clear));
  // Nothing clear: the bottom unless another spot covers far less; lower wins a tie.
  let best=bottom,c=cost(bottom)*LEAVE_BOTTOM;
  for(const s of spots)if(cost(s)<c-EPS||(Math.abs(cost(s)-c)<=EPS&&s>best)){best=s;c=cost(s);}
  return centre(best);
}

/**
 * The caption track with each line's `y` set when the style's position is
 * "auto"; with a named position, `y` is cleared. `faceOf` gives the face box
 * (centre and size, source frame fractions) at a source second of a clip.
 */
export function placeCaptions(doc:EditDoc,faceOf:(clip:string,at:number)=>Face|undefined,boxOf?:GraphicBoxOf):EditDoc {
  const caps=doc.tracks.captions;
  if(doc.styleRef.snapshot.brand.captionStyle.position!=='auto') {
    if(!caps.some(c=>c.y!==undefined))return doc;
    return {...doc,tracks:{...doc.tracks,captions:caps.map(({y:_,...c})=>c)}};
  }
  // Text cards dodge the caption band (textPosition); place with the band they will see.
  const first=placeAt(doc,faceOf,'bottom',boxOf),band=captionPlacement(first);
  return band&&band!=='bottom'?placeAt(doc,faceOf,band,boxOf):first;
}

function placeAt(doc:EditDoc,faceOf:(clip:string,at:number)=>Face|undefined,band:string,boxOf?:GraphicBoxOf):EditDoc {
  const caps=doc.tracks.captions,{width:W,height:H}=doc.canvas,brand=doc.styleRef.snapshot.brand;
  const look=captionLook(doc),room=captionRoom(look,doc.canvas),lh=look.fontSize*CAPTION_LINE_HEIGHT/H;
  const at=<T extends {start:number;end:number;status:string}>(xs:T[],t:number)=>shown(xs).find(i=>i.start<=t+1e-6&&t<i.end-1e-6);
  const during=<T extends {start:number;end:number;status:string}>(xs:T[],c:CaptionItem)=>shown(xs).filter(i=>i.start<c.end-1e-6&&i.end>c.start+1e-6);
  const textBoxes=new Map(shown(doc.tracks.text).map(t=>[t.id,textBox(t.template,t.position,
    {text:textContent(t),brand,captions:band,width:W,height:H,fontSize:textLook(t.template,brand,H,t.look).fontSize})]));
  const panels=(c:CaptionItem)=>[...during(doc.tracks.text,c).map(t=>({id:t.id,box:textBoxes.get(t.id)!})),
    ...during(doc.tracks.graphics,c).flatMap(g=>{const b=graphicArea(g,boxOf);return b?[{id:g.id,box:b}]:[];})];
  // A stretch: captions in a row on one shot, zoom state and set of cards and panels share a place.
  const key=(c:CaptionItem,ps:{id:string}[])=>{const t=(c.start+c.end)/2;
    return `${at(doc.tracks['a-roll'],t)?.id??'-'}|${at(doc.tracks.zoom,t)?.id??'-'}|${at(doc.tracks['b-roll'],t)?.id??'-'}|${ps.map(p=>p.id).sort().join(',')}`;};
  const faceDuring=(c:CaptionItem):Span|null=>{
    const len=c.end-c.start,ts=[c.start+Math.min(0.02,len/4),c.start+len/2,c.end-Math.min(0.02,len/4)];
    const fs=ts.map(t=>faceOnScreen(doc,t,faceOf)).filter(f=>!!f);
    return fs.length?{top:Math.min(...fs.map(f=>f.y)),bottom:Math.max(...fs.map(f=>f.y+f.h)),left:Math.min(...fs.map(f=>f.x)),right:Math.max(...fs.map(f=>f.x+f.w))}:null;
  };
  // Widest line, a little generous: letters at ~0.56 em plus the box padding.
  const widthOf=(c:CaptionItem)=>Math.min(1,(Math.max(...captionText(c.text,look).split('\n').map(l=>l.trim().length))*look.fontSize*0.56+40)/W);
  const union=(a:Span|null,b:Span|null):Span|null=>!a?b:!b?a:{top:Math.min(a.top,b.top),bottom:Math.max(a.bottom,b.bottom),left:Math.min(a.left??0,b.left??0),right:Math.max(a.right??1,b.right??1)};
  const order=caps.map((c,i)=>({c,i})).filter(({c})=>c.status!=='suggested'&&c.end>c.start).sort((a,b)=>a.c.start-b.c.start);
  interface Group {key:string;idx:number[];n:number;w:number;face:Span|null;boxes:Map<string,Box>;start:number;end:number;y?:number;moved?:boolean}
  const groups:Group[]=[];
  for(const {c,i} of order) {
    const ps=panels(c),k=key(c,ps),f=faceDuring(c),n=captionLineCount(c,look),w=widthOf(c),g=groups.at(-1);
    if(g&&g.key===k) {
      g.idx.push(i);g.n=Math.max(g.n,n);g.w=Math.max(g.w,w);g.face=union(g.face,f);g.end=Math.max(g.end,c.end);
    } else groups.push({key:k,idx:[i],n,w,face:f,boxes:new Map(ps.map(p=>[p.id,p.box])),start:c.start,end:c.end});
  }
  // Letters fill ~0.72 em (capitals) or ~0.9 em (with ascenders and descenders) of a line; the outline adds back.
  const boxed=look.backgroundColor!=='none';
  const ink=boxed?0:Math.max(0,(look.fontSize*CAPTION_LINE_HEIGHT-look.fontSize*(look.uppercase?0.72:0.9))/2-look.strokeWidth)/H;
  const fit=(g:Group)=>({h:g.n*lh,w:g.w,ink,room,face:g.face,boxes:[...g.boxes.values()]});
  const bottomOf=(g:Group)=>r3(room.bottom-g.n*lh/2);
  // Pass 1: bottom unless it collides; a move close after another keeps that spot while it fits.
  let last:Group|undefined;
  for(const g of groups) {
    const prev=last&&g.start-last.end<CAPTION_HOLD?last.y:undefined;
    g.y=chooseCaptionY({...fit(g),prev});
    g.moved=Math.abs(g.y-bottomOf(g))>1e-6;
    if(g.moved)last=g;
  }
  // Pass 2 (hysteresis): bottom stretches in a short gap between two moves keep a moved spot that fits them.
  for(let a=0;a<groups.length;a++) {
    const p=groups[a]!;
    if(!p.moved)continue;
    let b=a+1;
    while(b<groups.length&&!groups[b]!.moved)b++;
    const q=groups[b];
    if(!q||b===a+1||q.start-p.end>=CAPTION_HOLD)continue;
    const gap=groups.slice(a+1,b);
    // Up there through the gap: the spot before it, else the one after.
    const y=[p.y!,q.y!].find(y=>gap.every(g=>captionFits({...fit(g),y})));
    if(y!==undefined)for(const g of gap)g.y=y;
  }
  const ys=new Map<number,number>();
  for(const g of groups)for(const i of g.idx)ys.set(i,g.y!);
  return {...doc,tracks:{...doc.tracks,captions:caps.map((c,i)=>{
    const y=ys.get(i);
    if(y!==undefined)return {...c,y};
    const {y:_,...rest}=c;
    return rest;
  })}};
}
