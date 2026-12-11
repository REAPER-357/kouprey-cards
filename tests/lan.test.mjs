// End to end: a host page and two joining browsers play through the real Java server. Needs a JDK and Playwright.
import { spawn, execSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';
import { mkdtempSync, writeFileSync, readFileSync } from 'node:fs';
import { createServer, get } from 'node:http';
import { tmpdir } from 'node:os';
import { join, extname } from 'node:path';
import assert from 'node:assert';
const { chromium } = createRequire(import.meta.url)('playwright');

const dir = mkdtempSync(join(tmpdir(), 'kk-'));
writeFileSync(join(dir, 'KoupreyServer.java'), readFileSync('android-src/KoupreyServer.java', 'utf8').replace('__PACKAGE__', 'koupreytest'));
execSync(`javac -d ${dir} ${join(dir, 'KoupreyServer.java')} tests/lan/Harness.java`);
const java = spawn('java', ['-cp', dir, 'Harness'], { stdio: ['pipe', 'pipe', 'inherit'] });
const lines = createInterface({ input: java.stdout });
let port, hostPage;
await new Promise(res => lines.on('line', l => {
  const [type, id, data] = l.split('\t');
  if (type === 'port') { port = +id; res(); } else hostPage?.evaluate(([t, i, d]) => window.__emit(t, { id: +i, data: d }), [type, id, data]).catch(() => {});
}));

// The host page normally runs inside the app; here it gets a stand-in for the native plugin.
const web = createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname;
  try { const body = readFileSync('www' + (p === '/' ? '/index.html' : p)); r.writeHead(200, { 'content-type': { '.js': 'text/javascript', '.css': 'text/css' }[extname(p)] || 'text/html' }).end(body); }
  catch { r.writeHead(404).end(); }
});
await new Promise(res => web.listen(0, res));

const browser = await chromium.launch();
const errors = [];
const open = async () => {
  const p = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage();
  p.on('pageerror', e => errors.push(e.message));
  return p;
};
hostPage = await open();
await hostPage.exposeFunction('__send', (id, data) => java.stdin.write(id + '\t' + data + '\n'));
await hostPage.addInitScript(p => {
  const on = {};
  window.__emit = (t, e) => on[t]?.(e);
  window.Capacitor = { isNativePlatform: () => true, Plugins: { KoupreyHost: {
    addListener: async (t, f) => { on[t] = f; }, removeAllListeners: async () => {}, stop: async () => {}, saveFile: async () => {},
    start: async () => ({ urls: ['http://127.0.0.1:' + p] }), send: async m => window.__send(m.id, m.data) } } };
}, port);

const results = [];
for (const game of ['sikhu', 'catte', 'kabhay', 'sabsam', 'pok', 'ongdo', 'ongkalo']) {
  await hostPage.goto(`http://localhost:${web.address().port}/`);
  await hostPage.locator(`[data-game="${game}"]`).click();
  await hostPage.locator('[data-host]').click();
  await hostPage.locator('[data-lanstart]').waitFor();
  const guests = [];
  for (let i = 0; i < 2; i++) {
    const g = await open();
    await g.goto(`http://127.0.0.1:${port}/?join=4321`);
    await g.getByText('Waiting for the host').waitFor();
    guests.push(g);
  }
  await hostPage.locator('[data-lanstart]').click();
  const all = [hostPage, ...guests];
  for (const g of guests) await g.locator('.hand .card').first().waitFor();
  // Each human makes legal moves until the round is over.
  const end = Date.now() + 90000;
  while (!(await hostPage.locator('.result').count())) {
    assert(Date.now() < end, game + ': round did not finish over LAN');
    for (const p of all) {
      const click = async sel => { const l = p.locator(sel).first(); if (await l.count() && await l.isEnabled()) { await l.click({ timeout: 500 }).catch(() => {}); return true; } return false; };
      if (await p.locator('[data-a="_auto"]').count()) { await click('[data-a="_auto"]'); await click('[data-a="_set"]'); }
      else if (game === 'pok') await click('[data-a="stand"]');
      else if (game === 'catte') {
        if (await p.locator('.me.turn .actions .btn').count()) {
          await click('.hand .card');
          if (!(await click('[data-a="fold"]'))) await click('[data-a="play"]');
        }
      } else if (game === 'kabhay') {
        if (await p.locator('[data-a="_hint"]').count()) { await click('[data-a="_hint"]'); if (!(await click('[data-a="play"]'))) await click('[data-a="pass"]'); }
      } else if (game === 'sikhu') {
        const target = await p.evaluate(() => document.querySelector('.felt .card b')?.textContent);
        const lead = await p.locator('.me.turn').count();
        for (const c of await p.locator('.hand .card').all()) {
          if (lead || await c.locator('b').textContent().catch(() => '') === target) { await c.click({ timeout: 500 }).catch(() => {}); break; }
        }
      }
    }
    await hostPage.waitForTimeout(250);
  }
  for (const g of guests) await g.locator('.result').waitFor({ timeout: 5000 });
  results.push(game);
  console.log('ok LAN', game);
  for (const g of guests) await g.context().close();
}
assert.deepStrictEqual(errors, []);
// Wrong room code and path traversal are refused.
const raw = path => new Promise(res => get({ host: '127.0.0.1', port, path }, r => { r.resume(); res(r.statusCode); }));
assert.strictEqual(await raw('/../capacitor.config.json'), 404);
assert.strictEqual((await fetch(`http://127.0.0.1:${port}/ws?code=0000`)).status, 403);
await browser.close(); web.close(); java.kill();
console.log('ok all', results.length);
