// brief.md: the creator's brief for one video folder. The `status:` line gates
// the run: draft (nothing runs) -> ready (set by the creator) -> running -> done | failed.

export const STATUSES=['draft','ready','running','done','failed'] as const;
export type Status=typeof STATUSES[number];

export type OutputKey='youtube'|'x'|'short'|'packaging';
export type Link={url:string;note:string};
export type Brief={
  status:Status|null;           // null: no or unknown status line
  outputs:Record<OutputKey,boolean>;
  packagingCount:number|null;
  facePhoto:string;
  captionLook:string;
  links:Link[];
  avOffset:string;
  style:string;
  notes:string;
};

const OUTPUT_LABELS:[OutputKey,RegExp][]=[
  ['youtube',/^youtube\b/i],
  ['x',/^x\b/i],
  ['short',/^short\b/i],
  ['packaging',/^packaging\b/i],
];

export const briefTemplate=(slug:string):string=>`status: draft
<!-- Nothing runs while draft. Fill this in, then change draft to ready. The inbox then writes running, done or failed here. -->

# Brief: ${slug}

Footage: raw/. Drop more there until you set ready.

## Outputs
<!-- Tick what you want: [x]. -->
- [ ] YouTube 16:9 (long-form rules)
- [ ] X 16:9 (captions the whole way)
- [ ] Short 9:16 (30-60 s, the strongest self-contained stretch)
- [ ] Packaging options (VoxTale MCP)
  - count: 2
  - face photo:

## Captions
caption look:
<!-- e.g. "Short look (bold Montserrat) on every output". Blank: each output's default. -->

## Insert screenshots
<!-- One link per line (tweet, page), then where it goes, e.g.
- https://x.com/me/status/123 when I mention the tweet -->
-

## Sync
av offset:
<!-- e.g. +190 ms on the BlitzRecorder takes. Blank: none. -->

## Style
style:
<!-- A style folder by name (the editor's styles tool lists them). Blank: default. -->

## Notes

`;

const stripComments=(s:string)=>s.replace(/<!--[\s\S]*?-->/g,'');

// Sections by `## heading`, lowercased; text before the first heading is ''.
const sections=(text:string):Map<string,string>=>{
  const out=new Map<string,string>();let key='',buf:string[]=[];
  for(const line of text.split('\n')){
    const h=/^##\s+(.+?)\s*$/.exec(line);
    if(h){out.set(key,buf.join('\n'));key=h[1]!.toLowerCase();buf=[];}else buf.push(line);
  }
  out.set(key,buf.join('\n'));
  return out;
};

const field=(text:string,name:string):string=>{
  const m=new RegExp(`^\\s*(?:-\\s*)?${name}\\s*:[ \\t]*(.*)$`,'im').exec(text);
  return m?m[1]!.trim():'';
};

export const parseStatus=(text:string):Status|null=>{
  const m=/^\s*status\s*:\s*([a-z]+)/im.exec(stripComments(text));
  const s=m?.[1]!.toLowerCase();
  return s&&(STATUSES as readonly string[]).includes(s)?s as Status:null;
};

export const parseBrief=(raw:string):Brief=>{
  const text=stripComments(raw.replace(/\r\n/g,'\n'));
  const sec=sections(text);
  const outputs:Record<OutputKey,boolean>={youtube:false,x:false,short:false,packaging:false};
  for(const line of (sec.get('outputs')??'').split('\n')){
    const m=/^\s*[-*]\s*\[([ xX])\]\s*(.+)$/.exec(line);
    if(!m)continue;
    const hit=OUTPUT_LABELS.find(([,re])=>re.test(m[2]!.trim()));
    if(hit)outputs[hit[0]]=m[1]!.toLowerCase()==='x';
  }
  const pkg=sec.get('outputs')??'';
  const count=Number.parseInt(field(pkg,'count'),10);
  const links:Link[]=[];
  for(const line of (sec.get('insert screenshots')??'').split('\n')){
    for(const m of line.matchAll(/https?:\/\/[^\s<>()]+/g)){
      const note=line.replace(m[0],'').replace(/^\s*[-*]\s*/,'').replace(/^[\s:,-]+|[\s:,-]+$/g,'').trim();
      links.push({url:m[0].replace(/[.,;:!?]+$/,''),note});
    }
  }
  return {
    status:parseStatus(raw),
    outputs,
    packagingCount:Number.isFinite(count)&&count>0?count:null,
    facePhoto:field(pkg,'face photo'),
    captionLook:field(sec.get('captions')??'','caption look'),
    links,
    avOffset:field(sec.get('sync')??'','av offset'),
    style:field(sec.get('style')??'','style'),
    notes:(sec.get('notes')??'').trim(),
  };
};

// Rewrite the status line in place (adds one on top when missing).
export const setStatus=(raw:string,status:Status):string=>{
  const re=/^(\s*status\s*:\s*)([a-z]*)(.*)$/im;
  return re.test(raw)?raw.replace(re,(_,a:string,_b:string,c:string)=>`${a}${status}${c}`):`status: ${status}\n${raw}`;
};
