import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {createHash} from 'node:crypto';
import {copyFile, mkdir, mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {test} from 'node:test';
import {promisify} from 'node:util';

// The installed MCP client is replaced only inside a throwaway installation.
function fixture(name, args) {
  const data = Buffer.from(process.env.CLIP);
  const expectedContext = {kind:'canvas',canvasId:'c2-demo',canvasRevision:1,projectId:'p2-demo'};
  const node = {id:'shot',displayId:25,label:'EP001-SH008-P01｜视频｜示例',status:'success',outputKind:'video'};
  let row;
  if (name==='app_get_state') row={project:{id:'c2-demo',name:'Demo'}};
  else if (name==='canvas_query') row={projectId:'c2-demo', nodes:[node], hasMore:false};
  else if (name==='history_list') row={records:[]};
  else if (name==='file_media_download') {
    const offset = args.offset ?? 0;
    const bytes = data.subarray(offset,offset+5);
    const checksum = b=>createHash('sha256').update(b).digest('hex');
    row = {nodeId:'shot',downloadId:'file',fileName:checksum(data)+'.mp4',totalBytes:data.length,mimeType:'video/mp4',chunkBytes:5};
    if (args.action==='read') {
      Object.assign(row,{offset, nextOffset:offset+bytes.length, bytesRead:bytes.length, data:bytes.toString('base64'),
        eof:offset+bytes.length===data.length, checksumAlgorithm:'sha256', checksum:checksum(bytes)});
      if (offset && process.env.FAULT==='chunk') row.checksum='0'.repeat(64);
      if (offset && process.env.FAULT==='switch') expectedContext.canvasId='c2-other';
    }
  } else throw Error('Unexpected call');
  return {content:[row,{expectedContext}].map(obj=>({type:'text',text:JSON.stringify(obj)}))};
}

async function install(t) {
  await mkdir(path.join(import.meta.dirname,'tmp'),{recursive:true});
  const tmp = await mkdtemp(path.join(import.meta.dirname,'tmp','archive-run-'));
  t.after(()=>rm(tmp,{recursive:true,force:true,maxRetries:5}));
  const dir = path.join(tmp,'MCP');
  const app = path.join(dir,'ai-canvas/app');
  await mkdir(path.join(app,'AI Canvas'),{recursive:true});
  const cli = `import {createHash} from 'node:crypto';
    import {createInterface} from 'node:readline';
    ${fixture.toString()}
    export function parseCliArgs() {return {};}
    export class LoopbackClient {
      request(method,{arguments:a}) {return fixture(a.name,a.arguments);}
      close() {}
    }
    if (import.meta.main) for await (const line of createInterface({input:process.stdin})) {
      const {id,method,params}=JSON.parse(line);
      if (!id) continue;
      const result=method==='tools/call'?fixture(params.name,params.arguments):{tools:[]};
      console.log(JSON.stringify({id,result}));
    }`;
  for(const sub of ['','AI Canvas']) await writeFile(path.join(app,sub,'ai-canvas-mcp.mjs'),cli);
  const file = 'canvas-video-archive.mjs';
  await copyFile(path.join(import.meta.dirname,file),path.join(dir,file));
  const scan = (clip, fault='')=>promisify(execFile)(process.execPath,[file,'--once'],{
    cwd:dir,windowsHide:true,timeout:5000,env:{...process.env,CLIP:clip,FAULT:fault}
  });
  return {scan,folder:path.join(tmp,'shiping','Demo_c2-demo')};
}

test('native output without history archives by shot number once and revisions never overwrite',async t=>{
  const {scan,folder}=await install(t);
  await scan('first-clip');
  const target=path.join(folder,'008_示例.mp4');
  assert.deepEqual(await readdir(folder),['008_示例.mp4']);
  await scan('first-clip');
  await scan('other-clip');
  assert.equal(await readFile(target,'utf8'),'first-clip');
  assert.equal(await readFile(path.join(folder,'008_示例_v02.mp4'),'utf8'),'other-clip');
  assert.equal((await readdir(folder)).length,2);
});

for(const fault of ['switch','chunk']) {
  test(`a ${fault} failure cannot publish a partial archive and the next scan recovers`,async t=>{
    const {scan,folder}=await install(t);
    await assert.rejects(scan('first-clip',fault));
    assert.deepEqual(await readdir(folder).catch(e=>{if(e.code==='ENOENT')return [];throw e;}),[]);
    await scan('first-clip');
    assert.equal(await readFile(path.join(folder,'008_示例.mp4'),'utf8'),'first-clip');
  });
}
