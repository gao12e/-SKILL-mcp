import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, open, readdir, rename, stat, unlink } from 'node:fs/promises';
import { createServer } from 'node:http';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import {setTimeout as delay} from 'node:timers/promises';

const origin = 'https://www.cnhall.com';
const model = 'grok-imagine-video-1.5';
const submitPath = '/v1/videos/generations';
const maxBody = 48 * 1024 * 1024;
const ratios = new Set(['16:9','9:16','1:1','4:3','3:4','3:2','2:3']);
const jobId = /^[a-zA-Z0-9_-]{1,128}$/;
const lifetime = 24 * 60 * 60_000;
const defaultCache = path.resolve(import.meta.dirname, '../../tmp/grok-video');
const retryableStatus = new Set([408, 500, 502, 503, 504]);
const retryableNetwork = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

class UpstreamError extends RequestError {}

function taskKey(authorization, id) {
  return createHash('sha256').update(authorization).update('\0').update(id).digest('hex');
}

// Only read an existing job. Never replay a generation, auth failure, or rejected payload.
async function readOriginal(read, signal, allowPending404) {
  for (let attempt = 0; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await read();
    } catch (error) {
      const transient = error instanceof UpstreamError
        ? retryableStatus.has(error.status) || (allowPending404 && error.status === 404)
        : error.name === 'TimeoutError' || retryableNetwork.has(error.cause?.code ?? error.code);
      if (signal.aborted || !transient || attempt >= 2) throw error;
      await delay(attempt === 0 ? 1000 : 3000, undefined, {signal});
    }
  }
}

function send(res, status, data) {
  res.writeHead(status, {'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store'});
  res.end(JSON.stringify(data));
}

async function readForm(req) {
  const type = req.headers['content-type'] || '';
  if (!/^multipart\/form-data;/i.test(type)) throw new RequestError(415, '请使用画布文件直传协议');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > maxBody * 0.75) throw new RequestError(413, '请压缩参考图后再提交');
    chunks.push(chunk);
  }
  try {
    return await new Response(Buffer.concat(chunks), {headers:{'content-type':type}}).formData();
  } catch {
    throw new RequestError(400, '无法解析画布的图片表单');
  }
}

async function inlineImage(file) {
  if (!(file instanceof File)) throw new RequestError(400, '请传入本地图片文件');
  const bytes = Buffer.from(await file.arrayBuffer());
  let mime;
  if (bytes.subarray(0,8).toString('hex') === '89504e470d0a1a0a') mime = 'image/png';
  else if (bytes.subarray(0,3).toString('hex') === 'ffd8ff') mime = 'image/jpeg';
  else if (bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP') mime = 'image/webp';
  else throw new RequestError(400, '参考图应为 PNG、JPEG 或 WebP');
  return {url:`data:${mime};base64,${bytes.toString('base64')}`};
}

export async function videoBody(form) {
  const prompt = form.get('prompt');
  const duration = Number(form.get('duration'));
  const ratio = form.get('aspect_ratio');
  const resolution = String(form.get('resolution')).replace(/^(480|720|1080)$/,'$1p');
  if (form.get('model') !== model || typeof prompt !== 'string' || !prompt.trim()) {
    throw new RequestError(400, '请检查视频模型和提示词');
  }
  if (!Number.isInteger(duration) || duration < 1 || duration > 15 || !ratios.has(ratio)
      || !['480p','720p','1080p'].includes(resolution)) {
    throw new RequestError(400, '请检查视频时长、比例和分辨率');
  }
  const body = {model, prompt, duration, aspect_ratio:ratio, resolution};
  if (form.has('generate_audio')) body.generate_audio = form.get('generate_audio') === 'true';
  const images = form.getAll('images');
  const first = form.getAll('first_frame');
  const last = form.getAll('last_frame');
  if (first.length > 1 || last.length > first.length || (images.length && first.length)) {
    throw new RequestError(400, '请选择首尾帧或普通参考图中的一种模式，尾帧需搭配首帧');
  }
  if (images.length > 7 || (images.length > 1 && resolution === '1080p')) {
    throw new RequestError(400, '多参考模式最多 7 张图，支持 480p 和 720p');
  }
  if (images.length) body.reference_images = await Promise.all(images.map(inlineImage));
  if (first.length) body.image = await inlineImage(first[0]);
  if (last.length) body.last_frame = await inlineImage(last[0]);
  const json = JSON.stringify(body);
  if (Buffer.byteLength(json) > maxBody) throw new RequestError(413, '编码后的请求超过 48 MiB');
  return json;
}

async function downloadVideo(request, id, authorization, file, signal) {
  const upstream = await request(`${origin}/v1/videos/${id}/content`, {
    method: 'GET', headers: {Authorization: authorization}, redirect: 'error', signal
  });
  const type = upstream.headers.get('content-type')?.split(';')[0].trim().toLowerCase();
  if (upstream.status !== 200 || !upstream.body || !['video/mp4','application/octet-stream'].includes(type)) {
    await upstream.body?.cancel();
    if (upstream.ok) throw new RequestError(502, '上游未返回可保存的视频文件');
    throw new UpstreamError(upstream.status, `cnhall 视频下载异常（HTTP ${upstream.status}）`);
  }
  const output = createWriteStream(file, {flags:'wx'});
  const closed = new Promise(resolve => output.once('close', resolve));
  try {
    await pipeline(upstream.body, output, {signal});
  } catch (error) {
    // The source can fail before Windows has finished opening the destination.
    await closed;
    await unlink(file).catch(e=>{if (e.code !== 'ENOENT') throw e;});
    throw error;
  }
  const handle = await open(file, 'r');
  try {
    const {size} = await handle.stat();
    const expected = upstream.headers.get('content-length');
    const header = Buffer.alloc(12);
    await handle.read(header, 0, header.length, 0);
    if (size < 12 || header.toString('ascii', 4, 8) !== 'ftyp'
        || (expected && !upstream.headers.has('content-encoding') && size !== Number(expected))) {
      throw new RequestError(502, '视频文件不完整，请继续取回原任务');
    }
    return size;
  } finally {
    await handle.close();
  }
}

async function fingerprint(file) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

// The filename binds the connection and task to a verified payload. Only a complete
// download is renamed into this namespace. Interrupted transfers are never served.
async function restore(cache, key) {
  const {dir, downloads} = cache;
  await mkdir(dir, {recursive:true});
  for (const name of await readdir(dir)) {
    const ready = /^([0-9a-f]{64})\.([0-9a-f]{64})\.mp4$/.exec(name);
    if (!ready && !/^[0-9a-f-]{36}\.part$/.test(name)) continue;
    const file = path.join(dir,name);
    try {
      const {mtimeMs, size} = await stat(file);
      const remaining = mtimeMs + (ready ? lifetime : 3600_000) - Date.now();
      if (remaining <= 0) {
        await unlink(file);
      } else if (ready?.[1] === key) {
        if (await fingerprint(file) !== ready[2]) {
          await unlink(file);
        } else if (!downloads.has(key)) {
          const expiry = setTimeout(() => clearDownload(downloads,key), remaining).unref();
          downloads.set(key, {file, size, expiry});
        }
      }
    } catch (error) {
      if (!['ENOENT','EBUSY','EPERM'].includes(error.code)) throw error;
    }
  }
}

// Keep polling responsive while the provider is still transferring the finished video.
function startDownload(cache, key, id, authorization, request, confirmed = false) {
  const {dir, downloads} = cache;
  if (downloads.has(key)) return downloads.get(key);
  const file = path.join(dir,`${randomUUID()}.part`);
  const controller = new AbortController();
  const entry = {file, controller};
  downloads.set(key, entry);
  const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(600_000)]);
  entry.pending = readOriginal(() => downloadVideo(request, id, authorization, file, signal), signal, confirmed)
    .then(async size => {
      const finalPath = path.join(dir,`${key}.${await fingerprint(file)}.mp4`);
      await rename(file,finalPath);
      entry.file = finalPath;
      entry.size = size;
    })
    .catch(async error => {
      await unlink(file).catch(()=>{});
      entry.error = error instanceof RequestError ? error : new RequestError(502, '视频传输中断，请继续取回原任务');
    })
    .finally(() => {
      if (downloads.get(key) === entry) {
        entry.expiry = setTimeout(() => clearDownload(downloads, key), entry.size ? lifetime : 60_000).unref();
      }
    });
  return entry;
}

function clearDownload(downloads, key) {
  const entry = downloads.get(key);
  downloads.delete(key);
  clearTimeout(entry.expiry);
  entry.controller?.abort();
}

async function route(req, res, request, cache) {
  const {downloads} = cache;
  const local = `127.0.0.1:${req.socket.localPort}`;
  if (req.headers.host !== local || req.headers.origin) throw new RequestError(403, '仅接受本机画布请求');
  if (req.method === 'GET' && req.url === '/health') {
    return send(res, 200, {service:'canvas-grok-direct', model, pid:process.pid, canvasPid:Number(process.argv[2])});
  }
  const submit = req.method === 'POST' && req.url === submitPath;
  const job = req.method === 'GET' && /^\/v1\/videos\/([a-zA-Z0-9_-]{1,128})(\/content)?$/.exec(req.url);
  const list = req.method === 'GET' && req.url === '/v1/models';
  if (!submit && !job && !list) throw new RequestError(404, '未知接口');
  const authorization = req.headers.authorization;
  if (!/^Bearer \S+$/i.test(authorization || '')) throw new RequestError(401, '请在画布直传连接中填写 cnhall API Key');

  const id = job?.[1];
  const key = job && taskKey(authorization,id);
  const cached = job && downloads.get(key);
  if (cached?.size) {
    const file = await stat(cached.file).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (file?.size !== cached.size && downloads.get(key) === cached) clearDownload(downloads,key);
  }
  if (job && !downloads.has(key)) await restore(cache,key);
  if (job && (downloads.has(key) || job[2])) {
    const entry = startDownload(cache, key, id, authorization, request);
    if (job[2]) await entry.pending;
    if (entry.error) {
      if (downloads.get(key) === entry) clearDownload(downloads, key);
      throw entry.error;
    }
    if (!entry.size) return send(res, 200, {id, status:'processing'});
    if (!job[2]) return send(res, 200, {id, status:'completed', url:`http://${local}/v1/videos/${id}/content`});
    res.writeHead(200, {'Content-Type':'video/mp4','Content-Length':entry.size,'Cache-Control':'no-store'});
    return pipeline(createReadStream(entry.file), res);
  }

  const options = {method:req.method, headers:{Authorization:authorization}, redirect:'error'};
  if (submit) {
    options.body = await videoBody(await readForm(req));
    options.headers['Content-Type'] = 'application/json';
  }
  async function fetchJson(signal) {
    const upstream = await request(origin + req.url, {...options,signal});
    if (!upstream.ok) {
      await upstream.body?.cancel();
      throw new UpstreamError(upstream.status, `cnhall 请求失败（HTTP ${upstream.status}）`);
    }
    return upstream.json();
  }
  // Keep the entire status read inside Canvas's 120 s per-poll deadline.
  const data = job
    ? await readOriginal(() => fetchJson(AbortSignal.timeout(30000)), cache.shutdown.signal, cache.accepted.has(key))
    : await fetchJson(AbortSignal.timeout(120000));
  if (list) return send(res, 200, {object:'list', data:data.data.filter(item => item.id === model)});
  if (submit) {
    if (typeof data.request_id !== 'string' || !jobId.test(data.request_id)) {
      throw new RequestError(502, '提交结果待核对，请在 cnhall 查看原任务');
    }
    const accepted = taskKey(authorization,data.request_id);
    cache.accepted.add(accepted);
    setTimeout(() => cache.accepted.delete(accepted), 120000).unref();
    return send(res, 200, {id:data.request_id, status:'queued'});
  }
  const status = String(data.status).toLowerCase();
  if (['completed','succeeded','success','done'].includes(status)) {
    startDownload(cache, key, id, authorization, request, true);
    return send(res, 200, {id, status:'processing'});
  }
  if (['failed','error','canceled','cancelled','expired'].includes(status)) {
    return send(res, 200, {id, status:'failed', error:{message:`cnhall 视频任务状态为 ${status}`}});
  }
  return send(res, 200, {id, status:'processing', progress:Number(data.progress) || 0});
}

export function createBridge(request = fetch, dir = defaultCache) {
  const downloads = new Map();
  const cache = {dir, downloads, accepted:new Set(), shutdown:new AbortController()};
  const server = createServer((req, res) => {
    route(req, res, request, cache).catch(error => {
      if (res.headersSent) return res.destroy();
      const known = error instanceof RequestError;
      send(res, known ? error.status : 502, {error:{message:known ? error.message : '连接 cnhall 异常，请核对原任务状态'}});
    });
  });
  server.on('close', () => {
    cache.shutdown.abort();
    for (const key of downloads.keys()) clearDownload(downloads, key);
  });
  return server;
}

if (import.meta.main) {
  const canvasPid = Number(process.argv[2]);
  if (!Number.isSafeInteger(canvasPid) || canvasPid <= 0) throw new Error('请通过画布启动脚本运行');
  const server = createBridge();
  server.listen(Number(process.env.AI_CANVAS_GROK_PORT || 19736), '127.0.0.1');
  setInterval(() => {
    try { process.kill(canvasPid, 0); }
    catch { server.close(); }
  }, 1000).unref();
}
