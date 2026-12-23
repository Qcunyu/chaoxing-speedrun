import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { createHash } from 'node:crypto';

// 直接运行发布文件中的决策函数。控件、时钟及存储均为本地替身。
const source = readFileSync(new URL('../chaoxing-speedrun.user.js', import.meta.url), 'utf8');
const routines = ['alphaSeconds', 'alphaRateRejected', 'alphaShareWait', 'alphaSubmit', 'alphaAdvance',
  'alphaMove', 'takeAlphaResume', 'refreshAlphaNext', 'alphaIncomplete', 'alphaRecheckProgram', 'alphaProgram',
  'programSections', 'alphaInputGap', 'alphaProgramLayout', 'alphaProgramData', 'alphaWriteProgram', 'alphaEditKey', 'alphaRememberEdit', 'alphaRestoreEdit',
  'alphaPreparedDraft', 'alphaJavaParts', 'alphaJavaMask', 'alphaJavaScope', 'alphaJavaIssue',
  'alphaMisplacedMembers', 'alphaApplyRepair', 'alphaHasJavaDeclaration',
  'alphaMockKey', 'alphaMockEntry', 'alphaMockPaper', 'alphaScoreRow', 'alphaMockBank', 'alphaMockMatch',
  'alphaIntegerOutput', 'alphaJavaName', 'alphaExamLayout', 'alphaTargetFile', 'alphaOptionTexts',
  'alphaReferenceFits', 'alphaMergeReferences', 'alphaExamWrite',
  'appendAlphaSource', 'safeReportText', 'alphaExamRoute', 'alphaProgramEditor', 'alphaIdentity', 'alphaClaimReview',
  'readAlphaQuestion', 'alphaShortAnswer', 'alphaShortEditor', 'alphaShortRecord', 'alphaResumeShort', 'answerText']
  .map(name => {
    const start = source.indexOf('  function ' + name + '(');
    assert.ok(start >= 0, name);
    return source.slice(start, source.indexOf('\n  }', start) + 4);
  }).join('\n');

test('整数样例只修正单一整型变量的固定说明，不改带单位、混合或多个输出', () => {
  const { ctx } = scenario();
  const sample = '### 输入示例\n12\n### 输出示例\n3';
  const prompt = 'Scanner s = new Scanner(System.in);\nSystem.out.println("请输入整数：");\nint n = s.nextInt();';
  assert.equal(ctx.alphaIntegerOutput(prompt, sample), prompt.replace('System.out.println("请输入整数：");\n', ''));
  assert.equal(ctx.alphaIntegerOutput(prompt, sample + '请输入'), prompt);
  const code = 'int n = 3; System.out.println(n + "个单位");';
  assert.equal(ctx.alphaIntegerOutput(code, sample), 'int n = 3; System.out.println(n);');
  assert.equal(ctx.alphaIntegerOutput('long x = 2; System.out.print("合计：" + x);', '样例输出：-2'), 'long x = 2; System.out.print(x);');
  for (const stem of ['', sample + '个单位', sample + '\n4', sample + '\n输入示例\n4\n输出示例\n1个单位']) {
    assert.equal(ctx.alphaIntegerOutput(code, stem), code);
  }
  for (const other of [code + ' System.out.print(n);', '//' + code, code.replace('int', 'String'), code.replace('n +', 'n*2 +')]) {
    assert.equal(ctx.alphaIntegerOutput(other, sample), other);
  }
});

function scenario() {
  const clicks = [];
  const selected = { textContent: '1' };
  const button = { textContent: '提交 ', click: () => clicks.push('提交') };
  const item = { number: '1', root: { contains: el => el === button } };
  const run = {
    item, path: '/task', dialog: { querySelector: () => selected },
    skipped: new Set(), deferred: new Set(), drafts: new Map(), occupied: new Map(), peerPassed: new Set(), checked: new Set(), count: 5,
  };
  const ctx = {
    Date: { now: () => ctx.time }, time: 10000, requestSession: 'page1',
    alphaDelayUntil: until => { ctx.alphaWaitUntil = Math.max(ctx.alphaWaitUntil, until); },
    URLSearchParams, location: { pathname: run.path, reload: () => clicks.push('刷新') }, alphaRun: run, alphaWaitUntil: 0,
    ALPHA_RESUME: 'resume', sessionStorage: {
      setItem(k, v) { this[k] = v; }, getItem(k) { return this[k]; }, removeItem(k) { delete this[k]; },
    },
    MAX_ANSWER_REQUESTS: 3, alphaPeers: { postMessage() {} }, GM_info: { script: { version: 'test' } },
    GM_setValue: (name, value) => { ctx[name] = value; }, GM_getValue: (name, fallback) => ctx[name] ?? fallback,
    secretMd5: text => createHash('md5').update(text).digest('hex'),
    autoSubmitEnabled: () => ctx.auto, auto: true, usable: el => !el.disabled,
    alphaSubmitTurn: () => true, trace() {}, scheduleInspection() {}, alphaStatus() {}, alphaWaiting() {},
  };
  runInNewContext(routines, ctx);
  const submit = () => ctx.alphaSubmit(run, item, button, '');
  return { ctx, item, button, selected, clicks, run, submit };
}

test('单题卷按题目标识关联参考，原样比较空白，区分空分数、零分与正分', () => {
  const { ctx } = scenario();
  const records = ['  第一行\n', 'A\nB', 'C '].map((text, i) => ({
    resId: 'r' + i, type: 'short-answer', question: '题' + i,
    score: [null, '0.0', 2][i], isJudge: i !== 0, isArtificialScore: !i,
    examineeAnswers: [{ answer: JSON.stringify({ text }) }],
  }));
  const refs = ['  第一行\n', 'A\r\nB', 'C'].map((answer, i) => ({ _id: 'r' + i, answer: { answer } }));
  const { items, rows } = ctx.alphaMockPaper({ data: { examinee: { name: 'private' }, examQuestions: [
    { examineeSectionQuestion: records, correctAnswers: refs.reverse() },
  ] } });
  assert.match(rows[0], /逐字相同.*分数为空.*未标记已判.*人工评分标记/);
  assert.match(rows[1], /仅换行不同.*0.0 分/);
  assert.match(rows[2], /内容不同.*2 分/);
  items[0].token = 'private';
  const bank = ctx.alphaMockBank(items);
  assert.equal(bank[0].answer, '  第一行\n');
  assert.doesNotMatch(JSON.stringify(bank), /token|private|examinee|resId/);
  assert.equal(ctx.alphaMockBank([...items, { ...items[0], answer: '不同' }]).length, 2);
});

test('错题使用正式参考正文重新定位，不依赖旧选项编号、原作答或 isCorrect 标志', () => {
  const { ctx } = scenario();
  const stem = '哪个单词表示蓝色？';
  const q = { question: stem, type: 'single-choice', resId: 'r',
    examineeOptions: [{ title: 'red', isChoose: true, isCorrect: false }, { title: 'blue', isCorrect: false }] };
  const { items } = ctx.alphaMockPaper({ examQuestions: [{ examineeSectionQuestion: [q],
    correctAnswers: [{ _id: 'r', answer: { content: 'blue\t' } }] }] });
  ctx.MOCK_KEY = 'refs';
  ctx.refs = ctx.alphaMockBank(items);
  const match = (options, type = 'radio') => ctx.alphaMockMatch({ type, images: [], choices: true,
    data: { stem, options: options.map(text => ({ text })) } })?.ids.join();
  assert.equal(match(['blue', 'red']), '1');
  assert.equal(match(['red', 'blue']), '2');
  assert.equal(match(['blue', 'white']), undefined);
  assert.equal(match(['blue', 'blue']), undefined);
  assert.equal(match(['blue', 'red'], 'checkbox'), undefined);
  ctx.refs = ctx.alphaMockBank([{ type: 'checkbox', stem, options: ['red', 'blue', 'green'], answers: ['blue', 'green'] }]);
  assert.equal(match(['green', 'red', 'blue'], 'checkbox'), '1,3');
});

test('多类模板逐层识别成员和方法插入点，同一段的连续注释只算一次', () => {
  const { ctx } = scenario();
  const code = [
    'interface Task { int run(); }', 'class Worker implements Task {', '    // TODO: 实现 run', '}',
    'public class Start {', '    public static void main(String[] args) {', '        // 创建对象',
    '        // 输出结果', '    }', '}',
  ].join('\n');
  const file = ctx.alphaJavaName(code) + '.java';
  assert.equal(file, 'Start.java');
  const plan = ctx.alphaExamLayout(code, file, '实现接口');
  const data = ctx.alphaProgramData({ code, file, sections: plan.sections }, '实现接口', plan);
  assert.equal(data.scopes.join(), 'class,method');
  assert.equal(ctx.alphaJavaIssue(data, ['public int run(){return 7;}', 'System.out.println(new Worker().run());']), '');
  assert.ok(ctx.alphaJavaIssue(data, ['return 7;', 'int run(){return 7;}']));
  assert.equal(ctx.alphaExamLayout(code.replace('实现 run', '实现 run\n public int run(){return 1;}')
    .replace('输出结果', '输出结果\n System.out.println(1);'), file, ''), null);
});

test('相同题目必须匹配 Java 文件及初始模板，不改已有内容，不猜多文件目标', () => {
  const { ctx } = scenario();
  const entry = { type: 'program', file: 'Entry.java', stem: '输出 "1"', starter: 'class Entry {}', answer: 'class Entry {int n;}' };
  ctx.MOCK_KEY = 'refs';
  ctx.refs = ctx.alphaMockBank([entry]);
  const q = { type: 'program', images: [], data: { file: entry.file, stem: '输出 “1”' }, value: entry.starter };
  assert.equal(ctx.alphaMockMatch(q).answer, entry.answer);
  for (const change of [{ value: 'class Entry {int x;}' }, { images: [1] }, { data: { ...q.data, file: 'Other.java' } },
    { data: { ...q.data, stem: '输出 “2”' } }]) assert.equal(ctx.alphaMockMatch({ ...q, ...change }), undefined);
  assert.equal(ctx.alphaTargetFile(['EntryTest.java', 'Entry.java'], '完成Entry类'), entry.file);
  assert.equal(ctx.alphaTargetFile(['Entry.java', 'Other.java'], '补全代码'), null);
});

test('保留已有语句，子类构造器只在输出前插入一次父类调用', () => {
  const { ctx } = scenario();
  let code = ['class Base { Base(int n) {} }', 'public class Child extends Base {', '    Child(int n) {',
    '        // 调用父类构造器', '        System.out.println(n);', '    }', '}'].join('\n');
  const file = 'Child.java';
  const layout = ctx.alphaExamLayout(code, file, '');
  const data = ctx.alphaProgramData({ code, file, sections: layout.sections }, '', layout);
  assert.equal(data.slotRoles.join(), 'super');
  assert.ok(ctx.alphaJavaIssue(data, ['System.out.println(n);']));
  assert.equal(ctx.alphaJavaIssue(data, ['super(n);']), '');
  const editor = { getValue: () => code, operation: f => f(), posFromIndex: i => i,
    replaceRange: (s, a, b) => { code = code.slice(0,a) + s + code.slice(b); } };
  const expected = code.replace('// 调用父类构造器', 'super(n);');
  assert.equal(ctx.alphaExamWrite({ layout, answer: ['super(n);'] }, { type: 'program', editor, value: code }), expected);
  assert.equal(ctx.alphaExamLayout(expected, file, ''), null);
});

test('同一模板可补类成员和入口调用，遗漏方法时要求重新生成', () => {
  const { ctx } = scenario();
  const code = ['public class Item {','    int x;', '    // 定义构造方法', '', '    // 定义 display 方法',
    '    public static void main(String[] args) {', '        // 创建对象并调用方法', '    }', '}'].join('\n');
  const file = 'Item.java';
  const layout = ctx.alphaExamLayout(code, file, '');
  const data = ctx.alphaProgramData({ code, file, sections: layout.sections }, '', layout);
  assert.equal(data.scopes.join(), 'class,method');
  const call = 'new Item(5).display();';
  assert.match(ctx.alphaJavaIssue(data, ['Item(int v){x=v;}', call]), /display/);
  const body = 'Item(int v){x=v;} void display(){System.out.println(x);}';
  assert.equal(ctx.alphaJavaIssue(data, [body, call]), '');
  const answer = code.replace(/\/\/ 定义构造方法[\s\S]*?display 方法/, body).replace('// 创建对象并调用方法', call);
  assert.equal(ctx.alphaReferenceFits({value: code,data:{file,stem:''}}, answer), true);
  assert.equal(ctx.alphaReferenceFits({value: code.replace('int x;', 'int y;'),data:{file,stem:''}}, answer), false);
});

test('跨类补全静态方法及输出，拒绝缺方法、错调用和额外提示', () => {
  const { ctx } = scenario();
  const file = 'Entry.java';
  const code = ['class Calc {', '    // 请在此处添加静态方法 twice', '}', 'public class Entry {',
    '    public static void main(String[] args) {', '        int n = 6;',
    '        // 调用 Calc.twice 并输出', '    }', '}'].join('\n');
  const stem = '输出格式：一个整数。';
  const layout = ctx.alphaExamLayout(code, file, stem);
  const data = ctx.alphaProgramData({ code, file, sections: layout.sections }, stem, layout);
  assert.equal(data.scopes.join(), 'class,method');
  assert.equal(data.slotRoles.join(), 'members:static twice,call-print:Calc.twice');
  const method = 'static int twice(int n) { return n * 2; }';
  const print = 'System.out.println(Calc.twice(n));';
  assert.equal(ctx.alphaJavaIssue(data, [method, print]), '');
  assert.match(ctx.alphaJavaIssue(data, [method.replace('static ', ''), print]), /static/);
  assert.match(ctx.alphaJavaIssue(data, [method.replace('twice', 'triple'), print]), /twice/);
  for (const bad of ['Calc.twice(n);', 'System.out.println(n); // Calc.twice(n)',
    'System.out.println("Calc.twice(n)");', 'System.out.println("结果为" + Calc.twice(n));']) {
    assert.ok(ctx.alphaJavaIssue(data, [method, bad]), bad);
  }
  const partial = code.replace('添加静态方法 twice', '添加静态方法 twice\n    ' + method);
  const rest = ctx.alphaExamLayout(partial, file, stem);
  assert.equal(rest.sections.length, 1);
  assert.equal(rest.sections[0].role, 'call-print:Calc.twice');
  assert.equal(ctx.alphaExamLayout(partial.replace('并输出', '并输出\n        ' + print), file, stem), null);
});

test('同名抽象声明与具体实现分别检查，方法体不能只给注释', () => {
  const { ctx } = scenario();
  const file = 'Child.java';
  const code = ['abstract class Base {', '    // 声明抽象方法 read', '}',
    'public class Child extends Base {', '    // TODO: 实现 read 方法', '}'].join('\n');
  const layout = ctx.alphaExamLayout(code, file, '');
  const data = ctx.alphaProgramData({ code, file, sections: layout.sections }, '', layout);
  const declaration = 'abstract int read();';
  const body = '@Override int read(){return 1;}';
  assert.equal(ctx.alphaJavaIssue(data, [declaration, body]), '');
  assert.ok(ctx.alphaJavaIssue(data, [declaration, declaration]));
  assert.ok(ctx.alphaJavaIssue(data, [declaration, '// 实现 read 方法']));
});

test('合并相同题干和文件名下的不同模板，精确匹配优先于页面推断', () => {
  const { ctx } = scenario();
  ctx.MOCK_KEY = 'refs';
  const file = 'Entry.java', stem = '输出值';
  const starter = 'public class Entry {\n    static int value() {\n        // TODO\n    }\n}';
  const base = { type: 'program', file, stem, starter, answer: starter.replace('// TODO', 'return 1;') };
  const alternate = { ...base, starter: starter.replace('value()', 'value(int x)'), answer: base.answer.replace('value()', 'value(int x)') };
  const page = { ...base, starter: null, answer: base.answer.replace('1;', '2;') };
  assert.equal(ctx.alphaMergeReferences([page, base, alternate]), 3);
  assert.equal(ctx.alphaMergeReferences([{ ...base, starter: starter.replace(/\n/g, '\r\n') }]), 0);
  for (const entry of [base, alternate]) {
    const q = { type: 'program', value: entry.starter, data: { stem, file }, images: [] };
    assert.equal(ctx.alphaMockMatch(q).answer, entry.answer);
    assert.equal(ctx.alphaMockMatch({ ...q, value: entry.answer }), undefined);
  }
});

test('跨类重写方法、空 setter 和 main 中读取输入必须分开填写，已完成部分不重复写', () => {
  const { ctx } = scenario();
  const file = 'Demo.java';
  const code = ['class Item {', '    private int size;', '    public void setSize(int size) {',
    '        // 使用 this 赋值', '    }', '    // 重写 toString 方法', '}', 'public class Demo {',
    '    public static void main(String[] args) {', '        java.util.Scanner in = new java.util.Scanner(System.in);',
    '        // 读取输入并输出结果', '    }', '}'].join('\n');
  const layout = ctx.alphaExamLayout(code, file, '');
  const data = ctx.alphaProgramData({ code, file, sections: layout.sections }, '', layout);
  assert.equal(data.slotRoles.join(), 'assign:size,members:toString,read:in');
  const method = '@Override public String toString() { return String.valueOf(size); }';
  const call = 'Item obj = new Item(); obj.setSize(in.nextInt()); System.out.println(obj);';
  const put = 'this.size = size;';
  assert.equal(ctx.alphaJavaIssue(data, [put, method, call]), '');
  assert.match(ctx.alphaJavaIssue(data, ['size = size;', method, call]), /this\.size/);
  assert.match(ctx.alphaJavaIssue(data, [put, method, 'System.out.println(2);']), /读取输入/);
  const partial = code.replace('// 使用 this 赋值', put).replace('// 重写 toString 方法', method);
  assert.equal(ctx.alphaExamLayout(partial, file, '').sections.length, 1);
  const full = partial.replace('// 读取输入并输出结果', call);
  assert.equal(ctx.alphaExamLayout(full, file, ''), null);
  assert.ok(ctx.alphaReferenceFits({ value: code, data: { file, stem: '' } }, full));
});

test('入口和内部类分别填写，不能将外层类放入内部类位置', () => {
  const { ctx } = scenario();
  const code = 'public class Demo {\n  public static void main(String[] args) {\n    // 在此编写代码\n  }\n}\nclass Box {\n  // 定义成员内部类 Worker\n}';
  const file = 'Demo.java';
  const layout = ctx.alphaExamLayout(code, file, '');
  const data = ctx.alphaProgramData({ code, file, sections: layout.sections }, '', layout);
  assert.equal(data.slotRoles.join(), ',inner:Worker');
  const call = 'new Box().new Worker().work();';
  const nested = 'class Worker { void work() { System.out.println(1); } }';
  assert.equal(ctx.alphaJavaIssue(data, [call, nested]), '');
  assert.ok(ctx.alphaJavaIssue(data, [call, nested.replace('Worker', 'Box')]));
  assert.equal(ctx.alphaExamLayout(code.replace('// 在此编写代码', call).replace('// 定义成员内部类 Worker', nested), file, ''), null);
});

test('识别 Scanner 后空白或固定输出前的缺口，保留已有逻辑', () => {
  const { ctx } = scenario();
  const code = 'public class Entry {\n public static void main(String[] a) {\n  Scanner sc = new Scanner(System.in);\n\n\n }\n}';
  const fixed = code.replace('\n\n\n', '\n  //请在此处开始编写你的代码\n\n  System.out.println(x);\n');
  for (const src of [code, fixed]) {
    const gap = ctx.alphaExamLayout(src, 'Entry.java', '输入一个整数').sections[0];
    assert.equal(gap.from, gap.to);
    assert.ok(gap.from > src.indexOf('System.in'));
    if (src === fixed) assert.ok(gap.from < src.indexOf('System.out'));
  }
  assert.equal(ctx.alphaExamLayout(fixed.replace('\n\n', '\n  int x = 3;\n'), 'Entry.java', '输入一个整数'), null);
});

test('课堂作业多处补全后，刷新复核仍保留两处的填写要求', () => {
  const { ctx, run, item } = scenario();
  const file = 'Box.java', stem = '调用静态方法';
  let code = ['public class Box {', '    // 请在此处定义 inc 方法', '    public static void main(String[] args) {',
    '        int n = 5;', '        // 请调用 inc 方法并输出结果', '    }', '}'].join('\n');
  const layout = ctx.alphaExamLayout(code, file, stem, true);
  const editor = { getValue: () => code, operation: f => f(), posFromIndex: i => i,
    replaceRange: (v, a, b) => { code = code.slice(0,a) + v + code.slice(b); } };
  const doc = { file, code, editor, sections: layout.sections };
  const data = ctx.alphaProgramData(doc, stem, layout);
  const values = ['static int inc(int n) {return n + 1;}', 'System.out.println(inc(n));'];
  item.expected = ctx.alphaWriteProgram(doc, values);
  item.program = { data, sections: doc.sections };
  ctx.alphaRememberEdit(run, item);
  const restored = ctx.alphaRestoreEdit(run, item, { code, file }, stem);
  const retry = ctx.alphaProgramData({ code, file, sections: restored.sections }, stem, restored, true);
  assert.equal(retry.slotRoles.join(), 'members:static inc,call-print:inc');
  assert.match(ctx.alphaJavaIssue(retry, [values[0], 'System.out.println(n);']), /inc/);
  assert.equal(ctx.alphaExamLayout(code, file, stem), null);
});

test('合并多次成绩不丢失旧题，三个连字符的显示差异不影响唯一选项', () => {
  const { ctx } = scenario();
  ctx.MOCK_KEY = 'refs';
  const stem = '选择标签';
  const e = {type:'radio',stem,options:['key---1','key---2'],answers:['key---2']};
  assert.equal(ctx.alphaMergeReferences([e]), 1);
  assert.equal(ctx.alphaMergeReferences([e,{type:'short',stem:'描述',answer:'内容'}]), 1);
  assert.equal(ctx.refs.length, 2);
  const pick = texts => ctx.alphaMockMatch({type:'radio',choices:true,images:[],data:{stem,options:texts.map(text=>({text}))}});
  assert.equal(pick(['key—2','key—1']).ids.join(), '1');
  assert.equal(pick(['key—2','key---2']), undefined);
});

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
  assert.equal(ctx.alphaSubmitWindow.until, 25000);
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

test('normal countdown advances in place, a stuck counter may refresh only once', () => {
  const { ctx, run, item, clicks } = scenario();
  const buttons = nav(clicks, ['1', '2']);
  item.pending = {};
  item.seconds = 15;
  ctx.alphaAdvance(run, buttons, 0);
  assert.deepEqual(clicks, ['3']);
  item.countdownEnd = ctx.time + 15000;
  ctx.time += 19999;
  assert.equal(ctx.refreshAlphaNext(run, '3'), false);
  ctx.time++;
  assert.equal(ctx.refreshAlphaNext(run, '3'), true);
  assert.equal(ctx.refreshAlphaNext(run, '3'), false);
  const saved = ctx.takeAlphaResume(run.path);
  assert.equal(saved.number, '3');
  assert.equal(saved.refreshDisabled, true);
  assert.deepEqual(clicks, ['3', '刷新']);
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
    item.countdownEnd = ctx.time - 5000;
    assert.equal(ctx.refreshAlphaNext(run, '2'), true);
    if (change === 'manual') ctx.auto = false;
    if (change === 'time') ctx.time += 90001;
    const path = change === 'path' ? '/other' : run.path;
    assert.equal(ctx.takeAlphaResume(path), undefined);
    assert.equal(ctx.sessionStorage.resume, undefined);
  }
});

test('a fresh choice button on the same tab cannot bypass the previous observed timer', () => {
  const { ctx, item, run, submit, clicks } = scenario();
  ctx.alphaShareWait(15);
  ctx.alphaPeers = null;
  run.submitUntil = 0; // 模拟刷新后新按钮已开放，仅剩跨页面记录
  ctx.time += 1000;
  submit();
  ctx.time += 13999;
  submit();
  assert.deepEqual(clicks, []);
  ctx.time++;
  submit();
  assert.deepEqual(clicks, ['提交']);
  assert.ok(item.pending);
});

test('server warning of 14 seconds takes precedence over a shorter button countdown', () => {
  const { ctx, item, button, submit, clicks } = scenario();
  submit();
  button.textContent = '提交 (7s)';
  ctx.alphaRateRejected(item, button, '提交过于频繁或上一条提交仍在处理中，请稍后再提交（请14秒后重试）');
  button.textContent = '提交';
  ctx.time += 7000;
  submit();
  assert.deepEqual(clicks, ['提交']);
  ctx.time += 7000;
  submit();
  assert.deepEqual(clicks, ['提交', '提交']);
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
  ctx.refreshAlphaNext(run, '2', true);
  const saved = ctx.takeAlphaResume(run.path);
  assert.equal(saved.waitUntil, ctx.time + 15000);
  run.submitUntil = saved.waitUntil;
  ctx.alphaSubmitWindow = null;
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

test('class-level instructions select a member gap before a debug main, not the empty method', () => {
  const { ctx } = scenario();
  const head = 'public class Ledger {\n    //请在此处开始编写你的代码\n';
  const main = '    public static void main(String[] args) {\n    }\n}';
  const source = head + main;
  const member = ctx.alphaProgramLayout(source, 'Ledger.java');
  assert.equal(member.mode, 'classBody');
  assert.equal(member.sections[0].from, head.length);
  assert.equal(ctx.alphaJavaScope(source, member.sections[0]), 'class');
  const plain = 'public class Ledger {\n' + main;
  assert.equal(ctx.alphaProgramLayout(plain, 'Ledger.java', '完成 Ledger 的构造函数和属性').mode, 'classBody');
  assert.equal(ctx.alphaProgramLayout(plain, 'Ledger.java', '输出格式：一个整数').mode, 'methods');
  const field = plain.replace('    public static', '    private int n;\n    public static');
  const tail = field.slice(0, -1) + '    // TODO\n}';
  assert.equal(ctx.alphaProgramLayout(tail, 'Ledger.java').sections[0].from, tail.lastIndexOf('}'));
  assert.equal(ctx.alphaProgramLayout(field, 'Ledger.java', '输入格式：一个整数').mode, 'methods');
  const annotated = source.replace('    }', '        // TODO\n    }');
  const body = ctx.alphaProgramLayout(annotated, 'Ledger.java');
  assert.equal(ctx.alphaJavaScope(annotated, body.sections[0]), 'method');
  const marked = source.replace('    }', '        // begin\n        // end\n    }');
  const markedPlan = ctx.alphaProgramLayout(marked, 'Ledger.java');
  assert.equal(markedPlan.mode, 'blocks');
  assert.equal(ctx.alphaJavaScope(marked, markedPlan.sections[0]), 'method');
  assert.equal(ctx.alphaProgramLayout(head + '    public int id() { return 0; }\n' + main, 'Ledger.java'), null);
});

test('Java slot validation keeps control flow, strings, loops and anonymous classes distinct from members', () => {
  const { ctx } = scenario();
  const issue = (scope, code) => ctx.alphaJavaIssue({
    file: 'Ledger.java', mode: scope === 'class' ? 'classBody' : 'methods', scopes: [scope],
  }, [code]);
  for (const method of ['if (a) {} else if (b) { for (int i=0;i<2;i++) {} } else {}',
    'String s="public int id; }"; /* { */ System.out.print(s);',
    'Runnable r = new Runnable(){ public void run(){} };', 'try { f(); } catch (Exception e) {}']) {
    assert.equal(issue('method', method), '', method);
  }
  for (const bad of ['public int id;', 'Ledger(int id) {}', 'String label() { return ""; }', 'return 1; }']) {
    assert.ok(issue('method', bad), bad);
  }
  const members = 'private int n; public Ledger(int n){ this.n=n; } public int id(){ return n; }';
  assert.equal(issue('class', members), '');
  for (const bad of ['public class Ledger {}', 'public static void main(String[] args){}',
    'public int n', 'if (ok) {}', 'public void outer(){ ' + members + ' }']) assert.ok(issue('class', bad), bad);
});

test('only a confirmed failed, unambiguous misplaced class body is moved once, preserving every declaration', () => {
  const { ctx } = scenario();
  const main = '    public static void main(String[] args) {';
  const prefix = 'public class Ledger {\n    // TODO\n';
  const members = '\n    public int n;\n    public Ledger(int n) { this.n=n; }\n' +
    '    public String label() { /* } */ return "{" + n; }\n';
  const source = prefix + main + members + '}\n}';
  const plan = ctx.alphaProgramLayout(source, 'Ledger.java', '', true);
  assert.ok(plan?.repair);
  assert.equal(ctx.alphaProgramLayout(source, 'Ledger.java'), null);
  for (const variant of [source.replace('// TODO', '// debug'), source.replace('Ledger(int', 'Other(int'),
    source.replace('public int n;', 'int x=1; public int n;'), source.replace('public int n;', 'System.out.print(4);')]) {
    assert.ok(!ctx.alphaProgramLayout(variant, 'Ledger.java', '', true)?.repair);
  }
  let current = source + ' ', writes = 0;
  const editor = { getValue: () => current, getOption: () => false, operation: fn => fn(), posFromIndex: n => n,
    replaceRange(text, from, to) { writes++; current = current.slice(0, from) + text + current.slice(to); } };
  const doc = { code: source, editor, sections: plan.sections };
  assert.equal(ctx.alphaApplyRepair(doc, plan), false);
  assert.equal(writes, 0);
  current = source;
  assert.ok(ctx.alphaApplyRepair(doc, plan));
  assert.equal(writes, 1);
  assert.equal(current, prefix + members + main + '}\n}');
  assert.equal(doc.code, current);
  assert.equal(ctx.alphaProgramLayout(current, 'Ledger.java', '', true), null);
  const retry = ctx.alphaWriteProgram(doc, ['public int id() { return 42; }']);
  assert.ok(retry.includes(main + '}\n}') && !retry.includes('this.n='));
});

test('a comment after Scanner input marks a gap, existing logic and resources are retained', () => {
  const { ctx } = scenario();
  const prefix = 'import java.util.Scanner;\npublic class Program {\n  public static void main(String[] args) {\n' +
    '    Scanner scanner = new Scanner(System.in);\n    int code = scanner.nextInt();\n';
  const suffix = '    scanner.close();\n  }\n}';
  for (const note of ['// 请在此处使用 switch 语句完成逻辑', '// TODO: add logic', '/* 请补全代码 */', '// write your code here']) {
    const code = prefix + '    ' + note + '\n' + suffix;
    const layout = ctx.alphaProgramLayout(code, 'Program.java');
    assert.equal(layout?.mode, 'slots');
    assert.equal(layout.sections.length, 1);
    const at = layout.sections[0].from;
    assert.equal(code.slice(at), suffix);
    assert.equal(ctx.alphaProgramLayout(code.slice(0, at) + 'System.out.println(code);\n' + suffix, 'Program.java'), null);
  }
  assert.equal(ctx.alphaProgramLayout(prefix + '    String s="// TODO";\n' + suffix, 'Program.java'), null);
  assert.equal(ctx.alphaProgramLayout(prefix + '    // 输入已读取\n' + suffix, 'Program.java'), null);
});

test('input-only Java main is recognized by structure despite a new comment or no comment', () => {
  const { ctx } = scenario();
  const head = 'import java.util.Scanner;\n\npublic class Program {\n    public static void main(String[] args) {\n' +
    '        Scanner sc = new Scanner(System.in);\n        int score = sc.nextInt();\n';
  const end = '    }\n}';
  const sample = head + '        // 请使用嵌套选择语句输出结果\n        \n' + end;
  assert.equal(sample.length, 215);
  assert.equal(ctx.alphaProgramLayout(sample, 'Program.java')?.mode, 'slots');
  for (const [body, tail] of [
    [head, end], [head + '        // 业务需求见题面\n', end],
    [head.replace('score = sc.nextInt()', 'x = sc.nextInt(), y = sc.nextInt()'), '        sc.close();\n' + end],
    [head.replace('Scanner sc', 'Scanner reader').replace('int score = sc.nextInt()', 'String word = reader.nextLine()'), end],
  ]) {
    const source = body + tail;
    const layout = ctx.alphaProgramLayout(source, 'Program.java', '输出格式：按题意输出');
    assert.equal(layout?.mode, 'slots');
    assert.equal(layout.sections.length, 1);
    assert.equal(layout.sections[0].from, body.length);
    assert.equal(layout.sections[0].to, body.length);
  }
  for (const change of ['System.out.println(score);', 'if (score > 0) score--;', 'int next = score + 1;',
    'int n = other.nextInt();', 'score = sc.nextInt();', 'String s = "sc.nextInt();";']) {
    assert.equal(ctx.alphaProgramLayout(head + change + '\n\n' + end, 'Program.java', '输出格式：等级'), null, change);
  }
  assert.equal(ctx.alphaProgramLayout(head.replace('main(', 'helper(') + '\n' + end, 'Program.java', '输出格式：等级'), null);
});

test('an unsubmitted draft is reused only for the original template or its exact fill', () => {
  const { ctx, run, item } = scenario();
  const draft = { stem: 'task', file: 'Example.java', before: 'template', after: 'filled' };
  const read = (code, stem = draft.stem, file = draft.file, unanswered = true) =>
    ctx.alphaPreparedDraft(run, item, { file, code }, stem, { classList: { contains: () => unanswered } });
  run.drafts.set(item.number, draft);
  assert.equal(read('template'), draft);
  assert.equal(read('filled'), draft);
  assert.equal(read(''), undefined);
  assert.equal(run.drafts.get(item.number), draft);
  for (const args of [['edited'], ['template', 'new task'], ['template', 'task', 'Other.java'], ['filled', 'task', 'Example.java', false]]) {
    item.manual = false;
    run.drafts.set(item.number, draft);
    assert.equal(read(...args), undefined);
    assert.equal(item.manual, args[0] === 'edited');
    assert.equal(run.drafts.size, 0);
  }
  run.drafts.set(item.number, draft);
  ctx.auto = false;
  assert.equal(read('filled'), undefined);
});

test('a retry after reload requires the identical file, code, task, number and statement', () => {
  const { ctx, run, item } = scenario();
  const data = { stem: 'private instruction', file: 'Test.java', mode: 'methods' };
  const doc = { file: data.file, code: 'class Test { int get(){return 1;} }' };
  item.expected = doc.code;
  item.attempts = 1;
  const from = doc.code.indexOf('return');
  item.program = { data, sections: [{ from, to: from + 9 }] };
  ctx.alphaRememberEdit(run, item);
  const saved = ctx.alphaRestoreEdit(run, item, doc, data.stem);
  assert.equal(saved.sections[0].from, from);
  assert.doesNotMatch(JSON.stringify(ctx.alphaProgramEdits), /private instruction|Test\.java|return 1/);
  assert.equal(ctx.alphaRestoreEdit(run, item, { ...doc, code: doc.code + ' ' }, data.stem), undefined);
  assert.equal(ctx.alphaRestoreEdit(run, item, { ...doc, file: 'Other.java' }, data.stem), undefined);
  assert.equal(ctx.alphaRestoreEdit(run, item, doc, 'other question'), undefined);
  assert.equal(ctx.alphaRestoreEdit({ path: '/another' }, item, doc, data.stem), undefined);
  assert.equal(ctx.alphaRestoreEdit(run, { number: '2' }, doc, data.stem), undefined);
  ctx.time += 86400000;
  assert.equal(ctx.alphaRestoreEdit(run, item, doc, data.stem), undefined);
});

test('the task number determines which title is valid even when other titles repeat', () => {
  const { ctx } = scenario();
  const rows = ['Parity', 'Sign', 'Parity'].map((textContent, i) => ({
    textContent, previousElementSibling: { textContent: (i + 1) + '. ' },
  }));
  const root = { querySelector: () => ({ textContent: ' Parity ' }),
    ownerDocument: { querySelectorAll: () => [{ querySelectorAll: () => rows }] } };
  assert.equal(ctx.alphaIdentity(root, '1').matches, true);
  assert.equal(ctx.alphaIdentity(root, '2').matches, false);
  assert.equal(ctx.alphaIdentity(root, '3').matches, true);
  assert.equal(ctx.alphaIdentity(root, '4').matches, null);
});

test('an unchanged failed edit at the old limit gets at most one review per upgrade', () => {
  const { ctx } = scenario();
  ctx.alphaProgramEdits = [{ id: 'legacy', at: ctx.time, attempts: 3 }, { id: 'partial', at: ctx.time, attempts: 2 },
    { id: 'expired', at: ctx.time - 86400000, attempts: 3 }];
  for (const id of ['unknown', 'partial', 'expired']) assert.equal(ctx.alphaClaimReview(id), false);
  assert.equal(ctx.alphaClaimReview('legacy'), true);
  assert.equal(ctx.alphaClaimReview('legacy'), false);
  assert.equal(ctx.alphaProgramEdits[0].version, ctx.GM_info.script.version);
});

function shortScenario() {
  const state = scenario();
  const { ctx, item, run, button } = state;
  const area = { text: '', writes: 0, feedback: '', failed: false, requests: 0 };
  const editor = {
    getValue: () => area.text, getOption: () => false, posFromIndex: n => n,
    replaceRange(text, start, end) { area.writes++; area.text = area.text.slice(0, start) + text + area.text.slice(end); },
  };
  const content = { textContent: 'Explain why.', querySelector: () => ({}) };
  Object.assign(item.root, {
    matches: selector => selector === '.exercise-short-answer',
    querySelectorAll: selector => selector.includes('.markdown-editor') ? [{ CodeMirror: editor }] : [],
    querySelector: selector => ({
      '.exercise-type-name': { innerText: '简答题' }, '.exercise-title': { innerText: 'A question' },
      '.exercise-content': content, '.check-result-status': { innerText: area.feedback }, '.controls button': button,
    })[selector],
  });
  ctx.visible = Boolean;
  ctx.secretElementText = node => ({ text: node.textContent });
  ctx.alphaStart = () => { area.requests++; };
  const question = ctx.readAlphaQuestion(item.root);
  const current = { classList: { contains: () => area.failed } };
  const tick = () => ctx.alphaShortAnswer(run, run.item, question, current);
  return { ...state, area, question, tick };
}

test('short answers use the Markdown document and check it again before a single submission', () => {
  const { area, question, tick, clicks, item } = shortScenario();
  assert.equal(question.type, 'short');
  assert.equal(question.data.stem, 'A question\nExplain why.');
  assert.equal(question.data.answerSlots[0], 1);
  tick();
  assert.equal(area.requests, 1);
  item.answer = ['Line one\nLine two'];
  tick();
  assert.equal(area.text, item.answer[0]);
  assert.equal(clicks.length, 0);
  tick();
  tick();
  assert.equal(clicks.length, 1);
  assert.equal(area.writes, 1);
  area.feedback = '检查中';
  tick();
  area.feedback = '作答错误';
  tick();
  assert.equal(area.requests, 2);
  assert.equal(item.lastCode[0], area.text);
  assert.equal(clicks.length, 1);
});

test('short answers preserve existing text, manual edits and an auto-submit switch changed after filling', () => {
  for (const when of ['before', 'during', 'after', 'off']) {
    const { area, item, ctx, tick, clicks } = shortScenario();
    if (when === 'before') area.text = 'mine';
    tick();
    if (when === 'during') area.text = 'mine';
    item.answer = ['generated'];
    tick();
    if (when === 'after') area.text = 'mine';
    if (when === 'off') ctx.auto = false;
    tick();
    assert.equal(area.text, when === 'off' ? 'generated' : 'mine');
    assert.equal(area.requests, when === 'before' ? 0 : 1);
    assert.equal(clicks.length, 0);
  }
});

function shortCooldown() {
  const test = shortScenario();
  const { item, run, ctx, tick, button, clicks } = test;
  tick();
  button.textContent = '提交 (7s)';
  item.answer = ['An answer\nwith multiple lines'];
  item.attempts = 1;
  tick();
  tick();
  assert.equal(clicks.length, 0);
  assert.equal(ctx.alphaShortEdits[0].state, 'ready');
  assert.doesNotMatch(JSON.stringify(ctx.alphaShortEdits), /An answer|multiple lines|Explain why/);
  const reopen = () => { run.item = { number: '1', root: item.root, attempts: 0 }; };
  return { ...test, reopen };
}

test('returning to the same short draft after a switch or reload honors cooldown and submits just once', () => {
  for (const mode of ['retained', 'empty', 'reload']) {
    const { ctx, run, clicks, area, button, reopen, tick } = shortCooldown();
    if (mode === 'reload') run.drafts.clear();
    if (mode === 'empty') area.text = '';
    reopen();
    tick();
    tick();
    tick();
    assert.equal(clicks.length, 0);
    button.textContent = '提交';
    tick();
    assert.equal(ctx.alphaShortEdits[0].state, 'pending');
    assert.equal(run.drafts.size, 0);
    reopen();
    tick();
    tick();
    assert.equal(area.requests, 1);
    assert.equal(area.writes, mode === 'empty' ? 2 : 1);
    assert.deepEqual(clicks, ['提交']);
  }
});

test('after a reload an initially blank editor may restore the exact draft without another request', () => {
  const { run, area, tick, reopen, clicks, button } = shortCooldown();
  const answer = area.text;
  run.drafts.clear();
  area.text = '';
  reopen();
  tick();
  assert.equal(area.requests, 1);
  area.text = answer;
  button.textContent = '提交';
  tick();
  tick();
  assert.equal(area.requests, 1);
  assert.equal(area.writes, 1);
  assert.equal(clicks.length, 1);
});

test('a short draft cannot authorize another question, task, manual edit, expired record or manual mode', () => {
  for (const mode of ['question', 'task', 'edited', 'off', 'expired', 'number']) {
    const { ctx, run, question, clicks, area, button, reopen, tick } = shortCooldown();
    reopen();
    if (mode === 'question') question.signature += '-different';
    if (mode === 'task') run.path = ctx.location.pathname = '/other';
    if (mode === 'edited') area.text += ' changed';
    if (mode === 'off') ctx.auto = false;
    if (mode === 'expired') ctx.time += 86400001;
    if (mode === 'number') run.item.number = '2';
    button.textContent = '提交';
    tick();
    ctx.time += 1200;
    tick();
    assert.equal(clicks.length, 0, mode);
    assert.equal(area.requests, 1);
    assert.equal(area.writes, 1);
    if (mode === 'off') assert.equal(run.item.issue, undefined);
    else assert.ok(run.reviewShort.has(run.item.number), mode);
  }
});

test('an unattributed prefill is left intact for the final review list, never sent to the model', () => {
  const { ctx, run, area, tick, clicks } = shortScenario();
  area.text = 'old answer';
  tick();
  ctx.time += 1200;
  tick();
  assert.ok(run.reviewShort.has('1'));
  assert.equal(area.requests, 0);
  assert.equal(area.writes, 0);
  assert.equal(clicks.length, 0);
  run.skipped.add('1');
  const card = { classList: { contains: () => false }, textContent: '1' };
  let status;
  ctx.alphaStatus = message => { status = message; };
  ctx.alphaAdvance(run, [card], 0);
  assert.match(status, /第 1 题保留了原简答/);
});

test('a rejected short submission can resume, while a pending submission with missing text cannot repeat', () => {
  const { ctx, run, clicks, area, button, reopen, tick } = shortCooldown();
  button.textContent = '提交';
  tick();
  area.feedback = '提交过于频繁，请等待 7 秒';
  tick();
  assert.equal(ctx.alphaShortEdits[0].state, 'ready');
  reopen();
  tick();
  tick();
  assert.equal(clicks.length, 1);
  ctx.time += 8000;
  tick();
  assert.equal(clicks.length, 2);
  area.text = '';
  reopen();
  tick();
  assert.match(run.item.issue, /不重复提交/);
  assert.equal(area.requests, 1);
});

test('export reads the full active document and masks credentials, even in read-only mode', () => {
  const { ctx } = scenario();
  const code = 'int n = 1;\n'.repeat(400) + 'String password = "secret with spaces";\n// sk-ABCDEFGH12345\n// final line';
  const wrapper = { CodeMirror: { getValue: () => code, getOption: () => true } };
  const tabs = ['Other.java', 'Program.java'].map((textContent, i) => ({ textContent, getAttribute: () => String(i === 1) }));
  const pane = { querySelectorAll: sel => sel.includes('role') ? tabs : [wrapper] };
  const root = { querySelector: () => pane, closest: () => ({ querySelector: () => ({ textContent: '4' }) }) };
  ctx.visible = () => true;
  ctx.document = { querySelectorAll: () => [root] };
  const elements = [];
  const snapshot = { createElement: tag => ({ tag, dataset: {} }), body: { append: el => elements.push(el) } };
  assert.match(ctx.alphaProgramEditor(root).issue, /多个源文件/);
  assert.match(ctx.appendAlphaSource(snapshot), /Program\.java/);
  assert.equal(elements[1].dataset.alphaSource, 'Program.java');
  assert.match(elements[1].textContent, /final line$/);
  assert.doesNotMatch(elements[1].textContent, /secret with spaces|sk-ABCDEFGH/);
  ctx.document.querySelectorAll = () => [];
  assert.equal(ctx.appendAlphaSource(snapshot), '');
  assert.equal(elements.length, 2);
});
