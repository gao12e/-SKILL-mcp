import {createHash, randomUUID} from 'node:crypto';
import {createReadStream} from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {LoopbackClient, parseCliArgs} from './ai-canvas/app/AI Canvas/ai-canvas-mcp.mjs';

const root = import.meta.dirname;
const work = path.join(root, 'work', 'video-archive');
const exportsRoot = path.join(root, '..', 'shiping');
const manifestPath = path.join(work, 'index.json');
const lockPath = path.join(work, 'worker.lock');
const once = process.argv.includes('--once');
const canvasPid = Number(process.argv[2]);
const client = new LoopbackClient({...parseCliArgs(['--port','27149']),timeoutMs:45000});
const safe = s => String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0,100).replace(/[ .]+$/g,'') || '未命名';
const digest = data => createHash('sha256').update(data).digest('hex');

function alive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

async function acquire() {
  const ticket = path.join(work, `${process.pid}.lock`);
  await fs.writeFile(ticket, JSON.stringify({pid:process.pid,canvasPid}));
  try {
    for (let i=0; i<100; i++) {
      try { await fs.link(ticket,lockPath); return true; }
      catch (e) { if (e.code !== 'EEXIST') throw e; }
      let owner;
      try { owner = JSON.parse(await fs.readFile(lockPath,'utf8') || '0'); }
      catch (e) { if (e.code === 'ENOENT') continue; throw e; }
      if (!alive(owner.pid ?? owner)) {
        await fs.unlink(lockPath).catch(e=>{if(e.code!=='ENOENT') throw e;});
      } else if (once || owner.canvasPid === canvasPid) return false;
      else await delay(250);
    }
    throw Error('ARCHIVE_BUSY');
  } finally { await fs.unlink(ticket); }
}

async function log(event) {
  const file = path.join(work,'status.log');
  try { if ((await fs.stat(file)).size>512000) await fs.writeFile(file,''); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  await fs.appendFile(file,`${new Date().toISOString()} ${event}\n`);
}

async function call(name,args={},context) {
  const result = await client.request('tools/call',{name:'tools_call',arguments:{name,arguments:args}});
  if (result.isError) throw Error('MCP_READ_FAILED');
  const rows = result.content.filter(c=>c.type==='text').map(c=>JSON.parse(c.text));
  const current = rows.find(row=>row.expectedContext)?.expectedContext;
  if (context && ['runtimeEpoch','projectId','projectEpoch','canvasId','canvasEpoch','canvasRevision']
      .some(field=>current?.[field]!==context[field])) throw Error('CANVAS_CHANGED');
  return [rows[0],current];
}

async function hashFile(file) {
  const sum = createHash('sha256');
  for await (const chunk of createReadStream(file)) sum.update(chunk);
  return sum.digest('hex');
}

async function copyOriginal(source, temp, context) {
  const handle = await fs.open(temp,'wx');
  let offset = 0;
  try {
    while (offset < source.totalBytes) {
      const [chunk] = await call('file_media_download',{action:'read',downloadId:source.downloadId,offset},context);
      const bytes = Buffer.from(chunk.data,'base64');
      if (chunk.downloadId!==source.downloadId || chunk.nodeId!==source.nodeId || chunk.totalBytes!==source.totalBytes
          || !bytes.length || chunk.offset!==offset || bytes.length!==chunk.bytesRead || chunk.nextOffset!==offset+bytes.length
          || chunk.nextOffset>source.totalBytes || chunk.eof!==(chunk.nextOffset===source.totalBytes)
          || chunk.checksumAlgorithm!=='sha256' || digest(bytes)!==chunk.checksum) throw Error('INVALID_CHUNK');
      await handle.writeFile(bytes);
      offset = chunk.nextOffset;
    }
    if ((await handle.stat()).size!==source.totalBytes) throw Error('INCOMPLETE_COPY');
    await handle.sync();
  } finally { await handle.close(); }
  return hashFile(temp);
}

async function publish(temp,folder,stem,sum) {
  for (let version=1;;version++) {
    const suffix = version===1 ? '' : `_v${String(version).padStart(2,'0')}`;
    const dest = path.join(folder,stem+suffix+'.mp4');
    // A same-volume link publishes the verified bytes atomically and never replaces another cut.
    try { await fs.link(temp,dest); return dest; }
    catch (e) { if (e.code!=='EEXIST') throw e; }
    if (await hashFile(dest)===sum) return dest;
  }
}

async function archive(node,folder,stem,context,manifest) {
  const [source,owner] = await call('file_media_download',{action:'begin',nodeId:node.id});
  const temp = path.join(folder,`${randomUUID()}.copying`);
  try {
    if (owner?.canvasId!==context.canvasId || owner.canvasRevision!==context.canvasRevision || source.nodeId!==node.id) {
      throw Error('CANVAS_CHANGED');
    }
    if (!Number.isSafeInteger(source.totalBytes) || source.totalBytes<1 || !/\.mp4$/i.test(source.fileName)) return;
    const expected = /^([a-f0-9]{64})\.mp4$/i.exec(source.fileName)?.[1].toLowerCase();
    const prefix = `${context.canvasId}/${node.id}/`;
    const prior = expected && manifest.receipts[prefix+expected];
    if (prior && path.dirname(path.resolve(exportsRoot,prior.file))===folder) {
      try { if (await hashFile(path.join(exportsRoot,prior.file))===expected) return; }
      catch (e) { if (e.code!=='ENOENT') throw e; }
    }
    const sum = await copyOriginal(source,temp,context);
    if (expected && sum!==expected) throw Error('COPY_HASH_MISMATCH');
    const dest = await publish(temp,folder,stem,sum);
    const file = path.relative(exportsRoot,dest);
    if (manifest.receipts[prefix+sum]?.file!==file) await log('ARCHIVED '+file);
    manifest.receipts[prefix+sum] = {canvasId:context.canvasId,nodeId:node.id,sha256:sum,file};
  } finally {
    await call('file_media_download',{action:'close',downloadId:source.downloadId}).catch(()=>{});
    await fs.unlink(temp).catch(e=>{if(e.code!=='ENOENT') throw e;});
  }
}

async function scan() {
  const [info,context] = await call('app_get_state');
  if (!info.project?.id || !context?.canvasId) return;
  const nodes = [];
  for (let offset=0;;) {
    const [page] = await call('canvas_query',{nodeType:'ai-video',detail:true,limit:10,offset},context);
    if (page.projectId!==info.project.id) throw Error('CANVAS_CHANGED');
    nodes.push(...page.nodes);
    if (!page.hasMore) break;
    if (!(page.nextOffset>offset)) throw Error('INVALID_PAGE');
    offset = page.nextOffset;
  }
  const current = nodes.filter(n=>n.outputKind==='video' && n.status==='success');
  if (!current.length) return;
  let manifest;
  try { manifest = JSON.parse(await fs.readFile(manifestPath,'utf8')); }
  catch(e) { if (e.code!=='ENOENT') throw e; manifest={canvases:{},receipts:{}}; }
  const original = JSON.stringify(manifest);
  manifest.nodeNames ??= {};
  const id = context.canvasId;
  const name = manifest.canvases[id] ??= safe(info.project.name)+'_'+safe(id);
  const folder = path.resolve(exportsRoot,name);
  if (path.dirname(folder)!==exportsRoot) throw Error('UNEXPECTED_DESTINATION');
  await fs.mkdir(folder,{recursive:true});
  let failed;
  for (const node of current) {
    const label = node.label;
    const order = Number(label.match(/(?:SH|镜)(\d+)/i)?.[1] ?? label.match(/-P(\d+)/i)?.[1] ?? nodes.indexOf(node)+1);
    const stem = manifest.nodeNames[id+'/'+node.id] ??= String(order).padStart(3,'0')+'_'+safe(label.split('｜').at(-1));
    if (path.basename(stem)!==stem) throw Error('INVALID_NAME');
    try { await archive(node,folder,stem,context,manifest); }
    catch(e) {
      failed = e;
      if (e.message==='CANVAS_CHANGED') break;
    }
  }
  if (JSON.stringify(manifest)!==original) {
    const temp = manifestPath+'.tmp';
    await fs.writeFile(temp,JSON.stringify(manifest,null,2));
    await fs.rename(temp,manifestPath);
  }
  if (failed) throw failed;
}

await fs.mkdir(work,{recursive:true});
if (!once && !alive(canvasPid)) throw Error('OPEN_CANVAS_FIRST');
if (await acquire()) {
  try {
    if (once) await scan();
    else {
      await log('STARTED pid='+process.pid);
      while (alive(canvasPid)) {
        try { await scan(); }
        catch (e) {
          client.close();
          await log('SCAN_ERROR '+(/^[A-Z_]+$/.test(e.message) ? e.message : 'READ_FAILED'));
        }
        for (let i=0;i<15 && alive(canvasPid);i++) await delay(1000);
      }
    }
  } finally {
    client.close();
    await fs.unlink(lockPath);
  }
}
