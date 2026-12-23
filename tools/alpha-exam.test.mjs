import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { readFileSync } from 'node:fs';
import { chromium } from 'playwright';

// 完整用户脚本在一次性、离线浏览器中运行。所有试卷、模型响应和保存事件均来自本地。
const source = readFileSync(new URL('../chaoxing-speedrun.user.js', import.meta.url), 'utf8');
let browser;
before(async () => {
  browser = await chromium.launch({ channel: process.platform === 'win32' ? 'msedge' : undefined });
});
after(() => browser?.close());

async function fixture(t, options = {}) {
  const page = await browser.newPage({ offline: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  t.after(async () => {
    await page.close();
    assert.deepEqual(errors, []);
  });
  await page.route('**/*', route => route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' }));
  await page.goto('https://sxgxy.alphacoding.cn/exam/');
  await page.evaluate(async opts => {
    // 测试页保留面板句柄，检查设置操作和导出内容，发布脚本仍使用封闭的 Shadow DOM。
    const attach = Element.prototype.attachShadow;
    Element.prototype.attachShadow = function (options) {
      return window.testPanel = attach.call(this, options);
    };
    const state = window.state = { deepseekApiKey: 'test', autoSubmit: opts.auto ?? true };
    if (opts.refs) state.alphaMockReferences = opts.refs;
    const log = window.log = { requests: [], moves: [], saved: [], forbidden: [] };
    window.GM_getValue = (key, fallback) => state[key] ?? fallback;
    window.GM_setValue = (key, value) => { state[key] = value; };
    window.GM_registerMenuCommand = () => {};
    window.GM_info = { script: { version: 'test' } };
    if (opts.lan) {
      log.lan = [];
      const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(48),'AES-GCM',false,['encrypt']);
      const iv = new Uint8Array(12);
      const bytes = s => new TextEncoder().encode(s);
      const sealed = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:bytes('fixture')},key,
        bytes(btoa('0'.repeat(32))));
      state.lanAccount3 = {sealed:btoa(String.fromCharCode(...iv,...new Uint8Array(sealed))), token:'test-session', until:Date.now()+60000};
      state.lanCompare3 = opts.compare ?? true;
    }
    window.GM_xmlhttpRequest = request => {
      const url = new URL(request.url);
      if (url.hostname === 'cunyu-study.duckdns.org') {
        log.lan.push([url.pathname, Object.keys(JSON.parse(request.data))]);
        if(url.pathname === '/lookup' && opts.lan === 'offline') return request.onerror();
        const result = url.pathname === '/session' ? {name:'fixture',wrap:btoa('0'.repeat(32)),count:1}
          : {entry:{type:'short',stem:'测试短题',answer:opts.lan === 'invalid' ? '  ' : '参考原文\n下一行'}};
        request.onload({status:200,responseText:JSON.stringify(result)});
        return;
      }
      if (url.hostname !== 'api.deepseek.com') throw Error('unexpected model host');
      const data = JSON.parse(JSON.parse(request.data).messages[1].content);
      log.requests.push(data);
      const answer = data.type === '编程' ? { answers: opts.fragments?.[log.requests.length - 1] ?? { 1: 'return 7;' } }
        : data.type === '简答' ? { answers: { 1: '第一行\n第二行' } }
        : { optionIds: data.type === '多选' ? [1, 3] : [2] };
      setTimeout(() => request.onload({ status: 200, responseText: JSON.stringify({
        choices: [{ message: { content: JSON.stringify(answer) }, finish_reason: 'stop' }],
      }) }), opts.delay ?? 20);
    };
    document.body.innerHTML = `<div class="single-exercise-exam"><label class="exam-type">Java 模考</label>
      <div class="single_sub_left"><div class="single_show"></div>
      <div class="btn_group_right"><button class="mark_question">待检查</button><button id="next">下一题</button></div></div>
      <div class="single_sub_right"><button>交卷</button></div></div>`;
    if (opts.title) document.querySelector('.exam-type').textContent = opts.title;
    const groups = [['选择题', 1, 2], ['判断题', 3], ['简答题', 4], ['编程题', 5]];
    const cards = [];
    for (const [title, ...numbers] of groups) {
      const list = document.createElement('dl');
      list.className = 'sunject_result';
      list.innerHTML = '<dt>' + title + '</dt><dd></dd>';
      document.querySelector('.single_sub_right').append(list);
      for (const n of numbers) {
        const card = document.createElement('span');
        card.id = 'subject_order' + n;
        card.textContent = n;
        card.className = opts.cards?.[n] || 'not';
        card.onclick = () => { log.moves.push(n); render(n); };
        list.querySelector('dd').append(card);
        cards[n] = card;
      }
    }
    const box = document.querySelector('.single_show');
    window.render = function render(n, path) {
      const section = groups.findIndex(g => g.includes(n));
      history.replaceState({}, '', path || '/exam/examsingleMode/555/' + section + '/' + (groups[section].indexOf(n) - 1) + '?status=exam');
      const save = value => {
        log.saved.push([n, value]);
        if (opts.error) document.body.insertAdjacentHTML('beforeend', '<div class="ivu-message-error">错误</div>');
        if (!opts.lost) cards[n].className = 'finish';
      };
      const sep = n <= 3 ? '_' : '-';
      box.innerHTML = `<div class="subject_box"><span class="question${sep}order">${n}.</span>
        <h4 class="question${sep}title">题目 ${n}<pre>int x; // example\nx = 1;</pre></h4></div>`;
      const root = box.firstChild;
      if (opts.stems?.[n]) root.querySelector('.question-title').textContent = opts.stems[n];
      if (n <= 3) {
        for (const id of n === 2 ? [1, 2, 3] : [1, 2]) {
          const row = document.createElement('label');
          row.innerHTML = `<input type="${n === 2 ? 'checkbox' : 'radio'}" name="answer" style="opacity:0">
            <span class="markdown_option">${id}：</span><span class="markdown_option">选项 ${id}</span>`;
          row.querySelector('input').onchange = () => save(id);
          root.append(row);
        }
      } else if (n === 4) {
        root.insertAdjacentHTML('beforeend', '<div class="short-answer"><textarea></textarea></div>');
        root.querySelector('textarea').onblur = ev => save(ev.target.value);
      } else {
        root.insertAdjacentHTML('beforeend', `<div class="programming_codemirror"><div class="CodeMirror">编辑器</div></div>
          <div class="output"><div class="button"><button>运行</button><button id="save">保存</button></div><textarea>标准输入</textarea></div>`);
        let code = opts.code ?? 'public class Example { public int value() { } }';
        if (opts.files) {
          root.querySelector('.programming_codemirror').innerHTML = '<div class="multi-files-code-show">' +
            '<div class="ivu-tabs-tab">ExampleTest.java</div><div class="ivu-tabs-tab">Example.java</div>' +
            '<div class="CodeMirror">测试</div><div class="CodeMirror" style="display:none">目标</div></div>';
          root.querySelector('.CodeMirror').CodeMirror = { getValue: () => '测试文件' };
        }
        root.querySelectorAll('.CodeMirror')[opts.files ? 1 : 0].CodeMirror = {
          getValue: () => code, getOption: name => name === 'mode' ? 'text/x-java' : false,
          operation: fn => fn(), posFromIndex: i => i, replaceRange: (v, a, b) => { code = code.slice(0, a) + v + code.slice(b); },
        };
        const launch = root.querySelector('.output button');
        const status = document.createElement('p');
        root.querySelector('.output').append(status);
        status.textContent = opts.stale ? '运行状态：运行成功' : '运行状态：暂无运行';
        launch.id = 'launch';
        launch.onclick = () => {
          window.launchCount = (window.launchCount || 0) + 1;
          if (opts.stale) return;
          launch.disabled = true;
          status.textContent = '运行状态：运行中';
          if (opts.early) cards[n].className = 'finish';
          setTimeout(() => {
            launch.disabled = false;
            status.textContent = opts.compileError ? '运行状态：编译错误' : '运行状态：运行成功';
            save(code);
          }, opts.runDelay ?? 100);
        };
        root.querySelector('#save').onclick = () => log.forbidden.push('保存');
      }
      document.querySelector('#next').disabled = n === 5;
      document.querySelector('#next').onclick = () => { log.moves.push(n + 1); render(n + 1); };
    };
    document.addEventListener('click', e => {
      if (e.target.matches('button:not(#launch):not(#next)')) log.forbidden.push(e.target.textContent);
    });
    render(opts.start ?? 1, opts.path);
    if (opts.full) {
      history.replaceState({}, '', '/exam/examMode/123?status=exam');
      document.querySelector('.single-exercise-exam').className = 'subject_container';
      for (let n = 1; n <= 5; n++) {
        render(n, location.pathname + location.search);
        const root = box.firstChild;
        root.id = 'subject' + n;
        root.classList.add('per-question');
        box.parentNode.append(root);
      }
    }
  }, options);
  await page.addScriptTag({ content: source });
  return page;
}

test('答题卡已变色但内部类题仍是空模板，补全两处并运行', async t => {
  const code = 'public class Example {\n  public static void main(String[] args) {\n    // 在此编写代码 \n  }\n}\nclass Box {\n  // 定义成员内部类 Worker\n}';
  const call = 'new Box().new Worker().work();';
  const inner = 'class Worker { void work() { System.out.println(1); } }';
  const page = await fixture(t, { start: 5, code,
    cards: { 1: 'finish', 2: 'finish', 3: 'finish', 4: 'finish', 5: 'finish' }, fragments: [{ 1: call, 2: inner }] });
  await page.waitForFunction(() => log.saved.length, null, { timeout: 7000 });
  assert.deepEqual(await page.evaluate(() => [launchCount, log.saved[0][1], log.forbidden]),
    [1, code.replace('// 在此编写代码 ', call).replace('// 定义成员内部类 Worker', inner), []]);
});

test('提前变色时等待本题运行完成，自动保存后才切换', async t => {
  const page = await fixture(t, { start: 5, early: true, runDelay: 2600 });
  await page.waitForFunction(() => window.launchCount);
  await page.waitForTimeout(1500);
  assert.deepEqual(await page.evaluate(() => [log.saved, log.moves, log.forbidden]), [[], [], []]);
  await page.waitForFunction(() => log.moves.length, null, { timeout: 7000 });
  assert.deepEqual(await page.evaluate(() => [launchCount, log.saved[0][0], log.moves[0], log.forbidden]), [1, 5, 1, []]);
});

for (const mode of ['compileError', 'stale', 'lost']) {
  test('编程题不提前切题且只运行一次 ' + mode, async t => {
    const page = await fixture(t, { start: 5, [mode]: true, early: mode === 'compileError' });
    await page.waitForFunction(() => window.launchCount, null, { timeout: 6000 });
    await page.waitForTimeout(1800);
    assert.deepEqual(await page.evaluate(() => [launchCount, log.moves, log.forbidden]), [1, [], []]);
  });
}

test('整卷分别填写每个题块，只运行本题并保持原有密钥', async t => {
  const page = await fixture(t, { full: true });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('手动交卷'), null, { timeout: 15000 });
  const out = await page.evaluate(() => ({ log, state }));
  assert.deepEqual(out.log.saved.map(x => x[0]), [1, 2, 2, 3, 4, 5]);
  assert.deepEqual(out.log.forbidden, []);
  assert.equal(out.state.deepseekApiKey, 'test');
  assert.equal(out.state.lanAccount3, undefined);
});

test('已答多文件题的指定空模板可补全，保留其他文件', async t => {
  const stem = '完成Example类', answer = 'public class Example {}';
  const page = await fixture(t, { start: 5, files: true, code: '', stems: { 5: stem },
    refs: [{type:'program',file:'Example.java',stem,starter:'',answer}],
    cards: {1:'finish',2:'finish',3:'finish',4:'finish',5:'finish'} });
  await page.waitForFunction(() => log.saved.length);
  assert.deepEqual(await page.evaluate(() => log.saved), [[5, answer]]);
  assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), '测试文件');
});

test('单题页跨组作答，回读选项、简答和代码，只保存本题，保留标准输入', async t => {
  const page = await fixture(t);
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('5/5'), null, { timeout: 14000 });
  const { requests, saved, moves, forbidden } = await page.evaluate(() => log);
  assert.deepEqual(requests.map(r => r.type), ['单选', '多选', '判断', '简答', '编程']);
  assert.match(requests[0].stem, /example\nx = 1/);
  assert.equal(requests[0].options[1].text, '选项 2');
  assert.equal(requests[3].exampleLanguage, 'Java');
  assert.equal(requests[4].file, 'Example.java');
  assert.deepEqual(moves, [2, 3, 4, 5]);
  assert.deepEqual(saved.slice(0, 5), [[1, 2], [2, 1], [2, 3], [3, 2], [4, '第一行\n第二行']]);
  assert.equal(saved.length, 6);
  assert.match(saved[5][1], /int value\(\)\s*\{\s*return 7;\s*\}/);
  assert.equal(await page.locator('.output textarea').inputValue(), '标准输入');
  assert.equal(await page.evaluate(() => state.chapterHistory.length), 1);
  assert.deepEqual(forbidden, []);
});

test('标题无关键词也使用本地原文，检查已答的多文件原模板，只写目标文件', async t => {
  const code = '// 请补全代码';
  const stems = { 4: '解释关键词的含义', 5: '完成Example类' };
  const answer = '  首行\n\n第二行\n';
  const source = 'public class Example { public int value() {return 7;} }';
  const refs = [{ type: 'short', stem: stems[4], answer },
    { type: 'program', file: 'Example.java', stem: stems[5], starter: code, answer: source }];
  const page = await fixture(t, { start: 4, title: 'Java', code, stems, files: true, refs,
    cards: { 1: 'finish', 2: 'finish', 3: 'finish', 5: 'finish' } });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('手动交卷'), null, { timeout: 8000 });
  assert.deepEqual(await page.evaluate(() => log), { requests: [], moves: [5], saved: [[4, answer], [5, source]], forbidden: [] });
  assert.equal(await page.evaluate(() => document.querySelector('.CodeMirror').CodeMirror.getValue()), '测试文件');
});

test('入口、查看成绩、题头与答题卡错位时不发请求，切题后丢弃迟到结果', async t => {
  const page = await fixture(t, { path: '/exam/', delay: 350, auto: false });
  for (const path of ['/exam/', '/exam/examsingleMode/555/0/0?status=review', '/exam/examsingleMode/555/0/1?status=exam']) {
    await page.evaluate(path => {
      render(1, path);
      window.dispatchEvent(new Event('pageshow'));
    }, path);
    await page.waitForTimeout(120);
  }
  assert.equal(await page.evaluate(() => log.requests.length), 0);
  await page.evaluate(() => render(1));
  await page.waitForFunction(() => log.requests.length === 1);
  await page.evaluate(() => render(4));
  await page.waitForFunction(() => document.querySelector('textarea').value.length > 0);
  assert.deepEqual(await page.evaluate(() => [log.requests.length, log.moves, log.saved, log.forbidden]), [2, [], [], []]);
});

test('中途进入时跳过已答和待检查题，最后回查卷首未答题', async t => {
  const page = await fixture(t, { start: 3, cards: { 2: 'wait', 4: 'finish', 5: 'finish' } });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('待核对第 2 题'), null, { timeout: 6000 });
  assert.deepEqual(await page.evaluate(() => [log.moves, log.saved, log.forbidden]), [[1], [[3, 2], [1, 2]], []]);
});

test('编程代码已写好时保留原文，完成其余试题后列出待核对题号', async t => {
  const code = 'public class Example { public int value() { return 42; } }';
  const page = await fixture(t, { start: 5, code, cards: { 2: 'finish', 3: 'finish', 4: 'finish' } });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('待核对第 5 题'), null, { timeout: 7000 });
  assert.deepEqual(await page.evaluate(() => [log.requests.length, log.moves, log.saved, log.forbidden]), [1, [1], [[1, 2]], []]);
});

test('同类定义与调用分两处补全，首次漏答时整题重试，完整后只保存一次', async t => {
  const code = ['public class Example {', '    // 请在此处定义 twice 方法',
    '    public static void main(String[] args) {', '        int n = 6;',
    '        // 请调用 twice 方法并输出结果', '    }', '}'].join('\n');
  const method = 'static int twice(int n) {return n * 2;}';
  const call = 'System.out.println(Example.twice(n));';
  const page = await fixture(t, { start: 5, code, fragments: [{ 1: method }, { 1: method, 2: call }],
    cards: { 1: 'finish', 2: 'finish', 3: 'finish', 4: 'finish' } });
  await page.waitForFunction(() => log.saved.length, null, { timeout: 12000 });
  const { requests, saved, forbidden } = await page.evaluate(() => log);
  assert.equal(requests.length, 2);
  assert.deepEqual(requests[0].slotRoles, ['members:static twice', 'call-print:twice']);
  assert.deepEqual(saved, [[5, code.replace('// 请在此处定义 twice 方法', method).replace('// 请调用 twice 方法并输出结果', call)]]);
  assert.deepEqual(forbidden, []);
});

for (const fromBank of [true, false]) {
  test((fromBank ? '题库' : 'AI') + '代码按纯整数样例保存，保留参考原文', async t => {
    const code = 'public class Example {\n    public static void main(String[] a){\n        // 请在此处补全代码\n    }\n}';
    const stem = '测试整数\n输入示例\n5\n输出示例\n10';
    const part = 'int x=10; System.out.println(x+"个单位");';
    const answer = code.replace('// 请在此处补全代码', part);
    const refs = fromBank ? [{ type: 'program', file: 'Example.java', stem, starter: code, answer }] : [];
    const page = await fixture(t, { start: 5, code, stems: { 5: stem }, refs, fragments: [{ 1: part }],
      cards: { 1: 'finish', 2: 'finish', 3: 'finish', 4: 'finish' } });
    await page.waitForFunction(() => log.saved.length, null, { timeout: 8000 });
    const out = await page.evaluate(() => [log.requests.length, log.saved, state.alphaMockReferences]);
    assert.deepEqual(out, [fromBank ? 0 : 1, [[5, answer.replace('+"个单位"', '')]], refs]);
  });
}

test('自动提交关闭时不点编程保存按钮，恢复后只保存一次', async t => {
  const page = await fixture(t, { start: 5, auto: false, cards: { 1: 'finish', 2: 'finish', 3: 'finish', 4: 'finish' } });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('手动切题'), null, { timeout: 5000 });
  assert.deepEqual(await page.evaluate(() => [log.requests.length, log.moves, log.saved]), [1, [], []]);
  await page.evaluate(() => { state.autoSubmit = true; });
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('5/5'), null, { timeout: 4000 });
  assert.deepEqual(await page.evaluate(() => [log.requests.length, log.saved.length, log.forbidden]), [1, 1, []]);
});

test('请求时用户修改简答，保留输入，不切走', async t => {
  const page = await fixture(t, { start: 4, delay: 350 });
  await page.waitForFunction(() => log.requests.length);
  await page.locator('textarea').fill('手动草稿');
  await page.waitForFunction(() => state.chapterHistory?.[0].status.includes('已变化'));
  assert.equal(await page.locator('textarea').inputValue(), '手动草稿');
  assert.deepEqual(await page.evaluate(() => [log.moves, log.saved]), [[], []]);
});

for (const failure of ['lost', 'error']) {
  test('保存未确认或页面报错不提前切换 ' + failure, async t => {
    const page = await fixture(t, { [failure]: true });
    await page.waitForFunction(() => log.saved.length);
    await page.waitForTimeout(1450);
    assert.deepEqual(await page.evaluate(() => [log.requests.length, log.moves, log.saved, log.forbidden]), [1, [], [[1, 2]], []]);
  });
}

test('一个标签页确认重置前，另一个标签页已经换了密钥，保留最新设置', async t => {
  const page = await fixture(t, { path: '/exam/' });
  const result = await page.evaluate(() => {
    testPanel.getElementById('reset-key').click();
    state.deepseekApiKey = 'new-test-key';
    testPanel.getElementById('confirm-key-reset').click();
    return state.deepseekApiKey;
  });
  assert.equal(result, 'new-test-key');
});

for (const full of [true, false]) {
  test((full ? '整卷' : '单题卷') + '导出当前编程题源码，排除其他文件和敏感内容', async t => {
    const code = 'public class Example {\n    String password = "private demo";\n    int n = 42;\n}';
    const page = await fixture(t, { full, start: 5, auto: false, code, files: true, stems: { 5: '完成 Example 类' },
      cards: { 1: 'finish', 2: 'finish', 3: 'finish', 4: 'finish' } });
    const download = page.waitForEvent('download', { timeout: 5000 });
    await page.evaluate(() => testPanel.getElementById('export-html').click());
    const source = readFileSync(await (await download).path(), 'utf8');
    assert.match(source, /第 5 题 · Example\.java/);
    assert.match(source, /int n = 42/);
    assert.doesNotMatch(source, /private demo|测试文件|deepseekApiKey/);
    assert.deepEqual(await page.evaluate(() => log.saved), []);
  });
}

for (const mode of ['hit','offline','disabled','invalid']) {
  test('局域网题库只发指纹，离线或关闭时直连模型 ' + mode, async t => {
    const page = await fixture(t, {start:4, stems:{4:'测试短题'}, lan:mode, compare:mode!=='disabled',
      cards:{1:'finish',2:'finish',3:'finish',5:'finish'}});
    await page.waitForFunction(() => log.saved.length, null, {timeout:8000});
    const log = await page.evaluate(() => window.log);
    assert.deepEqual(log.lan, mode==='disabled' ? [['/session',[]]] : [['/session',[]],['/lookup',['hash']]]);
    assert.equal(log.requests.length, mode==='hit'?0:1);
    assert.deepEqual(log.saved,[[4,mode==='hit'?'参考原文\n下一行':'第一行\n第二行']]);
  });
}
