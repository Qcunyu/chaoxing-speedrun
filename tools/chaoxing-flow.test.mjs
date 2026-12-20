import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

const source = readFileSync(new URL('../chaoxing-speedrun.user.js', import.meta.url), 'utf8');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
});
after(() => browser?.close());

// 离线重放真实脚本。测试主动返回每个请求的结果，便于在请求期间切换设置或编辑答案。
async function fixture(t, html, { chapter = false, auto = true } = {}) {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: '<!doctype html><body>' + (chapter && !route.request().url().endsWith('/card')
      ? '<iframe id="iframe" src="/card"></iframe>' : html) + '</body>' }));
  await page.goto('https://mooc1.chaoxing.com/' + (chapter ? 'mycourse/studentstudy' : 'mooc2/work/dowork'));
  await page.evaluate(({ auto, chapter }) => {
    const state = window.state = { deepseekApiKey: 'fixture', autoSubmit: auto };
    const requests = window.requests = [];
    const clicks = window.clicks = [];
    const root = window.root = chapter ? document.querySelector('iframe').contentDocument : document;
    root.addEventListener('click', e => { if (e.target.matches('button')) clicks.push(e.target.id); });
    window.GM_info = { script: { version: 'test' } };
    window.GM_getValue = (k, d) => state[k] ?? d;
    window.GM_setValue = (k, v) => { state[k] = v; };
    window.GM_registerMenuCommand = () => {};
    window.GM_getResourceText = () => JSON.stringify({ '11ae360f': 30340, '6e820cc1': 19968 });
    window.GM_xmlhttpRequest = req => {
      if (new URL(req.url).hostname !== 'api.deepseek.com') throw Error('非预期请求');
      requests.push(req);
    };
    window.reply = data => requests.at(-1).onload({ status: 200, responseText: JSON.stringify({
      choices: [{ message: { content: JSON.stringify(data) }, finish_reason: 'stop' }],
    }) });
  }, { auto, chapter });
  await page.addScriptTag({ content: source });
  await page.waitForFunction(() => requests.length === 1, null, { timeout: 4000 });
  return page;
}

const choice = '<div class="questionLi"><h3>单选题 选择一项</h3>' +
  '<label><input type="radio" name="x">A、甲</label><label><input type="radio" name="x">B、乙</label></div>' +
  '<button id="submit">提交作业</button>';

test('跨标签更换本机密钥，拒绝旧请求，关闭自动提交后只填写', async t => {
  const page = await fixture(t, choice, { auto: false });
  await page.evaluate(() => { state.deepseekApiKey = 'replacement'; reply({ optionIds: [1] }); });
  await page.waitForFunction(() => requests.length === 2, null, { timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => [requests[1].headers.Authorization, !!root.querySelector(':checked')]),
    ['Bearer replacement', false]);
  await page.evaluate(() => reply({ optionIds: [2] }));
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('核对'), null, { timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => [[...root.querySelectorAll('input')].map(i => i.checked), clicks]), [[false, true], []]);
});

test('多空保留手写答案，漏答重试，提交按钮只点一次', async t => {
  const page = await fixture(t, '<div class="questionLi"><h3>填空题 分别填写</h3>' +
    '<input type="text" value="原稿"><input type="text"></div><button id="submit">提交</button>');
  await page.evaluate(() => reply({ answers: { 1: '忽略' } }));
  await page.waitForFunction(() => requests.length === 2, null, { timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => clicks), []);
  await page.evaluate(() => reply({ answers: { 1: '忽略', 2: '补全' } }));
  await page.waitForFunction(() => clicks.length, null, { timeout: 4000 });
  await page.evaluate(() => root.body.append('确认页面变化'));
  assert.deepEqual(await page.evaluate(() => [[...root.querySelectorAll('input')].map(i => i.value), clicks]),
    [['原稿', '补全'], ['submit']]);
});

const quiz = '<div class="ans-videoquiz"><p class="ans-videoquiz-title">选择一项</p>' +
  '<label class="ans-videoquiz-opt"><input type="radio" name="x">A、甲</label>' +
  '<label class="ans-videoquiz-opt"><input type="radio" name="x">B、乙</label>' +
  '<button id="videoquiz-submit">提交</button></div>';

test('视频弹题请求期间手动改选，迟到的答案不会覆盖或提交', async t => {
  const page = await fixture(t, quiz, { chapter: true });
  await page.evaluate(() => { root.querySelector('input').click(); reply({ optionIds: [2] }); });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('改选'), null, { timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => [[...root.querySelectorAll('input')].map(i => i.checked), clicks]), [[true, false], []]);
});

test('视频弹题拒绝冲突选项，重试后按当前开关等待手动提交', async t => {
  const page = await fixture(t, quiz, { chapter: true });
  await page.evaluate(() => reply({ optionIds: [1], optionTexts: ['乙'] }));
  await page.waitForFunction(() => requests.length === 2, null, { timeout: 4000 });
  await page.evaluate(() => { state.autoSubmit = false; reply({ optionLabels: ['B'] }); });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('手动提交'), null, { timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => [[...root.querySelectorAll('input')].map(i => i.checked), clicks]), [[false, true], []]);
});
