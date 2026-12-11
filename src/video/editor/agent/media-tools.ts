// Agent tools for multicam picks and A/V offset. Text lives in media-skill-text.ts.
import {z} from 'zod/v4';
import {groupOf,PIP_CORNERS} from '@voxtale/editdoc';
import {readFile,rm} from 'node:fs/promises';
import {join} from 'node:path';
import {AV_SURE,measureAvOffset} from '../../sound-sync';
import {ff} from './look';
import {clipOf} from './cut';
import type {AngleChoice} from './multicam';
import {SET_ANGLES_DESCRIPTION,SET_AV_OFFSET_DESCRIPTION} from './media-skill-text';
import {defineTool,type ToolDef} from './port';
import {writeState,type Workspace} from './tools';

type Change=(ws:Workspace,f:()=>void)=>Promise<void>;

export function mediaTools(ws:Workspace,change:Change):ToolDef<any>[] {
  const tools:ToolDef<any>[]=[];
  if(ws.syncGroups?.groups.length)tools.push(defineTool({name:'set_angles',description:SET_ANGLES_DESCRIPTION,
    input:{choices:z.array(z.object({clip:z.string().describe('the talk clip'),from:z.number().int(),to:z.number().int(),
        angle:z.string().optional().describe('camera clip id to show'),mic:z.string().optional().describe('clip id to hear'),
        layout:z.enum(['camera','split','pip']).optional(),companion:z.string().optional().describe('second camera for split/pip'),
        pipCorner:z.enum(PIP_CORNERS).optional(),why:z.string().max(200).optional()}).strict()).max(200).optional(),
      auto:z.object({mic:z.boolean().optional(),angle:z.boolean().optional()}).strict().optional(),
      clear:z.boolean().optional()},
    run:async({choices,auto,clear})=>{
      const groups=ws.syncGroups!.groups;
      if(clear){await change(ws,()=>{ws.angles=undefined;});return {text:'back to the talk camera and its own sound'};}
      for(const [k,c] of ((choices??[]) as AngleChoice[]).entries()) {
        const g=groupOf(groups,c.clip);
        if(!g)throw new Error(`choice ${k+1}: ${c.clip} is not in a sync group`);
        const j=clipOf(ws.job,c.clip);
        for(const w of [c.from,c.to])if(!j.words.some(x=>x.id===w))throw new Error(`choice ${k+1}: no word ${w} in ${c.clip}`);
        for(const id of [c.angle,c.mic,c.companion])if(id&&!g.members.some(m=>m.clipId===id))throw new Error(`choice ${k+1}: ${id} is not recorded with ${c.clip}. In its group: ${g.members.map(m=>m.clipId).join(', ')}`);
      }
      await change(ws,()=>{ws.angles={...(choices?.length?{choices:choices as AngleChoice[]}:{}),...(auto?{auto}:ws.angles?.auto?{auto:ws.angles.auto}:{})};});
      const a=ws.doc?.tracks['a-roll']??[];
      const lines=a.filter(i=>i.angle||i.mic||i.layout).map(i=>`${i.id}: ${i.angle??i.clipId}${i.layout&&i.layout!=='camera'?` ${i.layout} with ${i.companions?.[0]?.clipId}`:''}, sound ${i.mic??i.clipId}`);
      return {text:[`${lines.length} of ${a.length} pieces use another camera, mic or layout`,...lines.slice(0,40)].join('\n')};
    }}));
  tools.push(defineTool({name:'set_av_offset',description:SET_AV_OFFSET_DESCRIPTION,
    input:{clip:z.string(),offset:z.number().min(-2).max(2).optional(),measure:z.boolean().optional()},
    run:async({clip,offset,measure})=>{
      const c=clipOf(ws.job,clip);
      if(c.ref.kind!=='video'||!c.ref.hasAudio)throw new Error(c.ref.kind==='video'
        ?`${clip} has no sound to move. A camera with a separate mic: open it as talk with mic set to the sound file, then set the offset on that talk clip`
        :`${clip} has no picture to line the sound up with`);
      let v=offset,note='set by hand';
      if(measure) {
        const path=ws.media?.[c.ref.hash];
        if(!path)throw new Error(`${clip}: source file not known`);
        const fps=c.ref.fps?c.ref.fps.num/c.ref.fps.den:30;
        const r=await measureAvOffset(path,fps);
        if(!r)return {text:`${clip}: too little speech in the first minute to measure; left as is (set offset by hand if you see it)`};
        if(!r.sure) {
          const strip=await onsetStrip(ws.dir,path,c.words,fps,r.box).catch(()=>null);
          return {text:unsureText(clip,r,fps,strip?.at),...(strip?{images:[{data:strip.data,mime:'image/jpeg' as const}]}:{})};
        }
        v=r.offset;note=`measured, match ${r.confidence.toFixed(1)} (sure ≥ ${AV_SURE})`;
      }
      if(v===undefined)throw new Error('give offset or measure:true');
      const set=Math.abs(v)<0.001?undefined:v;
      const apply=()=>{
        const all={...ws.clipSettings},now={...all[clip]};
        if(set===undefined)delete now.avOffset;else now.avOffset=set;
        if(Object.keys(now).length)all[clip]=now;else delete all[clip];
        ws.clipSettings=Object.keys(all).length?all:undefined;
      };
      // No cut yet: kept for the first one (set_cut builds with it).
      if(!ws.segments.length){apply();await writeState(ws);}
      else await change(ws,apply);
      return {text:set===undefined?`${clip}: sound back in place (${note})`:`${clip}: sound moved ${set>0?'later':'earlier'} by ${Math.abs(set).toFixed(3)}s (${note})`};
    }}));
  return tools;
}

/** The set_av_offset reply on a match too weak to apply: the best guess, how sure, and how to check it. */
export function unsureText(clip:string,r:{offset:number;confidence:number},fps:number,at?:{word:string;t:number}):string {
  const ms=Math.round(Math.abs(r.offset)*1000);
  const guess=ms<20?'in step':`sound ${ms}ms ${r.offset>0?'ahead of':'behind'} the lips (set_av_offset ${clip} offset:${r.offset})`;
  return [`${clip}: match ${r.confidence.toFixed(1)} (sure ≥ ${AV_SURE}): too weak to set on its own; left as is.`,
    `Best guess: ${guess}.`,
    at?`Check: the strip shows the mouth over 5 frames, -2 to +2 around where "${at.word}" starts (${at.t.toFixed(2)}s). In step, the lips part on the middle frame; parting earlier means the sound is late, later means it is early (one frame = ${Math.round(1000/fps)}ms).`
      :'Check a talking moment with watch_cut, then set offset by hand.'].join('\n');
}

/** Hums and fillers: the lips barely move, so they show nothing. */
const HUM=/^(h?m+|h?mm+|u+h*m*|u+m+|e+r+m*|a+h+|o+h+|hmm+|mhm|uh-?huh|hm+)$/i;
/** Lips shut then burst open (b, p, m): the sharpest onset on the mouth. A wide-open vowel is next best. */
const SHUT=/^[bpm]/i,OPEN=/^[ao]/i;

/**
 * The word to check lip sync on: one that starts after a pause (the lips
 * part there), never a hum or filler, best one that opens the lips (b, p, m
 * or an open vowel). A word of 3+ letters beats a short one. Null on no words.
 */
export function stripWord<W extends {text:string;start:number;end:number}>(words:readonly W[],fps:number):W|null {
  const bare=(w:W)=>w.text.replace(/[^\p{L}'-]/gu,'');
  const ok=words.filter(x=>x.start>2/fps&&bare(x)&&!HUM.test(bare(x)));
  const gap=(x:W)=>{const i=words.indexOf(x);return x.start-(i?words[i-1]!.end:0);};
  const score=(x:W)=>(gap(x)>=0.4?4:0)+(SHUT.test(bare(x))?3:OPEN.test(bare(x))?2:0)+(bare(x).length>=3?1:0);
  let best:W|null=null;
  for(const x of ok)if(!best||score(x)>score(best))best=x;
  return best;
}

/**
 * Five frames of the mouth, -2 to +2 around the stripWord onset
 * (the lips part there), side by side: the eye check for an unsure A/V match.
 */
export async function onsetStrip(dir:string,path:string,words:readonly {text:string;start:number;end:number}[],fps:number,box:{x:number;y:number;w:number;h:number}):Promise<{data:Uint8Array;at:{word:string;t:number}}|null> {
  const w=stripWord(words,fps);
  if(!w)return null;
  // The mouth box with room around it: twice as wide, three times as tall, kept in frame.
  const cw=Math.min(1,box.w*2),ch=Math.min(1,box.h*3),cx=Math.min(1-cw,Math.max(0,box.x+box.w/2-cw/2)),cy=Math.min(1-ch,Math.max(0,box.y+box.h/2-ch/2));
  const out=join(dir,`av-check-${process.pid}.jpg`);
  await ff(['-ss',(w.start-2/fps).toFixed(3),'-i',path,'-frames:v','1','-vf',`crop=iw*${cw}:ih*${ch}:iw*${cx}:ih*${cy},scale=240:-2,tile=5x1:padding=4`,'-q:v','4',out]);
  const data=new Uint8Array(await readFile(out));
  await rm(out,{force:true});
  return {data,at:{word:w.text,t:w.start}};
}
