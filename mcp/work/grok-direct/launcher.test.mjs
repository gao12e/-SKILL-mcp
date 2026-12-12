import assert from 'node:assert/strict';
import {execFile} from 'node:child_process';
import {once} from 'node:events';
import {copyFile, mkdir, mkdtemp, readFile, rm, writeFile} from 'node:fs/promises';
import {createServer} from 'node:net';
import path from 'node:path';
import {test} from 'node:test';
import {setTimeout as delay} from 'node:timers/promises';
import {promisify} from 'node:util';

const run = promisify(execFile);
const root = path.resolve(import.meta.dirname, '../..');

async function until(check, message) {
  const end = Date.now() + 12000;
  do {
    const result = await check();
    if (result) return result;
    await delay(150);
  } while (Date.now() < end);
  assert.fail(message);
}

test('manual launcher survives archive failure, duplicate start, worker exit and rapid canvas restart',
  {skip:process.platform !== 'win32', timeout:60000}, async t => {
    await mkdir(path.join(root,'tmp'),{recursive:true});
    const dir = await mkdtemp(path.join(root, 'tmp', 'canvas launch '));
    const bin = path.join(dir, 'ai-canvas/app/AI Canvas');
    const host = path.join(bin, 'ai-canvas-tauri.exe');
    const marker = path.join(dir, 'work/host.txt');
    for (const folder of [bin, path.join(dir, 'work/grok-direct'), path.join(dir,'tmp')]) {
      await mkdir(folder, {recursive:true});
    }
    for (const file of ['ai-canvas-env.ps1','start-ai-canvas.ps1','启动AI画布.cmd',
      'work/grok-direct/start.ps1','work/grok-direct/direct.mjs']) {
      await copyFile(path.join(root,file), path.join(dir,file));
    }
    await writeFile(path.join(dir,'start-video-archive.ps1'), "throw 'archive unavailable'\n");
    const portProbe = createServer(socket => socket.destroy());
    portProbe.listen(0, '127.0.0.1');
    await once(portProbe, 'listening');
    const port = portProbe.address().port;
    const env = {...process.env, AI_CANVAS_GROK_PORT:String(port), TEMP:path.join(dir,'tmp'), TMP:path.join(dir,'tmp')};
    const options = {env, cwd:dir, windowsHide:true, timeout:20000};
    const ps = (...args) => run('powershell.exe', ['-NoProfile','-ExecutionPolicy','Bypass',...args], options);
    const launch = () => ps('-File',path.join(dir,'start-ai-canvas.ps1'));
    const health = async () => {
      try { return await (await fetch(`http://127.0.0.1:${port}/health`, {signal:AbortSignal.timeout(500)})).json(); }
      catch { return null; }
    };
    const runningHost = async () => {
      const [id, profile] = (await readFile(marker,'utf8')).split('|');
      assert.equal(path.normalize(profile),path.join(dir,'ai-canvas/data/webview'));
      return Number(id);
    };
    const stopHost = async () => {
      const id = await runningHost();
      await ps('-Command',`Get-Process -Id ${id} -ErrorAction SilentlyContinue | Where-Object Path -eq (Resolve-Path 'ai-canvas/app/AI Canvas/ai-canvas-tauri.exe').Path | Stop-Process -Force`);
    };
    t.after(async () => {
      portProbe.close();
      await stopHost().catch(()=>{});
      await until(async () => !await health(), 'orphan bridge');
      await rm(dir,{recursive:true,force:true,maxRetries:10,retryDelay:300});
    });
    // Use a separate Windows application with the same process name and a distinct path.
    await ps('-Command',`Add-Type -OutputAssembly 'ai-canvas/app/AI Canvas/ai-canvas-tauri.exe' -OutputType WindowsApplication -TypeDefinition @'
using System;
class StandIn {
  public static void Main() {
    System.IO.File.WriteAllText("host.txt", System.Diagnostics.Process.GetCurrentProcess().Id + "|" + Environment.GetEnvironmentVariable("WEBVIEW2_USER_DATA_FOLDER"));
    System.Threading.Thread.Sleep(90000);
  }
}
'@`);
    await new Promise(resolve => portProbe.close(resolve));
    const first = await launch().catch(e=>e);
    const canvasPid = await runningHost();
    const worker = await health();
    assert.equal(worker?.canvasPid,canvasPid,`bridge unavailable when archive failed: ${first.stderr}`);
    assert.ok(!first.code);
    await run('cmd.exe',['/d','/c','启动AI画布.cmd'],options);
    assert.equal((await health()).pid,worker.pid);
    assert.equal(await runningHost(),canvasPid);
    // Only the child from this isolated test installation can be stopped here.
    await ps('-Command',`$p = Get-CimInstance Win32_Process -Filter 'ProcessId=${worker.pid}'
if ($p.CommandLine.Contains((Resolve-Path 'work/grok-direct/direct.mjs').Path)) { Stop-Process -Id $p.ProcessId -Force }`);
    await until(async () => { const s = await health(); return s?.canvasPid === canvasPid && s.pid !== worker.pid; }, 'worker did not recover');
    await stopHost();
    await launch();
    const newPid = await runningHost();
    assert.notEqual(newPid,canvasPid);
    assert.equal((await health()).canvasPid,newPid);
    await stopHost();
    await until(async () => !await health(), 'worker kept listening after close');
    portProbe.listen(port,'127.0.0.1');
    await once(portProbe,'listening');
    await assert.rejects(launch(),e => e.stderr.includes(String(port)));
    assert.ok(portProbe.listening);
  });
