// Text the local editor MCP hands the agent. The editing craft is the cloud
// editor's own (video.agent-editor in the prompt registry), so both cut the
// same way; LOCAL covers what differs on a server on the creator's machine.
// Plus the EditDoc guide, for an agent rebuilding the edit in another editor.
import {AGENT_SKILL_PROMPT_ID} from '../agent/skill';
import {promptText,promptVersion} from '../../../services/prompts';
import {MISSING_NATIVES_NOTE} from '../agent/setup-skill-text';
import {LABEL_FOOTAGE_TEXT} from './label-text';

/** Short, for the server's `instructions`: every client shows it to the model. */
export const SERVER_INSTRUCTIONS=`VoxTale editor: edits raw footage (talking head, voiceover, b-roll, screen recordings) into a finished video on this machine. Read editing_guide first (the core; it lists the other sections to fetch by name), then open with the footage files. Every tool works on the open project, kept in <folder>/.edit/. Tools that return pictures are how you see the footage: look at them. The result is an MP4 (render) and an EditDoc (.edit/edit.json). export_timeline writes a timeline for Premiere, Resolve, Final Cut or OTIO; for any other editor, read the editdoc://guide resource and call clips, then translate.`;

const LOCAL=(graphics:boolean,labels:boolean)=>`## On this server

This server runs on the creator's machine. Where the text above says "the
prompt gives you", ask the creator instead: which files are the speaker,
which are voiceover, footage, screen recordings or music; the target length;
the style; what they want in or out.

1. \`open\` with every file and its role. Roles: talk, voiceover, broll,
   screen, screen_synced (a screen recorded together with the speaker),
   music, sfx. It transcribes speech (AssemblyAI, paid, when the server
   has ASSEMBLYAI_API_KEY; else on this machine, free) and lists the clips, with any that share the speaker's clock. Over an edit
   with a cut, \`open\` refuses: \`resume\` continues it; \`restart: true\`
   starts over (the old edit stays a version).
   A soundless camera and its separate mic from one take: one file,
   \`{path: "camera.mov", role: "talk", mic: "audio.m4a"}\`. The pair is one
   talk clip: camera picture, mic words; cut, caption, zoom and
   \`set_av_offset\` it as usual. Never the mic as voiceover with the camera
   as b-roll.
${labels?`
   It also labels each b-roll and screen clip with a vision model, as the
   cloud editor does: roughly 1-3 cents and under a minute per minute of
   footage. Tell the creator before opening long footage. Labels are kept
   in .edit/, so opening the same files again costs nothing.`:''}
   It warns when a talk clip's sound is out of step with the lips (first
   30 s); fix it as the warning says.
${MISSING_NATIVES_NOTE.replace(/^- /,'   ')}
2. The speaker's clip sets the picture's shape. A voiceover takes
   \`format\`, else the shape of the first footage. Pick \`style\` to suit
   the video.
3. Edit as above. ${graphics
    ?'Graphics: on. The first render_graphic installs the renderer (a few minutes, once).'
    :'Graphics: off on this server (no graphics tools): use footage and text.'}
   ${labels
    ?'`find_footage` and `screen_activity` read the labels from `open`; a clip that failed to label is left out of them.'
    :LABEL_FOOTAGE_TEXT}
   Look at footage with \`survey_clips\` before you choose or place it.
4. After \`finish\`: \`render\` (default final-v<n>.mp4, one per version), then \`sheet\`
   and look at it. Fix what looks wrong and render again. If the brief
   names a size or frame rate, pass width, height, fps (and fit) to
   \`render\`, then check the size it reports. Tell the creator where the
   file is and what you cut.
5. Another editor: \`export_timeline\` with the creator's app as target
   (premiere, resolve, finalcut, otio); it also writes an SRT of the
   captions. Tell them each "not carried" line it reports. For an editor
   with its own tools, read the editdoc://guide resource, call \`clips\` for
   the file paths, and rebuild the edit there. Say what did not carry over.
6. Do not edit .edit/ files by hand. The creator may: \`resume\` reads
   what they changed and keeps it as theirs. If \`open\` fails on
   transcription, the creator runs tools/fetch-parakeet.sh once or sets
   ASSEMBLYAI_API_KEY in the server's environment.
7. Notes from the creator ("at 1:12, cut this") come in chat, not in the
   brief: find the words heard near that time in the transcript yourself,
   then work as Creator notes says. When you hand back, answer each note in
   one line.`;

export const editingGuide=(graphics:boolean,labels=false)=>`${promptText(AGENT_SKILL_PROMPT_ID)}\n${LOCAL(graphics,labels)}\n`;

// The whole guide is ~75k characters: past what a client takes in one tool
// result. editing_guide serves it in parts: a core with what starting an edit
// needs plus an index, and every other `## ` section by name on demand. The
// text is the registry's, cut at its headings, so nothing is lost or reworded.

/** The skill version the guide is served from (overrides included). */
export const guideVersion=()=>promptVersion(AGENT_SKILL_PROMPT_ID);

export interface GuideSection {key:string;title:string;text:string}

const slug=(t:string)=>t.toLowerCase().replace(/['’]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');

/** The guide cut at its `## ` headings; the text before the first is `intro`. */
export function guideSections(graphics:boolean,labels=false):GuideSection[] {
  return editingGuide(graphics,labels).split(/^(?=## )/m).map((text,i)=>{
    const title=i===0?'Intro':text.slice(3,text.indexOf('\n')).trim();
    return {key:i===0?'intro':slug(title),title,text:text.trimEnd()};
  });
}

/** In the core: what the agent needs before its first set_cut. */
export const CORE_SECTIONS=['intro','the-job','workflow','cutting-rules','rhythm','reading-the-checks','finish','say-why-every-call','on-this-server'];

const kChars=(n:number)=>`${(n/1000).toFixed(1)}k`;

/** What editing_guide returns with no section: version, index, core text. */
export function guideCore(graphics:boolean,labels=false):string {
  const all=guideSections(graphics,labels);
  const rest=all.filter(s=>!CORE_SECTIONS.includes(s.key));
  return `# VoxTale editing guide: skill v${guideVersion()}, core

This is the core: enough to start an edit. Fetch any other section before
you use what it covers: editing_guide with section set to its name (several:
comma-separated). Where the text says "see X", fetch section X.

Other sections (name: size):
${rest.map(s=>`- ${s.key} (${kChars(s.text.length)})`).join('\n')}

${all.filter(s=>CORE_SECTIONS.includes(s.key)).map(s=>s.text).join('\n\n')}
`;
}

/** Find a section by key, title, key prefix, or a `### ` heading inside it. */
export function findGuideSection(sections:GuideSection[],name:string):GuideSection|undefined {
  const k=slug(name);
  if(!k)return undefined;
  return sections.find(s=>s.key===k)
    ??sections.find(s=>s.key.startsWith(k))
    ??sections.find(s=>s.text.split('\n').some(l=>l.startsWith('### ')&&slug(l.slice(4)).startsWith(k)))
    ??sections.find(s=>s.key.includes(k));
}

/** editing_guide with `section`: those sections' text, or an error naming them all. */
export function guideSectionText(graphics:boolean,labels:boolean,names:string):{text:string;isError?:boolean} {
  const all=guideSections(graphics,labels);
  const wanted=names.split(',').map(n=>n.trim()).filter(Boolean);
  const found:GuideSection[]=[],missing:string[]=[];
  for(const n of wanted){
    const s=findGuideSection(all,n);
    if(!s)missing.push(n);
    else if(!found.includes(s))found.push(s);
  }
  if(missing.length||!found.length)return {isError:true,text:`No guide section ${missing.map(m=>`"${m}"`).join(', ')||'named'}. Sections: ${all.map(s=>s.key).join(', ')}.`};
  return {text:`# VoxTale editing guide: skill v${guideVersion()}, ${found.map(s=>s.key).join(', ')}\n\n${found.map(s=>s.text).join('\n\n')}\n`};
}

export const EDITDOC_GUIDE=`# EditDoc: reading a VoxTale edit

The edit lives in <folder>/.edit/edit.json (also the editdoc://current
resource). The JSON Schema is the editdoc://schema resource. This is what an
agent needs to rebuild the edit in another editor.

## Time

- Every item has \`start\` and \`end\`: seconds on the OUTPUT timeline.
- Items that play a file also have \`clipId\`, \`in\` and \`out\`: seconds in
  that file. Output length = out - in, except b-roll with \`speed\`
  (source length = output length × speed).
- \`fps\` is {num, den}; \`canvas\` is {width, height} of the output.

## Clips

\`clips[]\` lists every file: id, name, kind (video/audio/image), role,
duration, fps, width, height, hasAudio, sha256 \`hash\`. It holds no paths:
the \`clips\` tool maps each clip id to its absolute path on this machine.
\`timecodeStart\` (seconds) is added to in/out by editors that link by
timecode.

## Tracks (\`tracks\`)

Skip items whose \`status\` is "suggested". Draw order, bottom to top:
a-roll, b-roll, graphics, text, captions.

- a-roll: the speaker, back to back; also whole footage shots placed as
  their own segments (id ends \`-shot-N\`). \`gainDb\` is that segment's
  level change; -60 means muted, play no sound.
- b-roll: footage over the speaker (also screens). \`fit\` cover|contain,
  \`muted\` (default true), \`opacity\`, \`crop\` {x,y,w,h} fractions of the
  source frame, \`speed\`, \`pip\` (speaker kept in that corner over it).
- a-roll and b-roll pieces may carry \`transition\` {kind, duration}: into
  that piece from the one before it on the same track, which ends where it
  starts. kind: crossfade, dip-black, dip-white, whip (slide sideways with
  blur), zoom (scale into the join and out). Its middle is on the join:
  duration/2 either side. None = hard cut. Sound cuts straight.
- a-roll \`audioLead\` (J-cut): seconds this piece's sound starts before its
  picture, over the piece before, whose sound stops there. \`audioLag\`
  (L-cut): seconds its sound runs past its picture, over the piece after,
  whose sound starts there. Picture cuts do not move.
- zoom: punch-ins on the a-roll over [start,end). \`scale\` (1–4), focus
  \`x\`,\`y\` as fractions of the frame (stays fixed on screen), \`easeIn\` and
  \`easeOut\` seconds (0 = cut), optional \`panTo\` {x,y} reached by the end.
  \`curveIn\`/\`curveOut\`: shape of each move (smooth default, linear, snap,
  build, settle, hold); map to the editor's nearest ease.
- a-roll, b-roll, text and graphics may carry \`fadeIn\`/\`fadeOut\` seconds:
  the picture fades from and to nothing (a-roll over black) at the item's
  ends. Use the editor's opacity fade.
- captions: \`text\` shown over [start,end); \`wordStarts\` = seconds from
  start of each word, for word-by-word looks; \`y\` = centre of the line
  as a fraction of the frame height when the position is "auto" (the
  bottom, moved only clear of the mouth or an on-screen panel). The look is in
  \`styleRef.snapshot.brand.captionStyle\`. If the target editor has no
  caption track, use export_timeline's SRT or burn them in.
- text: on-screen cards: \`template\` (title, callout, lowerThird, chapter),
  \`text\`, \`subtext\`, \`position\`. \`variants\`: other versions the
  creator may switch to; show only the item's own fields.
- music, sfx, voiceover: sound files with \`gainDb\`; music has \`fadeIn\`,
  \`fadeOut\` and \`duck\` (dip under speech by \`mix.duckingDb\`).
- graphics: rendered overlays (transparent WebM files in .edit/looks/graphics/),
  by \`assetId\`. Most editors can lay them on a top track; say so if not.
  \`variants\` lists other graphics for that moment; lay only \`assetId\`.
- \`wordFixes\` [{clipId, at, text}]: the word playing at source second
  \`at\` in that clip reads \`text\`. Captions already show them; apply them
  to any transcript or subtitles you build from the clips.

## Mix (\`mix\`)

\`loudnessLufs\` (target, default -14), \`truePeakDb\`, \`speechGainDb\`,
\`duckingDb\`, \`cutFades\` (seconds of audio crossfade at every cut).

## Translating

1. Call \`clips\` for paths. 2. Read edit.json. 3. Lay a-roll first in output
order, then b-roll above it at the same output times, then sound. 4. Apply
zooms as scale/position keyframes if the editor has them; otherwise leave
them out and say so. 5. Captions as the editor's subtitles, or SRT.
6. Transitions as the editor's dissolve/dip/push on that cut, centred on it.
7. J/L cuts: unlink a-roll sound from picture and slide the sound cut.
Say what did not carry over.
`;
