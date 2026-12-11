// A style's drawing look on one sample board ("code vs docs"), rendered with
// the graphics renderer and cut to a still: set_drawing shows it, so the look
// is checked before it lands on any video.
import {cp,mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnText} from '../../../spawn';
import {ffmpegPath} from '../../ffmpeg-path';
import type {HtmlRenderer} from '../agent/frames';
import type {Drawing} from '../agent/sandbox/remotion/scenes/drawing';
import type {BoardElement} from '../agent/sandbox/remotion/scenes/schemas';

export const SAMPLE_SECONDS=3.2;
/** The sample board, laid out for 16:9; every element lands inside the first 2 s. */
export const SAMPLE_ELEMENTS:BoardElement[]=[
  {kind:'title',text:'Code vs docs',sub:'FIG. 01',at:0},
  {kind:'box',id:'code',x:0.156,y:0.4,w:0.24,h:0.23,text:'code',sub:'how it works',at:0.4},
  {kind:'box',id:'docs',x:0.604,y:0.4,w:0.24,h:0.23,text:'docs',sub:'why it exists',at:0.9},
  {kind:'arrow',from:'docs',to:'code',text:'explains',at:1.4},
  {kind:'tick',x:0.84,y:0.75,at:1.9},
];

/** PNG of the sample board in these tokens near its end; undefined with the reason when it could not render. */
export async function drawingSample(render:HtmlRenderer,tokens:Drawing,brand:{fonts:{family:string;file:string}[];files:{name:string;path:string}[]}):Promise<{png:Uint8Array}|{error:string}> {
  const root=await mkdtemp(join(tmpdir(),'vt-drawing-')),dir=join(root,'in');
  try {
    await mkdir(join(dir,'brand'),{recursive:true});
    for(const f of brand.files)await cp(f.path,join(dir,'brand',f.name)).catch(()=>undefined);
    await writeFile(join(dir,'index.html'),'<!doctype html><html><head></head><body></body></html>');
    await writeFile(join(dir,'scene.json'),JSON.stringify({scene:'Board',props:{style:{},panel:'right',elements:SAMPLE_ELEMENTS,tokens,...(brand.fonts.length?{brandFonts:brand.fonts}:{})}}));
    const r=await render({dir,width:1280,height:720,seconds:SAMPLE_SECONDS});
    if(!r.ok||!r.webm)return {error:r.report};
    // Over mid grey, so a transparent or panel board still reads.
    const png=join(root,'sample.png');
    const ff=await spawnText(ffmpegPath(),['-y','-loglevel','error','-f','lavfi','-i','color=c=0x6b6f76:s=1280x720','-c:v','libvpx-vp9','-ss',String(SAMPLE_SECONDS-0.5),'-i',r.webm,
      '-filter_complex','[1]setpts=PTS-STARTPTS[g];[0][g]overlay=format=auto','-frames:v','1',png],{timeoutMs:60_000});
    if(ff.code)return {error:`still failed: ${ff.stderr.slice(-400)}`};
    return {png:new Uint8Array(await readFile(png))};
  } finally {await rm(root,{recursive:true,force:true});}
}
