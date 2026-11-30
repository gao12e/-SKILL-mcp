import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const work = path.join(root, 'work', 'video-archive');
const exportsRoot = path.join(root, '..', 'shiping');
await fs.mkdir(work, { recursive: true });
let lock;
try { lock = await fs.open(path.join(work, 'worker.lock'), 'wx'); }
catch (e) {
  if (e.code !== 'EEXIST') throw e;
  const pid = Number(await fs.readFile(path.join(work, 'worker.lock'), 'utf8'));
  let alive = false;
  try { process.kill(pid, 0); alive = true; } catch (e) { if(e.code==='EPERM') alive=true; }
  if (alive) process.exit(0);
  await fs.unlink(path.join(work, 'worker.lock'));
  lock = await fs.open(path.join(work, 'worker.lock'), 'wx');
}
await lock.writeFile(String(process.pid));
const manifestPath = path.join(work, 'index.json');
let manifest;
try { manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8')); }
catch(e) { if(e.code!=='ENOENT') throw e; manifest={canvases:{},receipts:{}}; }
manifest.canvases['c2-b5e7831e-527e-431c-9f10-7a0c1328be09'] ??= '第十家_汇流城';
const safe = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[ .]+$/g,'').slice(0,100) || '未命名';
const hash = async p => crypto.createHash('sha256').update(await fs.readFile(p)).digest('hex');
const inside = (base,p) => { const r=path.relative(base,p); return r && !r.startsWith('..') && !path.isAbsolute(r); };
const log = async event => {
  const p=path.join(work,'status.log');
  try { if((await fs.stat(p)).size>512000) await fs.writeFile(p,''); } catch(e) { if(e.code!=='ENOENT') throw e; }
  await fs.appendFile(p,`${new Date().toISOString()} ${event}\n`);
};
let next=0, child, names=new Set(); const pending=new Map();
function rpc(method,params) {
  const id=++next;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>{pending.delete(id);reject(new Error('MCP_TIMEOUT'));},45000);
    pending.set(id,{resolve,reject,timer});
    child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
  });
}
function unpack(result) {
  const rows=[];
  for(const c of result.content??[]) if(c.type==='text') { try {rows.push(JSON.parse(c.text));} catch {} }
  if(result.isError || rows.some(x=>x.errorCode)) throw new Error(rows.find(x=>x.errorCode)?.errorCode || 'MCP_READ_ERROR');
  return rows;
}
async function call(name,args) {
  const result=await rpc('tools/call', names.has('tools_call') ? {name:'tools_call',arguments:{name,arguments:args}} : {name,arguments:args});
  return unpack(result);
}
async function connect() {
  child=spawn(process.execPath,[path.join(root,'ai-canvas','app','ai-canvas-mcp.mjs'),'--port','27149'],{windowsHide:true,cwd:root,stdio:['pipe','pipe','pipe']});
  child.stderr.on('data',()=>{});
  createInterface({input:child.stdout}).on('line',line=>{
    let msg;try{msg=JSON.parse(line);}catch{return;}
    if(msg.method==='ping'&&msg.id) child.stdin.write(JSON.stringify({jsonrpc:'2.0',id:msg.id,result:{}})+'\n');
    const p=pending.get(msg.id);if(!p)return;clearTimeout(p.timer);pending.delete(msg.id);
    msg.error?p.reject(new Error('MCP_RPC_ERROR')):p.resolve(msg.result);
  });
  child.on('exit',()=>{for(const p of pending.values()){clearTimeout(p.timer);p.reject(new Error('MCP_EXIT'));}pending.clear();});
  await rpc('initialize',{protocolVersion:'2024-11-05',capabilities:{},clientInfo:{name:'canvas-video-archive-readonly',version:'1.0'}});
  child.stdin.write(JSON.stringify({jsonrpc:'2.0',method:'notifications/initialized'})+'\n');
  const list=await rpc('tools/list',{}); names=new Set(list.tools.map(t=>t.name));
}
async function scan() {
  const state=await call('app_get_state',{});
  const info=state.find(x=>x.project?.id);if(!info)return;
  const context=state.find(x=>x.expectedContext)?.expectedContext;
  const canvasId=context?.canvasId ?? info.project.id;
  let nodes=[];let offset=0;let queryContext;
  for(;;){
    const rows=await call('canvas_query',{nodeType:'ai-video',detail:true,limit:50,offset});
    const page=rows.find(x=>x.nodes);const c=rows.find(x=>x.expectedContext)?.expectedContext;
    if(!page || page.projectId!==info.project.id || c?.canvasId!==canvasId) throw new Error('CANVAS_CHANGED');
    queryContext ??= c;
    if(c?.canvasRevision!==queryContext.canvasRevision)throw new Error('CANVAS_CHANGED');
    nodes.push(...page.nodes);if(!page.hasMore)break;offset=page.nextOffset??offset+page.returned;
  }
  if(!nodes.some(n=>n.outputKind==='video'))return;
  const hist=await call('history_list',{nodeType:'ai-video'});
  const hc=hist.find(x=>x.expectedContext)?.expectedContext;
  if(hc?.canvasId!==canvasId || hc?.canvasRevision!==queryContext.canvasRevision)throw new Error('CANVAS_CHANGED');
  const records=hist.find(x=>x.records)?.records??[];
  const current=nodes.filter(n=>n.outputKind==='video').sort((a,b)=>{
    const ka=a.label.match(/(?:SH|镜)(\d+).*?(?:P(\d+))?/i);const kb=b.label.match(/(?:SH|镜)(\d+).*?(?:P(\d+))?/i);
    return (ka&&kb ? a.label.localeCompare(b.label,undefined,{numeric:true}) : a.displayId-b.displayId);
  });
  const folder=manifest.canvases[canvasId] ??= safe(info.project.name)+'_'+safe(canvasId);
  const destRoot=path.join(exportsRoot,folder);await fs.mkdir(destRoot,{recursive:true});
  for(let i=0;i<current.length;i++) {
    const node=current[i];
    const rec=records.filter(r=>r.nodeId===node.id&&r.status==='success').sort((a,b)=>b.timestamp-a.timestamp)[0];
    if(!rec) continue;
    const prior=manifest.receipts[rec.id];
    if(prior){try{await fs.access(path.join(exportsRoot,prior.file));continue;}catch(e){if(e.code!=='ENOENT')throw e;}}
    const u=rec.outputPreview;
    if(!u?.startsWith('http://asset.localhost/')) {await log('SKIP_NO_LOCAL_FILE '+node.displayId);continue;}
    const src=path.resolve(decodeURIComponent(u.slice('http://asset.localhost/'.length)));
    if(!inside(path.join(root,'ai-canvas','projects'),src)||path.extname(src).toLowerCase()!=='.mp4')throw new Error('UNEXPECTED_SOURCE');
    const stat=await fs.stat(src);if(!stat.size)continue;
    const label=rec.nodeLabel.split('｜').at(-1);
    const order=Number(rec.nodeLabel.match(/-P(\d+)/)?.[1]??i+1);
    manifest.nodeNames ??= {};
    const stableKey=canvasId+'/'+node.id;
    const stem=manifest.nodeNames[stableKey] ??= String(order).padStart(3,'0')+'_'+safe(label);
    const sum=await hash(src);let dst=path.join(destRoot,stem+'.mp4');let version=1;
    for(;;){
      try{if(await hash(dst)===sum)break;dst=path.join(destRoot,stem+'_v'+String(++version).padStart(2,'0')+'.mp4');}
      catch(e){if(e.code!=='ENOENT')throw e;
        const temp=dst+'.copying';await fs.copyFile(src,temp);
        if(await hash(temp)!==sum)throw new Error('COPY_HASH_MISMATCH');
        await fs.rename(temp,dst);break;
      }
    }
    manifest.receipts[rec.id]={canvasId,nodeId:node.id,sha256:sum,file:path.relative(exportsRoot,dst)};
    await log('ARCHIVED '+path.relative(exportsRoot,dst));
  }
  const temp=manifestPath+'.tmp';await fs.writeFile(temp,JSON.stringify(manifest,null,2));await fs.rename(temp,manifestPath);
}
try {
  await connect();
  if(process.argv.includes('--once')){await scan();console.log('Archive scan completed');}
  else {await log('STARTED pid='+process.pid);for(;;){try{await scan();}catch(e){await log('SCAN_ERROR '+(e.message?.match(/^[A-Z_]+$/)?e.message:'READ_FAILED'));}await new Promise(r=>setTimeout(r,15000));}}
} finally {
  child?.stdin.end();child?.kill();await lock.close();await fs.unlink(path.join(work,'worker.lock')).catch(()=>{});
}
