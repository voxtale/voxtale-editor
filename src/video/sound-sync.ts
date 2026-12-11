// Line up cameras and mics recorded together by their sound, pick who is
// talking, and measure a clip's sound against its picture (A/V offset).
// Method: 8 kHz mono, a 500 Hz loudness
// envelope (mean |x| over 16 samples), log-compressed and normalised, then
// FFT cross-correlation; confidence = peak over the median |c|, sure from 8.
// A/V offset scores its own way (avOffsetScore).
import {ffmpegPath} from './ffmpeg-path';

export const SYNC_RATE=8000;
const HOP=16;
export const ENVELOPE_RATE=SYNC_RATE/HOP;

/** Mono 8 kHz float samples of a file's first sound track (local ffmpeg, no network). */
export async function decodeMono(path:string,o:{rate?:number;seconds?:number;signal?:AbortSignal}={}):Promise<Float32Array> {
  const args=['-hide_banner','-nostdin','-v','error','-i',path,'-map','0:a:0','-ac','1','-ar',String(o.rate??SYNC_RATE),...(o.seconds?['-t',String(o.seconds)]:[]),'-f','f32le','-'];
  const p=Bun.spawn([ffmpegPath(),...args],{stdout:'pipe',stderr:'pipe',signal:o.signal});
  const [buf,err,code]=await Promise.all([new Response(p.stdout).arrayBuffer(),new Response(p.stderr).text(),p.exited]);
  if(code)throw new Error(`ffmpeg decode ${path}: ${err.slice(-300)}`);
  return new Float32Array(buf.slice(0,buf.byteLength-(buf.byteLength%4)));
}

/** Loudness envelope: mean |x| per 16 samples, log1p(1000 e), zero mean, unit spread. */
export function envelope(x:Float32Array,hop=HOP):Float64Array {
  const n=Math.floor(x.length/hop),e=new Float64Array(n);
  for(let i=0;i<n;i++) {
    let s=0;
    for(let k=0;k<hop;k++)s+=Math.abs(x[i*hop+k]!);
    e[i]=Math.log1p((s/hop)*1000);
  }
  let m=0;for(const v of e)m+=v;m/=n||1;
  let sd=0;for(const v of e)sd+=(v-m)**2;sd=Math.sqrt(sd/(n||1))||1;
  for(let i=0;i<n;i++)e[i]=(e[i]!-m)/sd;
  return e;
}

/** In-place radix-2 FFT (inverse when `inv`, unscaled). */
function fft(re:Float64Array,im:Float64Array,inv=false) {
  const n=re.length;
  for(let i=1,j=0;i<n;i++) {
    let bit=n>>1;
    for(;j&bit;bit>>=1)j^=bit;
    j^=bit;
    if(i<j){[re[i],re[j]]=[re[j]!,re[i]!];[im[i],im[j]]=[im[j]!,im[i]!];}
  }
  for(let len=2;len<=n;len<<=1) {
    const a=(inv?2:-2)*Math.PI/len,wr=Math.cos(a),wi=Math.sin(a);
    for(let i=0;i<n;i+=len) {
      let cr=1,ci=0;
      for(let k=0;k<len/2;k++) {
        const p=i+k,q=p+len/2,xr=re[q]!*cr-im[q]!*ci,xi=re[q]!*ci+im[q]!*cr;
        re[q]=re[p]!-xr;im[q]=im[p]!-xi;re[p]=re[p]!+xr;im[p]=im[p]!+xi;
        const t=cr*wr-ci*wi;ci=cr*wi+ci*wr;cr=t;
      }
    }
  }
}

/**
 * Where `b` sits on `a`: b[t] matches a[t + lag]. Lag in samples (positive:
 * b starts later), confidence = peak over the median |c|. `maxLag` bounds the search.
 */
export function crossCorrelate(a:ArrayLike<number>,b:ArrayLike<number>,maxLag=Infinity):{lag:number;confidence:number} {
  let n=1;while(n<a.length+b.length)n<<=1;
  const ar=new Float64Array(n),ai=new Float64Array(n),br=new Float64Array(n),bi=new Float64Array(n);
  for(let i=0;i<a.length;i++)ar[i]=a[i]!;
  for(let i=0;i<b.length;i++)br[i]=b[i]!;
  fft(ar,ai);fft(br,bi);
  for(let i=0;i<n;i++){const r=ar[i]!*br[i]!+ai[i]!*bi[i]!,m=ai[i]!*br[i]!-ar[i]!*bi[i]!;ar[i]=r;ai[i]=m;}
  fft(ar,ai,true);
  let best=-Infinity,lag=0;
  const abs:number[]=[];
  for(let i=0;i<n;i++) {
    const k=i<=n/2?i:i-n;
    if(k>a.length||-k>b.length||Math.abs(k)>maxLag)continue;
    const v=ar[i]!/n;
    abs.push(Math.abs(v));
    if(v>best){best=v;lag=k;}
  }
  abs.sort((x,y)=>x-y);
  const med=abs[Math.floor(abs.length/2)]||1e-9;
  return {lag,confidence:best/med};
}

/**
 * Each file's start on a shared clock from its envelope: pairwise matches,
 * then a tree of the surest links from the first file. Files no sure link
 * reaches come back without a start.
 */
export function placeBySound(envs:readonly {clipId:string;env:Float64Array}[],o:{rate?:number;min?:number}={}):{clipId:string;start?:number;confidence?:number}[] {
  const rate=o.rate??ENVELOPE_RATE,min=o.min??8;
  const pair=new Map<string,{lag:number;confidence:number}>();
  for(let i=0;i<envs.length;i++)for(let j=i+1;j<envs.length;j++)pair.set(`${i},${j}`,crossCorrelate(envs[i]!.env,envs[j]!.env));
  const start=new Map<number,number>([[0,0]]),conf=new Map<number,number>();
  for(;;) {
    let pick:{to:number;at:number;c:number}|null=null;
    for(const [key,m] of pair) {
      const [i,j]=key.split(',').map(Number) as [number,number];
      if(m.confidence<min)continue;
      const from=start.has(i)&&!start.has(j)?i:start.has(j)&&!start.has(i)?j:-1;
      if(from<0)continue;
      const to=from===i?j:i,at=start.get(from)!+(from===i?m.lag:-m.lag)/rate;
      if(!pick||m.confidence>pick.c)pick={to,at,c:m.confidence};
    }
    if(!pick)break;
    start.set(pick.to,pick.at);conf.set(pick.to,pick.c);
  }
  return envs.map((e,i)=>({clipId:e.clipId,...(start.has(i)?{start:start.get(i)!}:{}),...(conf.has(i)?{confidence:conf.get(i)!}:{})}));
}

/** Level in dB per `step` seconds (RMS), for picking the active mic or angle. */
export function activityLevels(x:Float32Array,rate=SYNC_RATE,step=0.1):number[] {
  const hop=Math.max(1,Math.round(rate*step)),out:number[]=[];
  for(let i=0;i+hop<=x.length;i+=hop) {
    let s=0;for(let k=i;k<i+hop;k++)s+=x[k]!*x[k]!;
    out.push(Math.max(-90,10*Math.log10(s/hop+1e-12)));
  }
  return out;
}

/** An A/V offset match counts as sure from this many spreads over the far lags. */
export const AV_SURE=4;

/** A measured A/V offset. confidence: how far the best near lag stands over lags 1-5 s away, in spreads; sure from AV_SURE. */
export interface AvOffset {offset:number;confidence:number;sure:boolean}

/**
 * A clip's A/V offset from mouth motion and loudness, one value per frame:
 * the lag (within ±maxLag s) where they agree best. Positive: the sound is
 * early, move it later. Confidence compares that agreement with lags 1-5 s
 * away (no real match there): lips and loudness agree broadly, so the peak
 * over the median of a ±0.5 s window never told a match from noise.
 * Null only when the input is too short or flat to measure.
 */
export function avOffsetScore(motion:readonly number[],loud:readonly number[],fps:number,maxLag=0.5):AvOffset|null {
  const n=Math.min(motion.length,loud.length);
  const z=(xs:readonly number[])=>{const m=xs.reduce((s,x)=>s+x,0)/(n||1),sd=Math.sqrt(xs.reduce((s,x)=>s+(x-m)**2,0)/(n||1));return sd?xs.map(x=>(x-m)/sd):null;};
  const a=z(motion.slice(0,n)),b=z(loud.slice(0,n));
  if(!a||!b)return null;
  const near=Math.round(maxLag*fps),gap=Math.max(near+1,Math.round(fps)),far=Math.round(5*fps);
  if(n<far*2)return null;
  // Mean product at lag k: loud[t] against motion[t+k].
  const at=(k:number)=>{let s=0,c=0;for(let t=Math.max(0,-k);t<n&&t+k<n;t++){s+=b[t]!*a[t+k]!;c++;}return c?s/c:0;};
  let best=-Infinity,lag=0;
  for(let k=-near;k<=near;k++){const v=at(k);if(v>best){best=v;lag=k;}}
  const off:number[]=[];
  for(let k=gap;k<=far;k++)off.push(at(k),at(-k));
  const m=off.reduce((s,x)=>s+x,0)/off.length,sd=Math.sqrt(off.reduce((s,x)=>s+(x-m)**2,0)/off.length)||1e-9;
  const confidence=Math.round((best-m)/sd*10)/10;
  return {offset:Math.round(lag/fps*1000)/1000,confidence,sure:confidence>=AV_SURE};
}

/** avOffsetScore when the match is sure, else null. */
export function avOffsetFrom(motion:readonly number[],loud:readonly number[],fps:number,maxLag=0.5):{offset:number;confidence:number}|null {
  const r=avOffsetScore(motion,loud,fps,maxLag);
  return r?.sure?{offset:r.offset,confidence:r.confidence}:null;
}

type Box={x:number;y:number;w:number;h:number};
/**
 * Where a front-facing speaker's mouth may be, as fractions of the frame:
 * the wide lower middle first, then tighter boxes. A wide box also catches
 * head and shoulder motion, which drowns the lips; the surest box wins.
 */
export const MOUTH_BOXES:readonly Box[]=[{x:0.3,y:0.45,w:0.4,h:0.35},{x:0.4,y:0.45,w:0.2,h:0.15},{x:0.4,y:0.55,w:0.2,h:0.15},{x:0.4,y:0.65,w:0.2,h:0.15}];

async function mouthMotion(path:string,b:Box,t:string,signal?:AbortSignal):Promise<number[]> {
  const vf=`crop=iw*${b.w}:ih*${b.h}:iw*${b.x}:ih*${b.y},scale=160:-2,format=gray,tblend=all_mode=difference,signalstats,metadata=print:key=lavfi.signalstats.YAVG:file=-`;
  const p=Bun.spawn([ffmpegPath(),'-hide_banner','-nostdin','-v','error','-t',t,'-i',path,'-map','0:v:0','-vf',vf,'-f','null','-'],{stdout:'pipe',stderr:'pipe',signal});
  const [out,err,code]=await Promise.all([new Response(p.stdout).text(),new Response(p.stderr).text(),p.exited]);
  if(code)throw new Error(`ffmpeg motion ${path}: ${err.slice(-300)}`);
  return [...out.matchAll(/YAVG=([\d.]+)/g)].map(m=>Number(m[1]));
}

/**
 * How much the sound rises into each frame (dB up from the frame before, 0
 * when it falls): word onsets, where the lips open. Mouth motion is a change
 * per frame, so it is matched against a change in sound, not the level: lips
 * move most as a word starts, while the level stays up through the word, and
 * that pull read the offset 120-200 ms too early on Dec 10/11 talking heads.
 */
export function loudRise(levels:readonly number[]):number[] {
  return levels.map((x,i)=>i?Math.max(0,x-levels[i-1]!):0);
}

/**
 * Measure a video's A/V offset over its first `seconds`: frame-to-frame
 * change in a mouth box (fractions of the frame; default: each of
 * MOUTH_BOXES, the surest wins) against the rise in sound per frame
 * (loudRise). Local ffmpeg only. Comes back unsure too, as a best guess; null
 * only when there is too little to measure.
 */
export async function measureAvOffset(path:string,fps:number,o:{box?:Box;seconds?:number;signal?:AbortSignal}={}):Promise<(AvOffset&{box:Box})|null> {
  const t=String(o.seconds??60);
  const pcm=await decodeMono(path,{seconds:Number(t),signal:o.signal});
  const loud=loudRise(activityLevels(pcm,SYNC_RATE,1/fps));
  let best:(AvOffset&{box:Box})|null=null;
  for(const box of o.box?[o.box]:MOUTH_BOXES) {
    const motion=await mouthMotion(path,box,t,o.signal);
    const r=motion.length>fps*5?avOffsetScore(motion,loud,fps):null;
    if(r&&(!best||r.confidence>best.confidence))best={...r,box};
  }
  return best;
}
