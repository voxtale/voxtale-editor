// A studio or channel folder's style: voxtale-editor.json {"style":"<slug>"}
// in that folder. open, given no style, walks up from the footage folder and
// follows the first pointer it finds, so every video under a channel's folder
// gets that channel's style. use_style scope "folder" writes it.
import {existsSync} from 'node:fs';
import {readFile,writeFile} from 'node:fs/promises';
import {dirname,join,resolve} from 'node:path';

export const POINTER_FILE='voxtale-editor.json';

/** The nearest pointer at or above `dir`: its file and the style it names. */
export async function findPointer(dir:string):Promise<{file:string;style:string}|undefined> {
  for(let d=resolve(dir);;d=dirname(d)) {
    const file=join(d,POINTER_FILE);
    if(existsSync(file)) {
      const j=await readFile(file,'utf8').then(t=>JSON.parse(t) as {style?:unknown},()=>undefined);
      if(j&&typeof j.style==='string'&&j.style.trim())return {file,style:j.style.trim()};
    }
    if(dirname(d)===d)return undefined;
  }
}

/** Point `dir` (and every folder under it) at a style; other keys in the file stay. */
export async function writePointer(dir:string,style:string):Promise<string> {
  const file=join(resolve(dir),POINTER_FILE);
  const had=await readFile(file,'utf8').then(t=>JSON.parse(t) as Record<string,unknown>,()=>({}));
  await writeFile(file,`${JSON.stringify({...had,style},null,1)}\n`);
  return file;
}
