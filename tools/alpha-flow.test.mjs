import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// 直接运行发布文件中的决策函数。控件、时钟及存储均为本地替身。
const source = readFileSync(new URL('../chaoxing-speedrun.user.js', import.meta.url), 'utf8');
const routines = ['alphaSeconds', 'alphaRateRejected', 'alphaShareWait', 'alphaSubmit', 'alphaAdvance']
  .map(name => {
    const start = source.indexOf('  function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n  }', start) + 4);
  }).join('\n');

function scenario() {
  const clicks = [];
  const selected = { textContent: '1' };
  const button = { textContent: '提交 ', click: () => clicks.push('提交') };
  const item = { number: '1', root: { contains: el => el === button } };
  const run = {
    item, path: '/task', dialog: { querySelector: () => selected },
    skipped: new Set(), occupied: new Map(), peerPassed: new Set(),
  };
  const ctx = {
    Date: { now: () => ctx.time }, time: 10000, requestSession: 'page1',
    location: { pathname: run.path }, alphaRun: run, alphaWaitUntil: 0,
    MAX_ANSWER_REQUESTS: 3, alphaPeers: { postMessage() {} },
    GM_setValue: (_, value) => { ctx.shared = value; }, GM_getValue: () => ctx.shared,
    autoSubmitEnabled: () => ctx.auto, auto: true, usable: el => !el.disabled,
    alphaSubmitTurn: () => true, trace() {}, scheduleInspection() {}, alphaStatus() {}, alphaWaiting() {},
  };
  runInNewContext(routines, ctx);
  const submit = () => ctx.alphaSubmit(run, item, button, '');
  return { ctx, item, button, selected, clicks, run, submit };
}

test('countdown never authorizes a click, and an accepted click is not repeated', () => {
  const { button, clicks, submit } = scenario();
  for (const text of ['提交 (15s)', '提交（5 秒）', '提交 (1s)']) {
    button.textContent = text;
    submit();
  }
  button.textContent = '提交';
  button.disabled = true;
  submit();
  assert.deepEqual(clicks, []);
  button.disabled = false;
  submit();
  submit();
  assert.deepEqual(clicks, ['提交']);
});

test('submission is cancelled if the question, route or switch changed', () => {
  const { ctx, selected, submit, clicks } = scenario();
  selected.textContent = '2';
  submit();
  selected.textContent = '1';
  ctx.auto = false;
  submit();
  ctx.auto = true;
  ctx.location.pathname = '/other';
  submit();
  assert.deepEqual(clicks, []);
});

test('explicit rejection retains the answer and caps consecutive retries', () => {
  const { ctx, item, button, clicks, submit } = scenario();
  item.answer = [3];
  for (let i = 0; i < 3; i++) {
    submit();
    assert.ok(item.pending);
    assert.equal(ctx.alphaRateRejected(item, button, '提交过于频繁，请在 15 秒后重试'), true);
    assert.deepEqual(item.answer, [3]);
    if (!item.issue) {
      ctx.time += 14999;
      submit();
      assert.equal(item.pending, null);
      ctx.time++;
    }
  }
  assert.equal(clicks.length, 3);
  assert.match(item.issue, /提交过频/);
});

test('seeing the same rounded seconds on a new question does not restart the clock', () => {
  const { ctx } = scenario();
  ctx.alphaShareWait(15);
  ctx.time += 880;
  ctx.alphaShareWait(15);
  assert.equal(ctx.shared.until, 25000);
});

test('skip passed and occupied questions, retry an unresponsive navigation only once', () => {
  const { ctx, run, clicks } = scenario();
  const buttons = ['1','2','3','4','5'].map(n => ({
    textContent: n, classList: { contains: () => n === '1' || n === '2' }, click: () => clicks.push(n),
  }));
  run.peerPassed.add('3');
  run.occupied.set('4', ctx.time + 10000);
  for (let i = 0; i < 6; i++) {
    ctx.alphaAdvance(run, buttons, 0);
    ctx.time += 1000;
  }
  assert.deepEqual(clicks, ['5','5']);
});
