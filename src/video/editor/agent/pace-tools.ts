// set_pace: how calm or tight the edit runs, whole and per section (the
// pace model is @voxtale/editdoc pace.ts; cut.ts reads it at each word).
import {z} from 'zod/v4';
import {PACE_PRESETS,ZOOM_FREQUENCIES,paceSchema,paceText,type EditDoc,type Pace,type PaceSection} from '@voxtale/editdoc';
import {clipOf,isShotItem,type Job} from './cut';
import {defineTool,type ToolDef} from './port';
import {SET_PACE_DESCRIPTION} from './pace-skill-text';
import type {Workspace} from './tools';

type Change=(ws:Workspace,f:()=>void)=>Promise<void>;

const knobsField=z.object({
  pauseOver:z.number().min(0.1).max(10).optional().describe('pauses longer than this, seconds, are cut out'),
  breathBefore:z.number().min(0).max(0.5).optional().describe('seconds kept before the first word of each piece'),
  breathAfter:z.number().min(0).max(1).optional().describe('seconds kept after the last word of each piece'),
  minTrim:z.number().min(0.05).max(2).optional().describe('a pause is cut only when that saves this many seconds'),
  minSegment:z.number().min(0).max(30).optional().describe('check_cut flags segments shorter than this, seconds'),
  pauseWarn:z.number().min(0.2).max(10).optional().describe('check_cut lists kept pauses longer than this, seconds'),
  zooms:z.enum(ZOOM_FREQUENCIES).optional().describe('how often zooms come: none, low (about one per 25 s), medium (one per 15 s, + hook push), high (one per 8 s, + a push each beat)'),
  cutsPerMinute:z.number().min(0).max(120).optional().describe('cuts a minute check_cut compares against'),
  cleanPause:z.number().min(0.05).max(1.5).optional().describe('pause clean-by-level keeps between phrases, seconds'),
}).strict();

const sectionField=z.object({
  clip:z.string().optional().describe('clip id, with from/to word ids'),
  from:z.number().int().optional().describe('first word id (inclusive)'),
  to:z.number().int().optional().describe('last word id (inclusive)'),
  start:z.number().min(0).optional().describe('or: output seconds of the current cut, with end'),
  end:z.number().positive().optional(),
  preset:z.enum(PACE_PRESETS).optional().describe('this stretch\'s preset; default the edit\'s'),
  knobs:knobsField.optional(),
  note:z.string().max(200).optional().describe('why this stretch runs at its own pace'),
}).strict();

/** Word ranges, by clip, of the words the cut plays between output seconds `start` and `end`. */
export function wordsInCut(job:Job,doc:EditDoc,start:number,end:number):{clipId:string;from:number;to:number}[] {
  const out:{clipId:string;from:number;to:number}[]=[];
  for(const i of doc.tracks['a-roll']) {
    if(isShotItem(i)||i.end<=start||i.start>=end)continue;
    const c=job.clips.find(x=>x.ref.id===i.clipId);
    if(!c)continue;
    for(const w of c.words) {
      const mid=(w.start+w.end)/2,t=i.start+(mid-i.in);
      if(mid<i.in||mid>i.out||t<start||t>end)continue;
      const last=out.at(-1),k=c.words.indexOf(w);
      // A word right after the last one taken of this clip extends it; anything else starts a range.
      if(last&&last.clipId===c.ref.id&&c.words[k-1]?.id===last.to)last.to=w.id;
      else out.push({clipId:c.ref.id,from:w.id,to:w.id});
    }
  }
  return out;
}

export function paceTools(ws:Workspace,change:Change):ToolDef<any>[] {
  return [defineTool({name:'set_pace',description:SET_PACE_DESCRIPTION,
    input:{preset:z.enum(PACE_PRESETS).optional().describe('the whole edit\'s preset; default normal (the style\'s own pace)'),
      knobs:knobsField.optional().describe('numbers over the preset; {} clears them'),
      sections:z.array(sectionField).max(50).optional().describe('stretches at their own pace, replacing the ones set before; [] clears them')},
    run:async({preset,knobs,sections})=>{
      const job=ws.job,was=job.pace;
      if(preset===undefined&&knobs===undefined&&sections===undefined)return {text:paceText(job.style.pace,was)};
      const secs:PaceSection[]|undefined=sections?.flatMap((s:z.infer<typeof sectionField>,k:number)=>{
        const own={...(s.preset?{preset:s.preset}:{}),...(s.knobs?{knobs:s.knobs}:{}),...(s.note?{note:s.note}:{})};
        if(s.clip!==undefined||s.from!==undefined||s.to!==undefined) {
          if(s.clip===undefined||s.from===undefined||s.to===undefined)throw new Error(`section ${k+1}: give clip, from and to together (or start and end)`);
          const c=clipOf(job,s.clip);
          for(const id of [s.from,s.to])if(!c.words.some(w=>w.id===id))throw new Error(`section ${k+1}: clip ${s.clip} has no word ${id}`);
          if(s.to<s.from)throw new Error(`section ${k+1}: word ${s.to} comes before ${s.from}`);
          return [{clipId:s.clip,from:s.from,to:s.to,...own}];
        }
        if(s.start===undefined||s.end===undefined||s.end<=s.start)throw new Error(`section ${k+1}: give clip/from/to, or start < end in output seconds`);
        if(!ws.doc)throw new Error(`section ${k+1}: no cut yet to take seconds from; give clip and word ids`);
        const got=wordsInCut(job,ws.doc,s.start,s.end);
        if(!got.length)throw new Error(`section ${k+1}: no spoken words in the cut between ${s.start}s and ${s.end}s`);
        return got.map(r=>({...r,...own}));
      });
      const next:Pace=paceSchema.parse({preset:preset??was?.preset??'normal',knobs:knobs??was?.knobs??{},sections:secs??was?.sections??[]});
      const apply=()=>{job.pace=next;};
      if(ws.doc)await change(ws,apply).catch(e=>{job.pace=was;throw e;});
      else apply();
      const pieces=ws.doc?.tracks['a-roll'].length;
      return {text:`${paceText(job.style.pace,next)}${pieces!==undefined?`\ncut rebuilt: ${pieces} pieces, ${Math.max(0,...ws.doc!.tracks['a-roll'].map(i=>i.end)).toFixed(1)}s`:'\nno cut yet: set_cut uses it'}`};
    }})];
}
