import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';

// 直接运行发布文件中的决策函数。控件、时钟及存储均为本地替身。
const source = readFileSync(new URL('../chaoxing-speedrun.user.js', import.meta.url), 'utf8');
const routines = ['alphaSeconds', 'alphaRateRejected', 'alphaShareWait', 'alphaSubmit', 'alphaAdvance',
  'alphaMove', 'takeAlphaResume', 'refreshAlphaNext', 'alphaIncomplete', 'alphaRecheckProgram', 'alphaProgram',
  'programSections', 'alphaProgramLayout', 'alphaWriteProgram']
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
    skipped: new Set(), deferred: new Set(), occupied: new Map(), peerPassed: new Set(), checked: new Set(), count: 5,
  };
  const ctx = {
    Date: { now: () => ctx.time }, time: 10000, requestSession: 'page1',
    alphaDelayUntil: until => { ctx.alphaWaitUntil = Math.max(ctx.alphaWaitUntil, until); },
    location: { pathname: run.path, reload: () => clicks.push('刷新') }, alphaRun: run, alphaWaitUntil: 0,
    ALPHA_RESUME: 'resume', sessionStorage: {
      setItem(k, v) { this[k] = v; }, getItem(k) { return this[k]; }, removeItem(k) { delete this[k]; },
    },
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

function nav(clicks, passed = []) {
  return ['1', '2', '3', '4', '5'].map(n => ({
    textContent: n, classList: { contains: cls => cls === 'status-pass' && passed.includes(n) },
    click: () => clicks.push(n),
  }));
}

test('only a confirmed submission with a countdown and another question refreshes once', () => {
  const { ctx, run, item, clicks } = scenario();
  const buttons = nav(clicks, ['1', '2']);
  item.pending = {};
  item.seconds = 15;
  ctx.alphaAdvance(run, buttons, 0);
  assert.deepEqual(clicks, ['刷新']);
  assert.equal(ctx.refreshAlphaNext(run, '3'), false);
  assert.equal(ctx.takeAlphaResume(run.path).number, '3');
  assert.equal(ctx.takeAlphaResume(run.path), undefined);
});

test('manual mode, no countdown, rejection, and a busy request never cause refresh', () => {
  const { ctx, run, item, clicks } = scenario();
  assert.equal(ctx.refreshAlphaNext(run, '2'), false);
  item.seconds = 15;
  ctx.auto = false;
  assert.equal(ctx.refreshAlphaNext(run, '2'), false);
  ctx.auto = run.busy = true;
  assert.equal(ctx.refreshAlphaNext(run, '2'), false);
  run.busy = false;
  ctx.alphaAdvance(run, nav(clicks, ['1']), 0);
  assert.deepEqual(clicks, ['2']);
  run.refreshDisabled = true;
  assert.equal(ctx.refreshAlphaNext(run, '2'), false);
});

test('a stalled program can refresh once, only after a matching automatic submission', () => {
  const { ctx, run, item, clicks } = scenario();
  const file = 'Example.java';
  const code = 'class Example {}';
  item.program = { data: { file } };
  item.expected = code;
  run.refreshDisabled = true; // 倒计时刷新已禁用，判题复查独立计数。
  const check = () => ctx.alphaRecheckProgram(run, item);
  assert.equal(check(), false);
  item.pending = { at: ctx.time };
  ctx.time += 29999;
  assert.equal(check(), false);
  ctx.time++;
  ctx.auto = false;
  assert.equal(check(), false);
  ctx.auto = true;
  for (const doc of [null, { file: 'Other.java', code }, { file, code: code + ' // edited' }]) {
    ctx.alphaProgramEditor = () => doc;
    assert.equal(check(), true);
  }
  assert.deepEqual(clicks, []);
  ctx.alphaProgramEditor = (_, inspect) => inspect && { file, code };
  assert.equal(check(), true);
  const saved = ctx.takeAlphaResume(run.path);
  assert.equal(saved.number, '1');
  assert.equal(saved.recheck, true);
  assert.deepEqual([...saved.checked], ['1']);
  assert.equal(JSON.stringify(saved).includes(code), false);
  assert.equal(ctx.takeAlphaResume(run.path), undefined);
  run.reloading = false;
  run.checked = new Set(saved.checked);
  check();
  assert.match(item.issue, /不再重复提交/);
  assert.deepEqual(clicks, ['刷新']);
});

test('after reload an uncertain list, card or judge never authorizes another attempt', () => {
  for (const mode of ['list', 'card', 'judging', 'disabled', 'ready']) {
    const { ctx, run, item, button, clicks } = scenario();
    run.recheckNumber = item.number;
    run.rowUnanswered = mode !== 'list';
    button.disabled = mode === 'disabled';
    const status = { innerText: mode === 'judging' ? '正在检查......' : '' };
    item.root.querySelector = s => s.includes('button') ? button : status;
    const current = { classList: { contains: name => name === 'status-unDo' && mode !== 'card' } };
    let reads = 0;
    ctx.alphaProgramEditor = () => { reads++; return null; };
    ctx.alphaProgram(run, item, current);
    assert.equal(reads, mode === 'ready' ? 1 : 0, mode);
    assert.equal(Boolean(item.issue), mode !== 'ready', mode);
    assert.deepEqual(clicks, []);
  }
});

test('a successful judge result never triggers resubmission even if the card lags', () => {
  const { ctx, run, item, button, clicks } = scenario();
  const status = { innerText: '全部检查通过' };
  item.root.querySelector = s => s.includes('button') ? button : status;
  item.pending = { at: ctx.time };
  ctx.alphaProgram(run, item, {});
  assert.equal(item.issue, undefined);
  status.innerText = '';
  ctx.time += 30000;
  ctx.alphaProgram(run, item, {});
  assert.match(item.issue, /答题卡未更新/);
  assert.deepEqual(clicks, []);
});

test('a resume marker never applies to another task, to manual mode, or after expiry', () => {
  for (const change of ['path', 'manual', 'time']) {
    const { ctx, run, item } = scenario();
    item.seconds = 12;
    ctx.refreshAlphaNext(run, '2');
    if (change === 'manual') ctx.auto = false;
    if (change === 'time') ctx.time += 90001;
    const path = change === 'path' ? '/other' : run.path;
    assert.equal(ctx.takeAlphaResume(path), undefined);
    assert.equal(ctx.sessionStorage.resume, undefined);
  }
});

test('consecutive reloads keep the original tab identity even when the old timer was rounded', () => {
  const { ctx, item, run, submit, clicks } = scenario();
  ctx.alphaShareWait(15);
  run.previousSession = ctx.requestSession;
  ctx.requestSession = 'page2';
  ctx.time += 200;
  ctx.alphaShareWait(15);
  item.seconds = 15;
  ctx.refreshAlphaNext(run, '3');
  run.previousSession = ctx.takeAlphaResume(run.path).source;
  ctx.requestSession = 'page3';
  run.reloading = false;
  submit();
  assert.deepEqual(clicks, ['刷新', '提交']);
});

test('a type heading alone cannot skip a question, and late items are revisited after other questions', () => {
  const { ctx, item, run, clicks } = scenario();
  ctx.alphaIncomplete(run, item, '选项未到齐');
  assert.equal(item.issue, undefined);
  assert.equal(run.deferred.size, 0);
  ctx.time += 5000;
  ctx.alphaIncomplete(run, item, '选项未到齐');
  assert.ok(run.deferred.has('1'));
  assert.equal(run.skipped.size, 0);
  ctx.alphaAdvance(run, nav(clicks, ['2', '4']), 0);
  ctx.alphaAdvance(run, nav(clicks, ['2', '3', '4', '5']), 4);
  assert.deepEqual(clicks, ['3', '1']);
});

test('empty Java files and unmarked class shells keep their original comments and framing', () => {
  const { ctx } = scenario();
  for (const [initial, mode, answer] of [
    ['', 'file', 'public class Demo {}'],
    ['// instructions', 'file', 'public class Demo {}'],
    ['import java.util.*;\npublic class Demo { // TODO\n}', 'classBody', 'private int x;'],
    ['public class Demo {\n// Begin\n\n// End\n}', 'blocks', 'int x;'],
    ['class Demo {\n/****begin****/\n\n/****end****/\n}', 'blocks', 'int x;'],
  ]) {
    const layout = ctx.alphaProgramLayout(initial, 'Demo.java');
    assert.equal(layout.mode, mode);
    let code = initial;
    const editor = {
      posFromIndex: n => n, operation: op => op(), getValue: () => code,
      replaceRange: (s, start, end) => { code = code.slice(0, start) + s + code.slice(end); },
    };
    const result = ctx.alphaWriteProgram({ code, editor, sections: layout.sections }, [answer]);
    assert.equal(result, code);
    assert.equal(code.split(answer).length, 2);
    if (initial.includes('//')) assert.ok(code.includes(initial.split('\n').find(s => s.includes('//'))));
    if (mode === 'blocks') assert.match(code, /end/i);
  }
});

test('existing implementations, broken markers and wrong class names cannot become empty files', () => {
  const { ctx } = scenario();
  for (const source of ['public class Other {}', 'public class Demo { int n; }', '// begin\n',
    'public class Demo { /*begin*/ }', 'public class Demo { public int sum() { return 2; } }']) {
    assert.equal(ctx.alphaProgramLayout(source, 'Demo.java'), null);
  }
  assert.equal(ctx.alphaProgramLayout('', 'Demo.txt'), null);
});

test('a program prepares immediately but respects the remaining observed time after reload', () => {
  const { ctx, item, run, submit, clicks } = scenario();
  ctx.alphaShareWait(15);
  item.seconds = 15;
  ctx.refreshAlphaNext(run, '2');
  const saved = ctx.takeAlphaResume(run.path);
  assert.equal(saved.waitUntil, ctx.time + 15000);
  run.previousSession = saved.source;
  run.programUntil = saved.waitUntil;
  run.reloading = false;
  ctx.requestSession = 'page2';
  item.program = {};
  ctx.time += 2000;
  submit();
  ctx.time += 10999;
  submit();
  assert.deepEqual(clicks, ['刷新']);
  ctx.time = saved.waitUntil;
  submit();
  submit();
  assert.deepEqual(clicks, ['刷新', '提交']);
});

test('Java stubs keep existing members and retries only replace the generated method bodies', () => {
  const { ctx } = scenario();
  let code = 'public class Example {\n private int n;\n public Example(int n) { /* init */ }\n' +
    ' public int get() { }\n public String label() { return "{}"; }\n}';
  const layout = ctx.alphaProgramLayout(code, 'Example.java');
  assert.equal(layout.mode, 'methods');
  assert.equal(layout.sections.length, 2);
  const editor = {
    posFromIndex: n => n, operation: op => op(), getValue: () => code,
    replaceRange: (s, start, end) => { code = code.slice(0, start) + s + code.slice(end); },
  };
  const doc = { code, editor, sections: layout.sections };
  doc.code = ctx.alphaWriteProgram(doc, ['this.n = 0;', 'return -1;']);
  doc.code = ctx.alphaWriteProgram(doc, ['this.n = n;', 'return this.n;']);
  assert.equal(doc.code, code);
  assert.ok(code.includes('/* init */') && code.includes('this.n = n;') && code.includes('return this.n;'));
  assert.ok(code.includes('return "{}";') && !code.includes('return -1;') && !code.includes('this.n = 0;'));
  const fields = ctx.alphaProgramLayout('public class Example { private int n; private String name; }', 'Example.java');
  assert.equal(fields.mode, 'classBody');
  assert.equal(fields.sections[0].from, fields.sections[0].to);
  assert.equal(ctx.alphaProgramLayout('class Example { void ready(){ if (ok()) {} } }', 'Example.java'), null);
});
