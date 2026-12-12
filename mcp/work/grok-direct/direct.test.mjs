import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readdir, rm, unlink, utimes, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';

const sample = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
const headers = {Authorization: 'Bearer local-test-only'};
const tmp = path.resolve(import.meta.dirname,'../../tmp');
await mkdir(tmp,{recursive:true});

function input() {
  const form = new FormData();
  form.set('model', 'grok-imagine-video-1.5');
  form.set('prompt', '从门口向室内推进');
  form.set('duration', '7');
  form.set('aspect_ratio', '16:9');
  form.set('resolution', '720p');
  form.set('generate_audio', 'true');
  return form;
}

function addImage(form, name, data = sample) {
  form.append(name, new Blob([data], {type:'image/png'}), 'frame.png');
}

async function setup(t, respond, sharedDir, expectedAuth = headers.Authorization) {
  const {createBridge} = await import('./direct.mjs');
  const dir = sharedDir ?? await mkdtemp(path.join(tmp,'grok-test-'));
  const requests = [];
  const bridge = createBridge(async (url, options) => {
    requests.push({url, method: options.method, body: options.body && JSON.parse(options.body)});
    assert.equal(options.headers.Authorization, expectedAuth);
    assert.equal(options.redirect, 'error');
    return respond(requests.at(-1));
  }, dir);
  bridge.listen(0, '127.0.0.1');
  await once(bridge, 'listening');
  const stop = async () => {
    if (!bridge.listening) return;
    const stopped = once(bridge, 'close');
    bridge.close();
    bridge.closeAllConnections();
    await stopped;
  };
  t.after(async () => {
    await stop();
    if (!sharedDir) await rm(dir, {recursive:true,force:true,maxRetries:5});
  });
  const origin = `http://127.0.0.1:${bridge.address().port}`;
  const submit = body => fetch(origin+'/v1/videos/generations', {method:'POST', headers, body});
  return {origin, submit, requests, dir, stop};
}

test('two local references reach the video request in order, then poll and download the same job', async t => {
  const mp4 = Buffer.from('000000186674797069736f6d', 'hex');
  const {origin, submit, requests} = await setup(t, ({method,url}) => {
    if (method === 'POST') return Response.json({request_id:'clip-8'});
    if (url.endsWith('/content')) return new Response(mp4, {headers:{'content-type':'video/mp4'}});
    return Response.json({status:'done', video:{url:'https://example.invalid/result'}});
  });
  const other = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvHHgAAAABJRU5ErkJggg==','base64');
  const form = input();
  addImage(form, 'images');
  addImage(form, 'images', other);
  const result = await submit(form);
  assert.equal(result.status, 200);
  const {id} = await result.json();
  assert.equal(id, 'clip-8');
  assert.deepEqual(requests[0].body, {
    model:'grok-imagine-video-1.5', prompt:'从门口向室内推进', duration:7, aspect_ratio:'16:9',
    resolution:'720p', generate_audio:true,
    reference_images:[{url:'data:image/png;base64,'+sample.toString('base64')},
                      {url:'data:image/png;base64,'+other.toString('base64')}]
  });
  const statusUrl = `${origin}/v1/videos/${id}`;
  const info = await waitUntilReady(statusUrl);
  assert.equal(info.status, 'completed');
  assert.equal(info.url, origin+'/v1/videos/clip-8/content');
  const content = await fetch(info.url, {headers});
  assert.deepEqual(Buffer.from(await content.arrayBuffer()), mp4);
  assert.deepEqual(requests.map(r=>r.url), ['https://www.cnhall.com/v1/videos/generations',
    'https://www.cnhall.com/v1/videos/clip-8','https://www.cnhall.com/v1/videos/clip-8/content']);
});

test('explicit start/end frames remain distinct from ordinary references and text-only requests', async t => {
  const {submit,requests} = await setup(t, () => Response.json({request_id:'scene-1'}));
  const form = input();
  form.set('generate_audio','false');
  addImage(form, 'first_frame');
  addImage(form, 'last_frame');
  assert.equal((await submit(form)).status, 200);
  const body = requests[0].body;
  assert.equal(body.generate_audio, false);
  assert.ok(body.image.url.startsWith('data:image/png;base64,'));
  assert.ok(body.last_frame.url.startsWith('data:image/png;base64,'));
  assert.equal(body.reference_images, undefined);
  assert.equal((await submit(input())).status, 200);
  assert.equal(requests[1].body.image, undefined);
  assert.equal(requests[1].body.reference_images, undefined);
});

test('missing credentials, bad media, too many images or mixed modes stop before submission', async t => {
  const {submit,requests,origin} = await setup(t, () => Response.json({request_id:'unexpected'}));
  const unauthenticated = await fetch(origin+'/v1/videos/generations',{method:'POST',body:input()});
  assert.equal(unauthenticated.status,401);
  const form = input();
  addImage(form,'last_frame');
  assert.equal((await submit(form)).status,400);
  addImage(form,'first_frame');
  addImage(form,'images');
  assert.equal((await submit(form)).status,400);
  const bad = input();
  addImage(bad,'images',Buffer.from('not an image'));
  assert.equal((await submit(bad)).status,400);
  const many = input();
  for(let i=0;i<8;i++) addImage(many,'images');
  assert.equal((await submit(many)).status,400);
  assert.equal(requests.length,0);
});

test('upstream failure is reported once, without echoing request data', async t => {
  const {submit, requests} = await setup(t, () => new Response('private detail',{status:429}));
  const reply = await submit(input());
  assert.equal(reply.status,429);
  assert.doesNotMatch(await reply.text(),/private detail|local-test-only/);
  assert.equal(requests.length,1);
});

async function waitUntilReady(url) {
  const deadline = Date.now() + 6000;
  while (Date.now() < deadline) {
    const response = await fetch(url, {headers});
    assert.equal(response.status, 200);
    const info = await response.json();
    if (info.status !== 'processing') return info;
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Video never became available');
}

test('a slow transfer stays pending until the last byte, and local saves reuse the downloaded file', async t => {
  const bytes = Buffer.from('000000186674797069736f6d', 'hex');
  let writer;
  const body = new ReadableStream({start(controller) { writer = controller; }});
  const {origin, requests} = await setup(t, ({url}) => {
    if (url.endsWith('/content')) {
      return new Response(body, {headers:{'content-type':'video/mp4', 'content-length':String(bytes.length)}});
    }
    return Response.json({status:'done'});
  });
  const url = `${origin}/v1/videos/already-generated`;
  const poll = async () => (await fetch(url, {headers})).json();
  assert.equal((await poll()).status, 'processing');
  writer.enqueue(bytes.subarray(0, 8));
  assert.equal((await poll()).status, 'processing');
  writer.enqueue(bytes.subarray(8));
  writer.close();
  const info = await waitUntilReady(url);
  assert.equal(info.status, 'completed');
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch(info.url, {headers});
    assert.equal(response.headers.get('content-length'), '12');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
  }
  assert.deepEqual(requests.map(r => r.method), ['GET','GET']);
});

test('incomplete video content never gets reported to the canvas as ready', async t => {
  const {origin, requests} = await setup(t, ({url}) => url.endsWith('/content')
    ? new Response(Buffer.from('000000186674797069736f6d', 'hex'), {headers:{'content-type':'video/mp4','content-length':'8000'}})
    : Response.json({status:'done'}));
  const url = `${origin}/v1/videos/short`;
  const start = await fetch(url, {headers});
  assert.equal((await start.json()).status, 'processing');
  for (let i = 0; i < 30; i++) {
    const result = await fetch(url, {headers});
    if (result.status === 502) {
      assert.equal(requests.length, 2);
      return;
    }
    assert.equal((await result.json()).status,'processing');
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.fail('Truncated transfer was not reported');
});

const video = Buffer.from('000000186674797069736f6d', 'hex');
const saved = '/v1/videos/finished';
const completed = ({url}) => url.endsWith('/content')
  ? new Response(video,{headers:{'content-type':'video/mp4'}})
  : Response.json({status:'done'});

test('an accepted task stays queryable while the provider registers its ID', async t => {
  let polls = 0;
  const {origin,submit,requests} = await setup(t, req => {
    if (req.method==='POST') return Response.json({request_id:'finished'});
    if (req.url.endsWith(saved) && ++polls===1) return new Response(null,{status:404});
    return completed(req);
  });
  assert.equal((await (await submit(input())).json()).id,'finished');
  const info = await waitUntilReady(origin+saved);
  assert.equal(info.status,'completed');
  assert.deepEqual(requests.map(r=>r.method),['POST','GET','GET','GET']);
});

test('a late content endpoint keeps the original job processing through download', async t => {
  let reads = 0;
  const {origin,requests} = await setup(t,req => {
    if (req.url.endsWith('/content') && ++reads===1) return new Response(null,{status:404});
    return completed(req);
  });
  const info = await waitUntilReady(origin+saved);
  assert.equal(info.status,'completed');
  const result = await fetch(info.url,{headers});
  assert.deepEqual(Buffer.from(await result.arrayBuffer()),video);
  assert.deepEqual(requests.map(r=>r.url.split('/').at(-1)),['finished','content','content']);
});

test('a status connection reset is recoverable without another generation', async t => {
  let calls=0;
  const {origin,requests} = await setup(t,req => {
    if (++calls===1) throw new TypeError('fetch failed',{cause:{code:'ECONNRESET'}});
    return completed(req);
  });
  assert.equal((await waitUntilReady(origin+saved)).status,'completed');
  assert.deepEqual(requests.map(r=>r.method),['GET','GET','GET']);
});

test('a missing local file between completed and save is recovered by the same content GET', async t => {
  const {origin,requests,dir} = await setup(t,completed);
  const info = await waitUntilReady(origin+saved);
  const [file] = await readdir(dir);
  await unlink(path.join(dir,file));
  const response = await fetch(info.url,{headers}).catch(()=>null);
  assert.equal(response?.status,200);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),video);
  assert.deepEqual(requests.map(r=>r.url.split('/').at(-1)),['finished','content','content']);
});

test('unrecognized jobs and rejected credentials still report upstream errors immediately', async t => {
  const {origin,requests} = await setup(t,req => new Response(null,{status:req.url.endsWith('/content') ? 403 : 404}));
  assert.equal((await fetch(origin+saved,{headers})).status,404);
  assert.equal((await fetch(origin+saved+'/content',{headers})).status,403);
  assert.equal(requests.length,2);
});

test('an interrupted download discards partial bytes before reading the same content again', async t => {
  let reads = 0;
  const {origin,requests,dir} = await setup(t,req => {
    if (!req.url.endsWith('/content') || ++reads>1) return completed(req);
    const body = new ReadableStream({
      start(controller) { controller.enqueue(video.subarray(0,5)); },
      pull(controller) { controller.error(Object.assign(new Error('reset'),{code:'ECONNRESET'})); }
    });
    return new Response(body,{headers:{'content-type':'video/mp4'}});
  });
  const info = await waitUntilReady(origin+saved);
  const response = await fetch(info.url,{headers});
  assert.deepEqual(Buffer.from(await response.arrayBuffer()),video);
  assert.deepEqual(requests.map(r=>r.method),['GET','GET','GET']);
  assert.equal((await readdir(dir)).length,1);
});

test('a persistent read outage stops after bounded attempts and leaves no partial video', async t => {
  const {origin,requests,dir} = await setup(t,()=>new Response(null,{status:503}));
  const response = await fetch(origin+saved+'/content',{headers});
  assert.equal(response.status,503);
  assert.deepEqual(requests.map(r=>r.method),['GET','GET','GET']);
  assert.deepEqual(await readdir(dir),[]);
});

test('restart retrieves a verified local result without the provider, scoped to the original connection', async t => {
  const first = await setup(t,completed);
  await waitUntilReady(first.origin+saved);
  await first.stop();
  const next = await setup(t,()=>new Response(null,{status:410}),first.dir,'Bearer other-test-only');
  const status = await fetch(next.origin+saved,{headers});
  assert.equal(status.status,200);
  const info = await status.json();
  assert.equal(info.status,'completed');
  assert.deepEqual(Buffer.from(await (await fetch(info.url,{headers})).arrayBuffer()),video);
  assert.equal(next.requests.length,0);
  const other = await fetch(info.url,{headers:{Authorization:'Bearer other-test-only'}});
  assert.equal(other.status,410);
  assert.equal(next.requests.length,1);
});

test('a fresh Node process can serve the saved file with the provider offline', async t=>{
  const first = await setup(t,completed);
  await waitUntilReady(first.origin+saved);
  await first.stop();
  const script = `
    import {once} from 'node:events';
    import {createBridge} from './direct.mjs';
    const server = createBridge(async()=>{throw Error('offline');},process.argv[1]);
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const url = 'http://127.0.0.1:'+server.address().port+'/v1/videos/finished/content';
    const result = await fetch(url,{headers:{Authorization:'Bearer local-test-only'}});
    console.log(result.status,Buffer.from(await result.arrayBuffer()).toString('hex'));
    server.close();
    server.closeAllConnections();`;
  const {stdout} = await promisify(execFile)(process.execPath,['--input-type=module','-e',script,first.dir],{
    cwd:import.meta.dirname,windowsHide:true,timeout:10000
  });
  assert.equal(stdout.trim(),'200 000000186674797069736f6d');
});

for (const condition of ['corrupt','expired']) {
  test(`restart replaces ${condition} cached video only through the original GET`, async t => {
    const first = await setup(t,completed);
    await waitUntilReady(first.origin+saved);
    await first.stop();
    const files = await readdir(first.dir);
    assert.equal(files.length,1);
    const file = path.join(first.dir,files[0]);
    if (condition === 'corrupt') await writeFile(file, Buffer.alloc(video.length));
    else await utimes(file,new Date(0),new Date(0));
    const next = await setup(t,completed,first.dir);
    const result = await fetch(next.origin+saved+'/content',{headers});
    assert.deepEqual(Buffer.from(await result.arrayBuffer()),video);
    assert.deepEqual(next.requests.map(r=>[r.method,r.url]),[['GET','https://www.cnhall.com/v1/videos/finished/content']]);
  });
}

test('closing during transfer never exposes the partial file, reopening continues the original job', async t => {
  let started;
  const transferring = new Promise(resolve=>{started=resolve;});
  const first = await setup(t,req=>{
    if (!req.url.endsWith('/content')) return completed(req);
    const body = new ReadableStream({start(controller){controller.enqueue(video.subarray(0,6));started();}});
    return new Response(body,{headers:{'content-type':'video/mp4'}});
  });
  await fetch(first.origin+saved,{headers});
  await transferring;
  await first.stop();
  const next = await setup(t,completed,first.dir);
  const info = await waitUntilReady(next.origin+saved);
  assert.deepEqual(Buffer.from(await (await fetch(info.url,{headers})).arrayBuffer()),video);
  assert.deepEqual(next.requests.map(r=>r.method),['GET','GET']);
});
