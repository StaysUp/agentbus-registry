// Tests the tools agents/demo_recorder.yaml carries, as its agent gets them: node --test tests/demo_recorder.test.mjs
// It needs Chrome, ffmpeg and Node.js 22. The AgentBus it films is a small stand-in with made-up secrets.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const exec = promisify(execFile);
const dir = mkdtempSync(join(tmpdir(), 'demo-recorder-test-'));
const made = (c, n) => c.repeat(n);

before(() => {
  let file;
  for (const line of readFileSync(new URL('../agents/demo_recorder.yaml', import.meta.url), 'utf8').split('\n')) {
    const m = line.match(/^ {4}demo\/(\w+\.mjs)\.md: \|$/);
    if (m) { file = join(dir, m[1]); writeFileSync(file, ''); } else if (file) writeFileSync(file, line.slice(6) + '\n', { flag: 'a' });
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

// A control that trades a code once. Its page shows text in every way a page can come to show it.
function control(text) {
  const state = { codes: new Set(), token: 'abp_' + made(text.at(-1), 64), ended: false };
  const page = `<!doctype html><title>x</title><style>body{font:24px monospace}input,textarea{width:1500px;font:20px monospace}</style><div id=a></div><input id=i aria-label=Field><textarea id=x></textarea><button onclick="document.getElementById('a').textContent='pressed'">Press me</button>
<script>
const text = ${JSON.stringify(text)}, $ = id => document.getElementById(id), wait = ms => new Promise(r => setTimeout(r, ms));
(async () => {
  const code = new URLSearchParams(location.search).get('t'); history.replaceState(null, '', '/');
  const r = await fetch('/api/v0/signin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code }) });
  const { token } = await r.json(); await fetch('/api/v0/agents', { headers: { Authorization: 'Bearer ' + token } });
  for (;;) {
    $('a').textContent = 'whole: ' + text; await wait(250);
    $('a').innerHTML = 'split: <b>' + text.slice(0, 7) + '</b><i>' + text.slice(7) + '</i> end'; await wait(250);
    $('a').innerHTML = '<p>grows: </p>'; await wait(50); $('a').firstChild.firstChild.data = 'grows: ' + text; await wait(250);
    $('a').textContent = ''; $('i').value = text; await wait(250); $('i').value = ''; $('x').value = text; await wait(250); $('x').value = '';
  }
})();
</script>`;
  const server = createServer(async (q, s) => {
    const url = new URL(q.url, 'http://x'); let body = ''; for await (const b of q) body += b;
    const send = (code, o) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(o)); };
    const signed = q.headers.authorization === 'Bearer ' + state.token;
    if (url.pathname === '/') { s.writeHead(200, { 'Content-Type': 'text/html' }); return s.end(page); }
    if (url.pathname === '/api/v0/signin') return state.codes.delete(JSON.parse(body).code) ? send(200, { token: state.token }) : send(401, {});
    if (url.pathname === '/api/v0/signin/codes' && q.headers.authorization === 'Bearer abp_' + made('k', 64)) { const c = made('9', 48); state.codes.add(c); return send(200, { code: c }); }
    if (!signed) return send(401, {});
    if (url.pathname === '/api/v0/keys/me') return send(200, { id: 'key_1', signin: { id: 'sin_1' } });
    if (q.method === 'DELETE' && url.pathname === '/api/v0/keys/key_1/signins/sin_1') { state.ended = true; return send(200, {}); }
    send(200, { echo: state.token });
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r(Object.assign(state, { server, url: `http://127.0.0.1:${server.address().port}` }))));
}

const tool = (name, out, ...a) => exec('node', [join(dir, name), ...a, '--out', out], { maxBuffer: 1e8 }).then(r => r.stdout, e => { throw new Error(e.stdout + e.stderr); });

// One take of a page that shows text, signed in with a link or with a key. Returns what is left.
async function take(name, text, withKey) {
  const c = await control(text); const out = join(dir, name); const auth = join(dir, name + '.auth'); let said = '';
  const code = made('7', 48); c.codes.add(code);
  writeFileSync(auth, withKey ? 'abp_' + made('k', 64) : `${c.url}/?t=${code}\n`);
  try {
    said += await tool('take.mjs', out, 'open', '--url', c.url, withKey ? '--key-file' : '--link-file', auth);
    const steps = join(dir, name + '.json'); writeFileSync(steps, JSON.stringify([{ record: true }, { note: 'saw ' + text + ' in /Users/someone/x' }, { wait: 3 }, { stop: true }]));
    said += await tool('take.mjs', out, 'do', steps);
    said += await tool('take.mjs', out, 'look');
    said += await tool('take.mjs', out, 'get', '/api/v0/anything');
    said += await tool('take.mjs', out, 'close');
  } finally { if (existsSync(join(out, '.browser'))) await tool('take.mjs', out, 'close'); c.server.closeAllConnections(); c.server.close(); }
  const times = readdirSync(join(out, 'frames')).map(f => parseFloat(f));
  const frames = readdirSync(join(out, 'frames')).map(f => createHash('sha256').update(readFileSync(join(out, 'frames', f))).digest('hex'));
  return { out, said, seconds: Math.max(...times) - Math.min(...times), auth, ended: c.ended, log: readFileSync(join(out, 'actions.log'), 'utf8'), frames: new Set(frames) };
}
const same = (a, b) => a.size === b.size && [...a].every(x => b.has(x));

test('a secret reaches no frame, log or output', async () => {
  // Two takes that differ only in the secret. Where no frame differs, no frame holds any of it.
  const [a, b] = await Promise.all([take('a', 'abp_' + made('W', 64), false), take('b', 'abp_' + made('i', 64), true)]);
  assert.ok(a.frames.size >= 6, `each state of the page is in the frames: ${a.frames.size}`);
  assert.ok(same(a.frames, b.frames), 'a frame shows some of the secret');
  for (const t of [a, b]) {
    assert.doesNotMatch(t.said + t.log, /abp_|7{20}|9{20}|k{20}/);
    assert.match(t.log, /1 secret or private texts are painted over/); assert.ok(t.seconds >= 3, 'the take lasts to its stop');
    assert.match(t.log, / in ~\/x/); assert.ok(t.ended, 'the sign-in is ended');
    assert.ok(!existsSync(join(t.out, '.browser')), 'the browser profile is removed');
    assert.match(await tool('cut.mjs', t.out, 'check'), /^clean/m);
  }
  assert.ok(!existsSync(a.auth), 'a used link is removed'); assert.ok(existsSync(b.auth), 'a key file is the person\'s');
});

test('the frames do show a text that is no secret', async () => {
  const [a, b] = await Promise.all([take('c', 'xyz_' + made('W', 64), false), take('d', 'xyz_' + made('i', 64), false)]);
  assert.ok(!same(a.frames, b.frames));
});

test('a used link signs in to nothing, and says so without it', async () => {
  const c = await control('x'); const link = join(dir, 'used.auth'), out = join(dir, 'used'); writeFileSync(link, `${c.url}/?t=${made('7', 48)}`);
  try {
    await assert.rejects(tool('take.mjs', out, 'open', '--url', c.url, '--link-file', link), e => /used, expired/.test(e.message) && !/7{20}/.test(e.message));
    assert.ok(!existsSync(join(out, '.browser')), 'the browser profile is removed');
  } finally { c.server.closeAllConnections(); c.server.close(); }
});

test('a take stopped half way leaves no browser profile, and says the sign-in is open', async () => {
  const c = await control('x'); const link = join(dir, 'half.auth'), out = join(dir, 'half'), code = made('7', 48); c.codes.add(code); writeFileSync(link, `${c.url}/?t=${code}`);
  try {
    for (const [signal, said] of [['SIGTERM', /nothing is open/], ['SIGKILL', /had stopped.*NOT BE ENDED/]]) {
      c.codes.add(code); writeFileSync(link, `${c.url}/?t=${code}`); rmSync(join(out, 'frames'), { recursive: true, force: true });
      await tool('take.mjs', out, 'open', '--url', c.url, '--link-file', link);
      process.kill(+readFileSync(join(out, '.browser', 'pid'), 'utf8'), signal); await new Promise(r => setTimeout(r, 1500));
      assert.match(await tool('take.mjs', out, 'close'), said);
      await new Promise(r => setTimeout(r, 500)); assert.ok(!existsSync(join(out, '.browser')));
      await assert.rejects(exec('pgrep', ['-f', join(out, '.browser')]), 'Chrome is gone');
      assert.match(readFileSync(join(out, 'actions.log'), 'utf8'), /NOT BE ENDED/);
    }
  } finally { c.server.closeAllConnections(); c.server.close(); }
});

test('check finds a secret in a text', async () => {
  const out = join(dir, 'bad'); mkdirSync(out); writeFileSync(join(out, 'NOTES.md'), 'see http://127.0.0.1:1/?t=' + made('7', 48));
  await assert.rejects(tool('cut.mjs', out, 'check'), /NOTES.md holds 1 secret[^]*NOT CLEAN/);
});

test('a film is cut from a take, at real speed, with its card, poster and table', async () => {
  const out = join(dir, 'film'); mkdirSync(join(out, 'frames'), { recursive: true });
  await exec('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=s=1920x1080:r=10:d=6', '-start_number', '0', join(out, 'frames', '10%02d.jpg')]);
  for (const f of readdirSync(join(out, 'frames'))) { const n = +f.slice(2, 4); writeFileSync(join(out, 'frames', (1000 + n / 10).toFixed(4) + '.jpg'), readFileSync(join(out, 'frames', f))); rmSync(join(out, 'frames', f)); }
  const cut = join(out, 'cut.json');
  writeFileSync(cut, JSON.stringify({ poster: 1, segments: [{ from: 3, to: 5, caption: 'One <b> & "two"', hide: [[10, 10, 5, 5]] }, { from: 0, to: 1, top: true, caption: 'x' }], card: { title: 'End', seconds: 2 } }));
  assert.match(await tool('cut.mjs', out, 'build', cut), /demo\.mp4: 5\.0 s/);
  const table = readFileSync(join(out, 'cut-table.md'), 'utf8');
  assert.match(table, /The film shows 3\.0 s of it/); assert.match(table, /\| 0:02\.0-0:03\.0 \| 0-1 \| yes \|/);
  const { stdout } = await exec('ffprobe', ['-v', 'error', '-show_entries', 'stream=pix_fmt,color_range', '-of', 'csv=p=0', join(out, 'demo.mp4')]); assert.match(stdout, /^yuv420p,tv/);
  assert.ok(existsSync(join(out, 'poster.png'))); assert.ok(!readdirSync(out).some(f => f.startsWith('.cut-')));
  await assert.rejects(tool('cut.mjs', out, 'build', (writeFileSync(cut, '{"segments":[{"from":9,"to":10}]}'), cut)), /segment 0/);
  await tool('cut.mjs', out, 'sheet', join(out, 's.png'), '0', '2.5'); await tool('cut.mjs', out, 'film', join(out, 'demo.mp4'), join(out, 'f.png'));
  assert.ok(existsSync(join(out, 's.png')) && existsSync(join(out, 'f.png')));
});
