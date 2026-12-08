// The local editor MCP without footage or a model: what it lists before a
// project opens, its resources and prompt, and the stdio-free handler.
import {describe,expect,test} from 'bun:test';
import {mkdir,mkdtemp,readFile,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {mcpHandler,type Rpc} from '../src/video/editor/agent/mcp-protocol';
import {z} from '../src/video/editor/agent/port';
import {CORE_SECTIONS,editingGuide,findGuideSection,guideCore,guideSections,guideSectionText,guideVersion} from '../src/video/editor/local-mcp/guide';
import {localEditorServer} from '../src/video/editor/local-mcp/server';

const req=(method:string,params:unknown={},id=1):Rpc=>({jsonrpc:'2.0',id,method,params});

describe('local editor MCP',()=>{
  test('lists server and editor tools before a project opens',async()=>{
    const folder=await mkdtemp(join(tmpdir(),'edit-mcp-'));
    const answer=mcpHandler(localEditorServer({folder,graphics:false},()=>()=>{}));
    const init=await answer(req('initialize',{protocolVersion:'2025-06-18'})) as any;
    expect(init.result.capabilities).toEqual({tools:{listChanged:true},prompts:{},resources:{}});
    expect(init.result.instructions).toBeString();
    const names=((await answer(req('tools/list')) as any).result.tools as {name:string}[]).map(t=>t.name);
    for(const n of ['editing_guide','open','resume','render','sheet','clips','export_timeline','get_transcript','set_cut','finish'])expect(names).toContain(n);
    // Graphics off: no graphics tools. No moments: no find_footage.
    expect(names).not.toContain('render_graphic');
    expect(names).not.toContain('find_footage');
  });

  test('editor tools need an open project; resume says when there is none',async()=>{
    const folder=await mkdtemp(join(tmpdir(),'edit-mcp-'));
    const answer=mcpHandler(localEditorServer({folder,graphics:false},()=>()=>{}));
    const r=await answer(req('tools/call',{name:'get_transcript',arguments:{}})) as any;
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toContain('no project open');
    const resume=await answer(req('tools/call',{name:'resume',arguments:{}})) as any;
    expect(resume.result.isError).toBe(true);
  });

  test('open over an edit with a cut refuses and points to resume or restart',async()=>{
    const folder=await mkdtemp(join(tmpdir(),'edit-mcp-'));
    await mkdir(join(folder,'.edit'),{recursive:true});
    await writeFile(join(folder,'.edit','project.json'),'{}');
    await writeFile(join(folder,'.edit','edit.json'),'{}');
    const answer=mcpHandler(localEditorServer({folder,graphics:false},()=>()=>{}));
    const r=await answer(req('tools/call',{name:'open',arguments:{files:[{path:'camera.mov',role:'talk',mic:'audio.m4a'}]}})) as any;
    expect(r.result.isError).toBe(true);
    expect(r.result.content[0].text).toMatch(/An edit is already in .*resume.*restart:true/s);
    // The edit there is untouched.
    expect(await readFile(join(folder,'.edit','edit.json'),'utf8')).toBe('{}');
  });

  test('serves the EditDoc schema, the guide and the prompt',async()=>{
    const answer=mcpHandler(localEditorServer({folder:tmpdir(),graphics:true},()=>()=>{}));
    const list=(await answer(req('resources/list')) as any).result.resources.map((r:{uri:string})=>r.uri);
    expect(list).toEqual(['editdoc://guide','editdoc://schema','editdoc://current']);
    const schema=JSON.parse((await answer(req('resources/read',{uri:'editdoc://schema'})) as any).result.contents[0].text);
    expect(schema.type).toBe('object');
    expect(schema.properties.tracks).toBeDefined();
    expect((await answer(req('resources/read',{uri:'editdoc://current'})) as any).error.code).toBe(-32002);
    const prompt=(await answer(req('prompts/get',{name:'edit-video'})) as any).result;
    expect(prompt.messages[0].content.text.length).toBeGreaterThan(1000);
    expect(((await answer(req('tools/list')) as any).result.tools as {name:string}[]).map(t=>t.name)).toContain('render_graphic');
  });
});

describe('editing guide in parts',()=>{
  // Claude Code spills a tool result past ~25k tokens to a file; the core must
  // fit with room to spare, and resume must not resend the guide.
  const LIMIT=20_000;
  const call=async(answer:ReturnType<typeof mcpHandler>,name:string,args:object)=>(await answer(req('tools/call',{name,arguments:args})) as any).result;

  test('the core fits, names its version, and indexes every other section',async()=>{
    for(const [graphics,labels] of [[true,true],[false,false]] as const){
      const core=guideCore(graphics,labels);
      expect(core.length).toBeLessThan(LIMIT-2_000);
      expect(core).toContain(`skill v${guideVersion()}`);
      for(const s of guideSections(graphics,labels)){
        if(CORE_SECTIONS.includes(s.key))expect(core).toContain(s.text);
        else expect(core).toContain(`- ${s.key} (`);
      }
    }
    // Nothing lost in the cut: the sections rebuild the whole guide.
    const whole=editingGuide(true,true);
    expect(guideSections(true,true).map(s=>s.text.length).reduce((a,b)=>a+b,0)).toBeGreaterThan(whole.trim().length*0.99);
    expect(CORE_SECTIONS.every(k=>guideSections(true,true).some(s=>s.key===k))).toBe(true);
  });

  test('every section fits on its own; lookup by key, title, prefix or sub-heading',async()=>{
    const all=guideSections(true,true);
    for(const s of all)expect(s.text.length).toBeLessThan(LIMIT);
    expect(findGuideSection(all,'zoom')?.key).toBe('zoom');
    expect(findGuideSection(all,'Sound effects')?.key).toBe('sound-effects');
    expect(findGuideSection(all,'visuals')?.key).toBe('visuals-which-kind');
    expect(findGuideSection(all,'How it looks')?.key).toBe('graphics');
    expect(findGuideSection(all,'no such thing')).toBeUndefined();
    const two=guideSectionText(true,true,'captions, zoom');
    expect(two.isError).toBeUndefined();
    expect(two.text).toContain('## Captions');
    expect(two.text).toContain('## Zoom');
    expect(two.text).toContain(`skill v${guideVersion()}`);
    const bad=guideSectionText(true,true,'nope');
    expect(bad.isError).toBe(true);
    expect(bad.text).toContain('workflow');
  });

  test('editing_guide serves the core and sections; open and resume point to it',async()=>{
    const answer=mcpHandler(localEditorServer({folder:tmpdir(),graphics:true},()=>()=>{}));
    const core=await call(answer,'editing_guide',{});
    expect(core.content[0].text.length).toBeLessThan(LIMIT);
    expect(core.content[0].text).toContain('## Workflow');
    const zoom=await call(answer,'editing_guide',{section:'zoom'});
    expect(zoom.content[0].text).toContain('## Zoom');
    expect(zoom.content[0].text).not.toContain('## Workflow');
    expect((await call(answer,'editing_guide',{section:'nope'})).isError).toBe(true);
  });
});

describe('MCP protocol',()=>{
  test('serial servers run one call at a time and report progress to the caller',async()=>{
    let running=0,most=0;
    const sent:[string,any][]=[];
    const answer=mcpHandler({name:'t',version:'1',serial:true,tools:()=>[{name:'wait',description:'',input:{ms:z.number()},
      run:async({ms},ctx)=>{
        running++;most=Math.max(most,running);ctx.progress(1,2,'half');
        await new Promise(r=>setTimeout(r,ms));
        running--;
        return {text:'done'};
      }}]},(method,params)=>sent.push([method,params]));
    await Promise.all([answer(req('tools/call',{name:'wait',arguments:{ms:20},_meta:{progressToken:'p'}},1)),answer(req('tools/call',{name:'wait',arguments:{ms:5}},2))]);
    expect(most).toBe(1);
    expect(sent).toEqual([['notifications/progress',{progressToken:'p',progress:1,total:2,message:'half'}]]);
    expect(await answer({jsonrpc:'2.0',method:'notifications/initialized'})).toBeNull();
    expect((await answer(req('prompts/list')) as any).error.code).toBe(-32601);
  });
});
