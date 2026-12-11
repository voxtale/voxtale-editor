// Skill v29-v33 wiring, and the registry check: every tool the skill or the local
// guide names is registered with the agent or served by the local MCP.
import {BUNDLED_FONTS} from '../src/video/fonts';
import {describe,expect,test} from 'bun:test';
import {clipRefSchema} from '@voxtale/editdoc';
import {AGENT_SKILL_PROMPT_ID} from '../src/video/editor/agent/skill';
import {PACE_SKILL_TEXT} from '../src/video/editor/agent/pace-skill-text';
import {BOARD_SKILL_TEXT} from '../src/video/editor/agent/scene-skill';
import {PAIRED_MIC_SKILL_TEXT} from '../src/video/editor/agent/media-skill-text';
import {editorTools} from '../src/video/editor/agent/tools';
import {newWorkspace} from '../src/video/editor/agent/session';
import {mcpHandler,type Rpc} from '../src/video/editor/agent/mcp-protocol';
import {editingGuide,SERVER_INSTRUCTIONS} from '../src/video/editor/local-mcp/guide';
import {localEditorServer} from '../src/video/editor/local-mcp/server';
import {listPrompts,promptText,promptTextVersion} from '../src/services/prompts';
import {BoardElementSchema} from '../src/video/editor/agent/sandbox/remotion/scenes/schemas';

const req=(method:string,params:unknown={}):Rpc=>({jsonrpc:'2.0',id:1,method,params});
const ref=(id:string,h:string,o:Record<string,unknown>)=>clipRefSchema.parse({id,hash:h.repeat(64),name:`${id}.mov`,kind:'video',roleSource:'index',duration:10,hasAudio:true,width:1920,height:1080,...o});
/** A job that switches on every conditional tool: footage with moments, music, a sync group. */
function agentTools():Set<string> {
  const job:any={id:'j',name:'J',clips:[
    {ref:ref('a','a',{role:'a-roll'}),words:[{id:0,text:'hi',start:0,end:1}]},
    {ref:ref('b','b',{role:'b-roll',hasAudio:false}),words:[],moments:{moments:[{t:1}]}},
    {ref:ref('m','c',{role:'music',kind:'audio'}),words:[]}],sync:[]};
  const ws:any=newWorkspace({dir:'/tmp/skill-v29',job,frames:{} as any,graphics:true});
  ws.syncGroups={groups:[{id:'g'}]};
  ws.picker=async()=>[];ws.media={};   // the object model and local media switch on pick_object, make_sfx, transcribe_sequence
  return new Set(editorTools(ws).map(t=>t.name));
}
async function served(vision:null|undefined):Promise<string[]> {
  const answer=mcpHandler(localEditorServer({graphics:true,vision},()=>()=>{}));
  return ((await answer(req('tools/list')) as any).result.tools as {name:string}[]).map(t=>t.name);
}
// snake_case words in the text that are not tools (a role).
const NOT_TOOLS=new Set(['screen_synced']);
const named=(text:string)=>[...new Set(text.match(/\b[a-z]+(?:_[a-z]+)+\b/g)??[])].filter(n=>!NOT_TOOLS.has(n));

describe('skill v45',()=>{
  test('is the active editor skill: v44 plus follow motion, meshed gears, Board before write_scene',()=>{
    expect(listPrompts().find(p=>p.id===AGENT_SKILL_PROMPT_ID)?.active).toBe(45);
    const v44=promptTextVersion(AGENT_SKILL_PROMPT_ID,44),v45=promptText(AGENT_SKILL_PROMPT_ID);
    expect(v45).toBe(promptTextVersion(AGENT_SKILL_PROMPT_ID,45));
    for(const s of ['follow rides a track','### Gears that mesh','`meshAngle`','### Board first, write_scene last','Kinds: path, circle, gear, group','Riding (moves a part','parts land on words and follow recuts']) {
      expect(v44).not.toContain(s);
      expect(v45).toContain(s);
    }
    for(const m of v45.matchAll(/### Example[^\n]*\n[^\n]*\n```json\n([\s\S]*?)```/g)) {
      const els=JSON.parse(m[1]!);
      for(const e of els)expect(BoardElementSchema.safeParse(e).success).toBe(true);
    }
    expect([...v45.matchAll(/### Example/g)].length).toBe(3);
    // Detail stays out of the core guide: the new text sits under Picture the idea.
    const pic=v45.slice(v45.indexOf('## Picture the idea'));
    expect(pic.slice(0,pic.indexOf('\n## ',5))).toContain('### Gears that mesh');
  });
});

describe('skill v44',()=>{
  test('v43 plus pictures drawn from primitives, motion, a planning step and worked examples',()=>{
    const v43=promptTextVersion(AGENT_SKILL_PROMPT_ID,43),v44=promptTextVersion(AGENT_SKILL_PROMPT_ID,44);
    for(const s of ['## Picture the idea','### Plan it first','### Draw from primitives','"in": "factory"','debt that snowballs','Kinds: path, circle, group, icon','Moving (wraps any part']) {
      expect(v43).not.toContain(s);
      expect(v44).toContain(s);
    }
    // The examples parse as Board elements.
    for(const m of v44.matchAll(/### Example[^\n]*\n[^\n]*\n```json\n([\s\S]*?)```/g)) {
      const els=JSON.parse(m[1]!);
      expect(els.length).toBeGreaterThan(3);
      for(const e of els)expect(BoardElementSchema.safeParse(e).success).toBe(true);
    }
    expect([...v44.matchAll(/### Example/g)].length).toBe(2);
  });
});

describe('skill v43',()=>{
  test('v42 plus the sketch look, brace sides, a project drawing look, no second finish after a fix',()=>{
    const v42=promptTextVersion(AGENT_SKILL_PROMPT_ID,42),v43=promptTextVersion(AGENT_SKILL_PROMPT_ID,43);
    for(const s of ['sketch, hand-drawn','`side`: down, the default','scope "project"','Kalam (calm handwriting','finish stands, do not call it again']) {
      expect(v42).not.toContain(s);
      expect(v43).toContain(s);
    }
  });
});

describe('skill v42',()=>{
  test('v41 plus 1-2 key graphics for a talking head, beats on word ids',()=>{
    const v41=promptTextVersion(AGENT_SKILL_PROMPT_ID,41),v42=promptTextVersion(AGENT_SKILL_PROMPT_ID,42);
    for(const s of ['head gets 1-2 unless the brief says none','a comparison, a list, a\n  key number, a named tool','keeps them on their words after a\n  recut']) {
      expect(v41).not.toContain(s);
      expect(v42).toContain(s);
    }
  });
});

describe('skill v41',()=>{
  test('v40 plus finish ends one version, shorts at tight zoom pace, optional jump cuts',()=>{
    const v40=promptTextVersion(AGENT_SKILL_PROMPT_ID,40),v41=promptTextVersion(AGENT_SKILL_PROMPT_ID,41);
    for(const s of ['That ends this version','in a tall cut of 60 s or less','a jump cut left wide is fine']) {
      expect(v40).not.toContain(s);
      expect(v41).toContain(s);
    }
    expect(v40).toContain('Then stop.');
    expect(v41).not.toContain('Then stop.');
  });
});

describe('skill v40',()=>{
  test('v39 plus zooms on jump cuts and finish after a watch of the changes',()=>{
    const v39=promptTextVersion(AGENT_SKILL_PROMPT_ID,39),v40=promptTextVersion(AGENT_SKILL_PROMPT_ID,40);
    for(const s of ['the punch-in\nstarts on the cut','keep them over\nzooms that land mid-line','`finish` wants one full watch']) {
      expect(v39).not.toContain(s);
      expect(v40).toContain(s);
    }
    expect(v39).toContain('Do not zoom to hide a jump cut');
    expect(v40).not.toContain('to hide a jump cut');
    expect(v40).not.toContain('Jump cuts stay wide');
  });
});

describe('skill v39',()=>{
  test('v38 plus the zoom budget, one anchor per clip and no settle overshoot',()=>{
    const v38=promptTextVersion(AGENT_SKILL_PROMPT_ID,38),v39=promptTextVersion(AGENT_SKILL_PROMPT_ID,39);
    for(const s of ['About one per 25 s','one anchor on the face','plays as `snap`']) {
      expect(v38).not.toContain(s);
      expect(v39).toContain(s);
    }
    expect(v38).toContain('When the speaker moves to a new idea');
    expect(v39).not.toContain('When the speaker moves to a new idea');
  });
});

describe('skill v38',()=>{
  test('v37 plus full captions, trim, the unsure A/V reply and the loudness landing',()=>{
    const v37=promptTextVersion(AGENT_SKILL_PROMPT_ID,37),v38=promptTextVersion(AGENT_SKILL_PROMPT_ID,38);
    for(const s of ['`all: true`','`trim`','`id:word`','strip of mouth frames','within 0.5 LU']) {
      expect(v37).not.toContain(s);
      expect(v38).toContain(s);
    }
    expect(v38).toContain(PAIRED_MIC_SKILL_TEXT);
  });
});

describe('skill v37',()=>{
  test('v36 plus the camera and separate mic note',()=>{
    const v36=promptTextVersion(AGENT_SKILL_PROMPT_ID,36),v37=promptTextVersion(AGENT_SKILL_PROMPT_ID,37);
    expect(v36).not.toContain(PAIRED_MIC_SKILL_TEXT);
    expect(v37).toContain(PAIRED_MIC_SKILL_TEXT);
    expect(v37.replace(PAIRED_MIC_SKILL_TEXT+'\n','')).toBe(v36);
  });
});

describe('skill v36',()=>{
  test('v35 plus the drawn boards section',()=>{
    const v35=promptTextVersion(AGENT_SKILL_PROMPT_ID,35),v36=promptTextVersion(AGENT_SKILL_PROMPT_ID,36);
    expect(v35).not.toContain('## Drawn diagram boards');
    expect(v36).toContain('## Drawn diagram boards');
    expect(v36.replace(BOARD_SKILL_TEXT+'\n\n','')).toBe(v35);
  });
});

describe('skill v35',()=>{
  test('v34 plus the pace section',()=>{
    const v34=promptTextVersion(AGENT_SKILL_PROMPT_ID,34),v35=promptTextVersion(AGENT_SKILL_PROMPT_ID,35);
    expect(v34).not.toContain('set_pace');
    expect(v35).toContain('### Edit pace (set_pace)');
    expect(v35.replace(PACE_SKILL_TEXT+'\n','')).toBe(v34);
  });
});

describe('skill v34',()=>{
  test('on top of v33, v32, v31 and v30, which stay registered',()=>{
    expect(promptTextVersion(AGENT_SKILL_PROMPT_ID,33)).toContain('else above the head, never over the eyes or mouth');
    expect(promptText(AGENT_SKILL_PROMPT_ID)).not.toContain('else above the head');
    expect(promptText(AGENT_SKILL_PROMPT_ID)).toContain('keeps captions at the\nbottom of the frame');
    expect(promptText(AGENT_SKILL_PROMPT_ID)).toContain('Never pin\n`top` to dodge a panel');
    expect(promptTextVersion(AGENT_SKILL_PROMPT_ID,32)).toContain('Inter (default, 400-900)');
    expect(promptTextVersion(AGENT_SKILL_PROMPT_ID,31)).not.toContain('`font` on `set_captions`');
    const v30=promptTextVersion(AGENT_SKILL_PROMPT_ID,30);
    expect(v30).toContain('pauses over 0.3 s go');
    const t=promptText(AGENT_SKILL_PROMPT_ID);
    expect(t).not.toContain('pauses over 0.3 s go');
    expect(t).toContain('pauses over about half a second go');
    expect(t).toContain('`position` on `set_captions`');
    expect(t).toContain('`font` on `set_captions`');
    for(const f of BUNDLED_FONTS)expect(t).toContain(f.family);
    expect(t).toContain('Montserrat (default, 600-900');
    expect(t).not.toContain('Inter (default');
    expect(t).not.toContain('ships Inter, JetBrains Mono and Pixelify Sans');
    const v29=promptTextVersion(AGENT_SKILL_PROMPT_ID,29);
    expect(v29).not.toBe(promptTextVersion(AGENT_SKILL_PROMPT_ID,28));
    expect(v29).toContain('place_logo');
    expect(v29).not.toContain('pick_object');
  });
  test('carries every W22 section',()=>{
    const t=promptText(AGENT_SKILL_PROMPT_ID);
    for(const tool of ['set_frame','track_title','live_scan','live_make_clip','pick_object','new_version','restore_version','timeline','find_words','download','make_sfx','trash'])
      expect(t).toContain(tool);
    for(const h of ['### Versions and reading the cut','### Clean by level','### Frame shape and motion tracking','### Text behind an object','## A finished livestream','### Where sounds come from','## Transcription','## Media from a link','## Render speed'])
      expect(t).toContain(h);
  });
  test('the local guide carries it',()=>{
    expect(editingGuide(true,false).startsWith(promptText(AGENT_SKILL_PROMPT_ID))).toBe(true);
  });
});

describe('tool registry',()=>{
  test('every tool the skill and the local guide name is registered',async()=>{
    const agent=agentTools();
    const harness=await served(null),all=new Set([...agent,...harness,...await served(undefined)]);
    for(const text of [promptText(AGENT_SKILL_PROMPT_ID),editingGuide(true,false),editingGuide(true,true),SERVER_INSTRUCTIONS])
      expect(named(text).filter(n=>!all.has(n))).toEqual([]);
    for(const t of ['label_footage','save_labels'])expect(harness).toContain(t);
    for(const t of ['set_angles','set_av_offset','place_logo','set_frame','track_title','pick_object','find_words','timeline','make_sfx','transcribe_sequence'])expect(agent.has(t)).toBe(true);
    for(const t of ['live_scan','live_candidates','live_rate','live_make_clip','live_layout','new_version','versions','restore_version','trash','download'])expect(all.has(t)).toBe(true);
  });
  test('the local MCP serves every agent tool that needs no footage',async()=>{
    const list=new Set(await served(null));
    // With no project open the footage-only tools (moments, music, other video, angles, object picks, local media) wait for open.
    const waiting=new Set(['find_footage','screen_activity','set_music','survey_clips','rank_candidates','show_footage','set_angles','pick_object','make_sfx','transcribe_sequence']);
    expect([...agentTools()].filter(n=>!waiting.has(n)&&!list.has(n))).toEqual([]);
  });
});
