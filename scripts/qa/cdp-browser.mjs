import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { setTimeout as wait } from 'node:timers/promises';

export { assert, wait };
export const outputPath = process.env.RRL_QA_OUTPUT ?? '.tmp-logs/playable-mvp';
export const previewUrl = process.env.RRL_PREVIEW_URL ?? 'http://127.0.0.1:5196';
export async function browser() {
  const host = process.env.RRL_CDP_URL ?? 'http://127.0.0.1:9235';
  await mkdir(outputPath, {recursive:true});
  const tab = await (await fetch(host + '/json/new?about:blank', { method: 'PUT' })).json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true });
    ws.addEventListener('error', reject, { once: true });
  });
  let id = 0;
  const pending = new Map();
  const errors = [];
  const listeners = new Map();
  ws.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map(a => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error' && msg.params.entry.source !== 'network') errors.push(msg.params.entry.text);
    if (!msg.id) { for (const fn of listeners.get(msg.method) ?? []) fn(msg.params); return; }
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(new Error(JSON.stringify(msg.error)));
    else resolve(msg.result);
  });
  function send(method, params = {}) {
    const next = ++id;
    ws.send(JSON.stringify({ id: next, method, params }));
    return new Promise((resolve, reject) => pending.set(next, { resolve, reject }));
  }
  async function read(expression) {
    const result = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  const el = (selector, expression) => read(`document.querySelector(${JSON.stringify(selector)})${expression}`);
  const rect = (selector) => el(selector, '.getBoundingClientRect().toJSON()');
  async function until(get, name = 'condition', max = 3000) {
    for (let elapsed = 0; elapsed < max; elapsed += 40) {
      try {
        if (await get()) return;
      } catch (error) {
        if (!error.message.includes('Inspected target navigated')) throw error;
      }
      await wait(40);
    }
    throw Error('Timed out waiting for ' + name);
  }
  async function point(selector, xRatio = .5, yRatio = .5) {
    const box = await rect(selector);
    assert.ok(box.width && box.height, selector + ' is visible');
    const x = box.left + box.width * xRatio;
    const y = box.top + box.height * yRatio;
    assert.ok(await read(`document.elementFromPoint(${x}, ${y})?.closest(${JSON.stringify(selector)}) !== null && !!document.elementFromPoint(${x}, ${y})`), 'hit target ' + selector);
    return { x, y };
  }
  function mouse(type, p, pressed) {
    return send('Input.dispatchMouseEvent', { type, ...p, button: type === 'mouseMoved' && !pressed ? 'none' : 'left', buttons: pressed ? 1 : 0, clickCount: 1 });
  }
  async function tapAt(p, touch = false) {
    if (touch) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [p] });
      await wait(70);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } else {
      await mouse('mousePressed', p, true);
      await mouse('mouseReleased', p, false);
    }
  }
  async function click(selector, touch = false, x = .5, y = .5) { await tapAt(await point(selector, x, y), touch); }
  async function key(key, virtualKey, code = key) {
    const params = { key, code, windowsVirtualKeyCode: virtualKey };
    await send('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...params });
    await send('Input.dispatchKeyEvent', { type: 'keyUp', ...params });
  }
  async function shot(name, fullPage = false) {
    await read('window.scrollTo(0,0)');
    const clip = fullPage ? await read(`({
      x: 0, y: 0, width: innerWidth, height: Math.max(document.documentElement.scrollHeight, innerHeight), scale: 1
    })`) : undefined;
    const { data } = await send('Page.captureScreenshot', {
      format: 'png', captureBeyondViewport: fullPage, ...(clip && {clip}),
    });
    await writeFile(`${outputPath}/${name}.png`, Buffer.from(data, 'base64'));
  }
  await send('Runtime.enable');
  await send('Log.enable');
  return { send, read, el, rect, until, point, mouse, tapAt, click, key, shot, errors, on(method, fn) { const set = listeners.get(method) ?? new Set(); set.add(fn); listeners.set(method, set); return () => set.delete(fn); }, async close() { ws.close(); await fetch(host + '/json/close/' + tab.id); } };
}
