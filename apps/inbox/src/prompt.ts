// The task the runner hands an agent for one video folder. Text lives in the
// prompt registry (id inbox.run); this fills its slots from the brief.
import {promptText, registerPrompt} from 'voxtale-editor/prompts';
import type {Brief} from './brief';

export const RUN_PROMPT_ID='inbox.run';

registerPrompt(RUN_PROMPT_ID,{
  1:`Edit the video in {{folder}} from its brief. Work on this machine through the voxtale-editor MCP (the local editor); packaging through the VoxTale MCP.

Footage (raw/): {{files}}
Brief: {{brief_path}}

Outputs asked for:
{{outputs}}

Do this:
1. Call editing_guide first and follow it; fetch the sections it names that this brief needs.
2. Open ONE project with folder {{folder}} and the files under raw/ (paths relative to the folder). Pick each file's role from what it shows.{{style_line}}{{offset_line}}
3. Make the first output, then new_version for each other output so each one is a version of the same project. Render each into its folder: youtube/, x/, short/ (final.mp4).
4. Screenshot every link in "Insert screenshots" with a headless browser, save the images under assets/, and place each one where the brief says (or where the words mention it).
5. Packaging: make the options with the VoxTale MCP, using the face photo the brief names (none named: no face). Save the images under packaging/.
6. Follow the brief's notes over any default.
7. Write report.md in {{folder}}: what you made (paths), the choices you made, anything you skipped or could not do, and what to check by eye.
8. Last, edit the status line at the top of {{brief_path}}: "status: done" when every output asked for exists, else "status: failed" with the reason in report.md.

The brief, as the creator wrote it:
---
{{brief}}
---`,
});

const OUTPUT_TEXT={
  youtube:'YouTube 16:9, long-form rules -> youtube/',
  x:'X 16:9 with captions the whole way -> x/',
  short:'Short 9:16, 30-60 s, the strongest self-contained stretch -> short/',
  packaging:'Packaging options via the VoxTale MCP -> packaging/',
} as const;

export const outputLines=(b:Brief):string[]=>{
  const lines:string[]=[];
  for(const k of ['youtube','x','short','packaging'] as const){
    if(!b.outputs[k])continue;
    let line=`- ${OUTPUT_TEXT[k]}`;
    if(k==='packaging')line+=`: ${b.packagingCount??2} option${(b.packagingCount??2)===1?'':'s'}, face photo: ${b.facePhoto||'none'}`;
    if(k!=='packaging'&&b.captionLook)line+=`; captions: ${b.captionLook}`;
    lines.push(line);
  }
  if(b.links.length)lines.push(`- Insert screenshots of: ${b.links.map(l=>l.note?`${l.url} (${l.note})`:l.url).join('; ')}`);
  return lines.length?lines:['- None ticked: read the notes; if they name no output, make the YouTube 16:9 version.'];
};

export type PromptInput={folder:string;briefPath:string;brief:Brief;briefText:string;files:string[]};

export const buildPrompt=({folder,briefPath,brief,briefText,files}:PromptInput):string=>{
  const slots:Record<string,string>={
    folder,
    brief_path:briefPath,
    files:files.length?files.map(f=>`raw/${f}`).join(', '):'(none)',
    outputs:outputLines(brief).join('\n'),
    style_line:brief.style?` Use the style folder "${brief.style}".`:'',
    offset_line:brief.avOffset?` Set the A/V offset: ${brief.avOffset} (set_av_offset).`:'',
    brief:briefText.trim(),
  };
  return promptText(RUN_PROMPT_ID).replace(/\{\{(\w+)\}\}/g,(m,k:string)=>slots[k]??m);
};
