// Pure helpers: which files count as footage, when a file has stopped growing,
// which drops belong to one video, and folder names.

const MEDIA=new Set(['mp4','mov','m4v','mkv','webm','avi','mts','m2ts','mxf','wav','mp3','m4a','aac','aif','aiff','flac']);
const PARTIAL=/\.(part|crdownload|download|tmp|partial)$/i;

export const isMedia=(name:string):boolean=>{
  if(name.startsWith('.')||PARTIAL.test(name))return false;
  const ext=name.split('.').pop()?.toLowerCase();
  return !!ext&&ext!==name.toLowerCase()&&MEDIA.has(ext);
};

export type Probe={size:number;mtimeMs:number};
export type Seen={size:number;mtimeMs:number;firstSeen:number;stableSince:number};

// Track one file across polls. It is settled once size and mtime have not
// changed for `settleMs` and it is not empty (recorders write as they go).
export const observe=(prev:Seen|undefined,p:Probe,now:number):Seen=>
  prev&&prev.size===p.size&&prev.mtimeMs===p.mtimeMs
    ?prev
    :{size:p.size,mtimeMs:p.mtimeMs,firstSeen:prev?.firstSeen??now,stableSince:now};

export const isSettled=(s:Seen,now:number,settleMs:number):boolean=>s.size>0&&now-s.stableSince>=settleMs;

export type Group={folder:string;lastDrop:number};

// A drop joins the newest group if it came within `windowMs` of that group's
// last drop (camera + screen + audio of one take); else it starts a new video.
export const pickGroup=(groups:Group[],dropAt:number,windowMs:number):Group|null=>{
  const last=[...groups].sort((a,b)=>b.lastDrop-a.lastDrop)[0];
  return last&&Math.abs(dropAt-last.lastDrop)<=windowMs?last:null;
};

export const slugify=(name:string):string=>{
  const base=name.replace(/\.[^.]+$/,'');
  const s=base.normalize('NFKD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,40).replace(/-+$/,'');
  return s||'video';
};

export const localDate=(ms:number):string=>{
  const d=new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
};

// <date>-<slug>, with -2, -3... when taken.
export const folderName=(date:string,slug:string,taken:(name:string)=>boolean):string=>{
  const base=`${date}-${slug}`;
  if(!taken(base))return base;
  for(let i=2;;i++)if(!taken(`${base}-${i}`))return `${base}-${i}`;
};

// A video folder the inbox made: date-prefixed.
export const isVideoFolder=(name:string):boolean=>/^\d{4}-\d{2}-\d{2}-./.test(name);
