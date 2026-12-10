// Zoom stage (P4b), by code: a jump cut inside one shot punches in (and the
// next one goes back wide), so the jump reads as a cut between framings, the hook gets a slow push-in, and fast styles push in
// at each new beat, all spaced by the pace (ZOOM_EVERY). The agent editor
// instead names the few lines to stress, and only those punch in; a line
// that starts on a jump cut starts its zoom on the cut, to hide it. Every zoom
// on a clip frames the same point (the clip's anchor: where the face sits
// across the clip), so the head never jumps between punch-ins and the way
// back to wide lands on the exact base framing. No zoom pans or drifts.
import {ZOOM_EVERY,ZOOM_MIN_GAP,type ARollItem,type EditDoc,type IndexSegment,type ZoomFrequency,type ZoomItem} from '@voxtale/editdoc';
import type {StoryClip} from './story-edit';

export const PUNCH=1.12,HOOK_PUSH=1.08,BEAT_PUSH=1.05,LINE_PUSH=1.1;
/** Most a reframe crops in to move the speaker clear of a side panel, and how fast it gets there. */
export const REFRAME_MAX=1.3,REFRAME_EASE=0.4;
/** A face this far to the free side of centre needs no reframe. */
const REFRAME_CLEAR=0.12;
/** A push-in needs this long to read as movement, not a jolt. */
const MIN_PUSH_SECONDS=2.5;
/** A source gap longer than this between two pieces of one clip is a jump cut. */
const JUMP_GAP=0.05;
/** Two zooms this close count as touching. */
const TOUCH=1e-3;
/** Eyes that move less than this (frame fraction) across a cut: the speaker barely moved, so the cut jumps. */
const STILL=0.08;

export interface Point {x:number;y:number}
/** Where the speaker's eyes are at a source time, or undefined when unknown. */
export type EyesAt=(clipId:string,t:number)=>Point|undefined;

const r3=(n:number)=>Math.round(n*1000)/1000;
const clamp=(n:number)=>Math.min(1,Math.max(0,n));
const median=(ns:number[])=>{const a=[...ns].sort((x,y)=>x-y),m=a.length>>1;return a.length%2?a[m]!:(a[m-1]!+a[m]!)/2;};

/**
 * A source point as the a-roll shows it on the canvas. The picture covers
 * the canvas from the middle, so a narrower canvas (9:16 from 16:9) crops the
 * sides; with an auto reframe (set_frame) the crop follows the speaker, who
 * then sits at the middle across.
 */
export function onCanvas(p:Point,clip:{width?:number;height?:number;reframe?:unknown}|undefined,canvas:{width:number;height:number}):Point {
  if(!clip?.width||!clip.height)return p;
  const src=clip.width/clip.height,can=canvas.width/canvas.height;
  if(can<src-1e-6) {
    if(clip.reframe)return {x:0.5,y:p.y};
    const w=can/src;
    return {x:clamp(0.5+(p.x-0.5)/w),y:p.y};
  }
  if(can>src+1e-6){const h=src/can;return {x:p.x,y:clamp(0.5+(p.y-0.5)/h)};}
  return p;
}

/**
 * One framing anchor per clip, in canvas terms: the median of where the
 * speaker's eyes sit at the edges of the pieces the cut keeps (eyesAt), else
 * of the index's face over those pieces, else the frame centre. The median
 * shrugs off a stray detection; one anchor means every punch-in on the clip
 * frames the head in the same place.
 */
export function clipAnchors(doc:EditDoc,clips:StoryClip[],eyesAt?:EyesAt):Map<string,Point> {
  const live=doc.tracks['a-roll'].filter(i=>i.status==='applied');
  const out=new Map<string,Point>();
  for(const id of new Set(live.map(i=>i.clipId))) {
    const mine=live.filter(i=>i.clipId===id);
    let pts=eyesAt?mine.flatMap(i=>[eyesAt(id,i.in),eyesAt(id,Math.max(i.in,i.out-0.05))]).filter((p):p is Point=>!!p):[];
    if(!pts.length) {
      const segs:IndexSegment[]=clips.find(c=>c.ref.id===id)?.index?.segments.filter(s=>s.face)??[];
      const shown=segs.filter(s=>mine.some(i=>s.start<i.out&&s.end>i.in));
      pts=(shown.length?shown:segs).map(s=>({x:s.face!.x,y:s.face!.y}));
    }
    const p=pts.length?{x:median(pts.map(q=>q.x)),y:median(pts.map(q=>q.y))}:{x:0.5,y:0.5};
    const c=onCanvas(p,doc.clips.find(c=>c.id===id),doc.canvas);
    out.set(id,{x:r3(clamp(c.x)),y:r3(clamp(c.y))});
  }
  return out;
}

/**
 * A jump cut inside one continuous shot: two pieces of one clip back to back
 * on the timeline with source skipped between, and the speaker barely moved
 * (when the eyes are known on both sides). A change of framing exactly here
 * hides the jump: the cut reads as a cut between a wide and a close shot.
 */
export function isJumpCut(a:ARollItem|undefined,b:ARollItem|undefined,eyesAt?:EyesAt):boolean {
  if(!a||!b||a.clipId!==b.clipId||Math.abs(b.start-a.end)>=JUMP_GAP||Math.abs(b.in-a.out)<=JUMP_GAP)return false;
  const p=eyesAt?.(a.clipId,Math.max(a.in,a.out-0.05)),q=eyesAt?.(b.clipId,b.in);
  return !p||!q||Math.hypot(p.x-q.x,p.y-q.y)<STILL;
}

/** Output times of the jump cuts inside one shot (isJumpCut) in the cut. */
export function jumpCuts(doc:EditDoc,eyesAt?:EyesAt):number[] {
  const live=doc.tracks['a-roll'].filter(i=>i.status==='applied').sort((a,b)=>a.start-b.start);
  return live.flatMap((b,k)=>isJumpCut(live[k-1],b,eyesAt)?[r3(b.start)]:[]);
}

const isPush=(z:ZoomItem)=>/push/.test(z.reason??'');

/**
 * Agent zooms made whole and spaced: pieces of one line that touch and frame
 * the same way become one zoom (a push runs over all of it), and a zoom that
 * starts less than `gapAt` seconds after the last one ended is dropped, so
 * the cut goes back to wide long enough for the next to read as stress.
 * Creator zooms pass through untouched. Returns what was dropped too.
 */
export function settleZooms(zooms:ZoomItem[],gapAt:(z:ZoomItem)=>number):{zooms:ZoomItem[];dropped:ZoomItem[]} {
  const mine=zooms.filter(z=>z.owner!=='agent'),agent=zooms.filter(z=>z.owner==='agent').sort((a,b)=>a.start-b.start);
  const merged:ZoomItem[]=[];
  for(const z of agent) {
    const last=merged.at(-1);
    if(last&&Math.abs(last.end-z.start)<TOUCH&&last.scale===z.scale&&last.x===z.x&&last.y===z.y&&!last.panTo&&!z.panTo&&isPush(last)===isPush(z)) {
      const end=z.end;
      merged[merged.length-1]={...last,end,easeOut:z.easeOut,...(z.curveOut?{curveOut:z.curveOut}:{}),...(isPush(last)?{easeIn:r3(end-last.start)}:{})};
    } else merged.push(z);
  }
  const kept:ZoomItem[]=[],dropped:ZoomItem[]=[];
  for(const z of merged) {
    const last=kept.at(-1);
    if(last&&z.start-last.end<gapAt(z)-1e-6)dropped.push(z);
    else kept.push(z);
  }
  return {zooms:[...mine,...kept].sort((a,b)=>a.start-b.start),dropped};
}

/**
 * The zoom track for the style: the creator's zooms kept, agent zooms planned
 * around them. Each agent zoom spans one a-roll item, so it starts and ends on
 * a cut. Items the creator owns or the agent is unsure of get none. Every
 * zoom frames its clip's anchor (clipAnchors). Code's own zooms (no `stress`)
 * start at least ZOOM_EVERY apart; stressed ones are spaced by settleZooms
 * once trimmed to their lines.
 */
export function planZoom(doc:EditDoc,clips:StoryClip[],eyesAt?:EyesAt,o:{stress?:(item:ARollItem)=>string|undefined;
  /** A stressed item that pushes in slowly over the line instead of cutting in. */
  push?:(item:ARollItem)=>boolean;
  /** How often to zoom on this item (the edit's pace there); default the style's for all. */
  freqAt?:(item:ARollItem)=>ZoomFrequency}={}):ZoomItem[] {
  const style=doc.styleRef.snapshot.pace.zoomFrequency,freqOf=(i:ARollItem)=>o.freqAt?.(i)??style;
  const live=doc.tracks['a-roll'].filter(i=>i.status==='applied').sort((a,b)=>a.start-b.start);
  const planned:ZoomItem[]=[];
  if(o.freqAt||style!=='none') {
    const joined=(a:ARollItem|undefined,b:ARollItem|undefined)=>!!a&&!!b&&Math.abs(b.start-a.end)<JUMP_GAP;
    // Pass 1: which items zoom, and how.
    type Move={kind:'punch'|'push';to:number;why?:string}|undefined;
    const moves:Move[]=[];
    let punched=false,beat:string|undefined;
    live.forEach((item,k)=>{
      const prev=live[k-1];
      const len=item.end-item.start;
      const beatOf=item.evidence?.find(e=>e.kind==='beat')?.ref;
      const newBeat=k>0&&beatOf!==undefined&&beatOf!==beat;
      beat=beatOf??beat;
      const jump=isJumpCut(prev,item,eyesAt);
      let move:Move;
      const why=o.stress?.(item),freq=freqOf(item);
      if(freq==='none')punched=false;
      else if(k===0&&freq!=='low'&&len>=MIN_PUSH_SECONDS){move={kind:'push',to:HOOK_PUSH};punched=true;}
      // Stressed lines replace the jump-cut rhythm: a punch on every other cut reads as a tic, not emphasis.
      else if(o.stress) {
        const before=moves[k-1];
        if(why===undefined)move=undefined;
        // The next piece of the same line keeps its move: one line, one zoom.
        else if(before?.why===why&&joined(prev,item)&&prev!.clipId===item.clipId)move=before;
        else {
          let run=len;
          for(let j=k+1;j<live.length&&joined(live[j-1],live[j])&&live[j]!.clipId===item.clipId&&o.stress(live[j]!)===why;j++)run+=live[j]!.end-live[j]!.start;
          move=o.push?.(item)&&run>=MIN_PUSH_SECONDS?{kind:'push',to:LINE_PUSH,why}:{kind:'punch',to:PUNCH,why};
        }
        punched=move?.kind==='punch';
      }
      else if(jump){punched=!punched;move=punched?{kind:'punch',to:PUNCH}:undefined;}
      else if(freq==='high'&&newBeat&&len>=MIN_PUSH_SECONDS){move={kind:'push',to:BEAT_PUSH};punched=false;}
      else punched=false;
      moves.push(move);
    });
    // Pass 2: every zoom frames its clip's anchor.
    const anchors=clipAnchors(doc,clips,eyesAt);
    let lastStart=-Infinity;
    live.forEach((item,k)=>{
      const move=moves[k];
      if(!move||item.owner!=='agent'||(item.confidence??1)<doc.styleRef.snapshot.applyConfidence)return;
      // Code's own zooms keep the pace's spacing; stressed lines are spaced once trimmed to their lines.
      if(!o.stress) {
        if(item.start-lastStart<ZOOM_EVERY[freqOf(item)]-1e-6)return;
        lastStart=item.start;
      }
      const s=move.to,len=item.end-item.start,f=anchors.get(item.clipId)??{x:0.5,y:0.5};
      planned.push({
        id:`zoom-${item.id}`,start:item.start,end:item.end,owner:'agent',stage:'zoom',status:'applied',
        reason:(move.why!==undefined?`${move.kind==='push'?'slow push':'punch-in'} on a key line${move.why?`: ${move.why}`:''}`:move.kind==='punch'?'punch-in hides the jump cut':'push-in on the line').slice(0,300),
        scale:s,x:f.x,y:f.y,target:'face',easeIn:move.kind==='push'?r3(len):0,easeOut:0,
      });
    });
  }
  // The creator's zooms stay; agent zooms give way to them.
  const mine=doc.tracks.zoom.filter(z=>z.owner==='creator');
  return [...mine,...planned.filter(z=>!mine.some(c=>c.start<z.end&&z.start<c.end))].sort((a,b)=>a.start-b.start);
}

/** Least wide seconds before an agent zoom at this frequency (see ZOOM_MIN_GAP). */
export const zoomGap=(f:ZoomFrequency)=>ZOOM_MIN_GAP[f];

/**
 * A side panel shares the frame with the speaker: crop in and slide them to
 * the free side while it is up, easing there and back. Undefined when the
 * face already sits clear of the panel. `face`: where the speaker is as the
 * panel comes in.
 */
export function reframeFor(g:{id:string;start:number;end:number;placement:string},face:Point):ZoomItem|undefined {
  if(g.placement!=='left'&&g.placement!=='right')return undefined;
  const left=g.placement==='left';
  if(left?face.x>=0.5+REFRAME_CLEAR:face.x<=0.5-REFRAME_CLEAR)return undefined;
  if(g.end-g.start<REFRAME_EASE*3)return undefined;
  // The middle of the free side, as far as the crop allows without showing an edge.
  const want=left?0.72:0.28;
  const need=left?want/Math.max(face.x,0.05):(1-want)/Math.max(1-face.x,0.05);
  const s=Math.min(REFRAME_MAX,Math.max(1.05,need));
  return {id:`zoom-${g.id}`,start:g.start,end:g.end,owner:'agent',stage:'zoom',status:'applied',
    reason:`speaker moves ${left?'right':'left'}, clear of the panel`,
    scale:r3(s),x:left?0:1,y:r3(clamp(face.y)),target:'face',easeIn:REFRAME_EASE,easeOut:REFRAME_EASE};
}
