import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, readFile, realpath } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const require = createRequire(import.meta.url);
const repo = 'Qcunyu/chaoxing-speedrun';
const filename = 'chaoxing-speedrun.user.js';
const raw = 'https://raw.githubusercontent.com/' + repo + '/refs/heads/main/' + filename;
const site = 'https://scriptcat.org';
const id = 9309;
const scriptName = '学习通速通 · Chaoxing Any%';
const namespace = 'chaoxing-deepseek-study-helper';
const install = site + '/scripts/code/' + id + '/' + encodeURIComponent(scriptName) + '.user.js';
const update = install.replace(/\.user\.js$/, '.meta.js');
const apiPath = '/scripts/' + id;
const connectionTimeout = 15_000;
const verifyDelays = [0, 1_500, 3_000, 5_000, 7_500, 10_000];
const stableVersion = /^(?:0|[1-9]\d{0,7})(?:\.(?:0|[1-9]\d{0,7})){1,2}$/;

class ReleaseError extends Error {
  constructor(message, { status, code, transient = false } = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.transient = transient;
  }
}

function requestError(label, status, code) {
  const extra = Number.isSafeInteger(code) ? '，业务码 ' + code : '';
  const transient = status === 408 || status === 429 || status >= 500;
  return new ReleaseError(label + '返回 HTTP ' + status + extra, { status, code, transient });
}

function versionParts(version) {
  if (typeof version !== 'string' || !stableVersion.test(version)) {
    throw new ReleaseError('正式版本号应为两段或三段数字，例如 1.7.2。');
  }
  const [major, minor, patch = 0] = version.split('.').map(Number);
  return [major, minor, patch];
}

export function compareVersions(a, b) {
  const left = versionParts(a);
  const right = versionParts(b);
  return Math.sign(left[0] - right[0] || left[1] - right[1] || left[2] - right[2]);
}

export function readArtifact(bytes) {
  const code = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  const header = code.match(/^\uFEFF?\/\/[ \t]*==UserScript==[ \t]*\r?\n([\s\S]*?)\r?\n\/\/[ \t]*==\/UserScript==[ \t]*(?:\r?\n|$)/)?.[1];
  if (!header) throw new ReleaseError('文件缺少有效的用户脚本元数据。');
  const fields = new Map();
  for (const line of header.split(/\r?\n/)) {
    const match = /^\s*\/\/\s*@(name|namespace|version|updateURL|downloadURL)\s+(.+?)\s*$/.exec(line);
    if (!match) continue;
    const [, key, value] = match;
    if (fields.has(key)) throw new ReleaseError('用户脚本元数据重复声明 @' + key + '。');
    fields.set(key, value);
  }
  const version = fields.get('version');
  versionParts(version);
  if (fields.get('name') !== scriptName || fields.get('namespace') !== namespace) {
    throw new ReleaseError('脚本名称或命名空间与现有条目不同，请核对分发身份。');
  }
  return { version, code, updateURL: fields.get('updateURL'), downloadURL: fields.get('downloadURL'),
    sha: createHash('sha256').update(bytes).digest('hex') };
}

export function checkUpdateHeader(artifact, meta) {
  if (artifact.updateURL || artifact.downloadURL) {
    throw new ReleaseError('ScriptCat 会移除 @updateURL 和 @downloadURL，请使用配套的 .meta.js 文件。');
  }
  const end = '// ==/UserScript==';
  if (meta.version !== artifact.version || meta.code.trimEnd() !== artifact.code.slice(0, artifact.code.indexOf(end) + end.length)) {
    throw new ReleaseError('更新信息与完整脚本的文件头不一致，更新信息版本 ' + meta.version + '。');
  }
}

async function verifyUpdate(target, github = raw) {
  const [catMeta, gitMeta] = await Promise.all([update, github.replace(/\.user\.js$/, '.meta.js')]
    .map(url => readWithRetry(() => download(url, '油猴更新信息'))));
  checkUpdateHeader(target, catMeta);
  checkUpdateHeader(target, gitMeta);
  console.log('油猴更新信息 · 已通过 · ' + target.version + ' · 两端均与安装文件头一致');
}

export function destinationState(target, published, label) {
  const order = compareVersions(target.version, published.version);
  if (order < 0) throw new ReleaseError(label + '版本 ' + published.version + ' 高于目标 ' + target.version + '。');
  if (order > 0) return 'older';
  if (target.version !== published.version || target.sha !== published.sha) {
    throw new ReleaseError(label + '已有等价版本 ' + published.version + '，文件 SHA-256 与待发布文件不同。');
  }
  return 'equal';
}

function git(args, label) {
  try {
    return execFileSync('git', args, {
      cwd: root, stdio: ['ignore', 'pipe', 'pipe'], timeout: 60_000,
    });
  } catch {
    throw new ReleaseError(label + '失败。请检查 Git 状态、网络和现有 GitHub 授权。');
  }
}

function assertPublishCheckout(commit) {
  if (git(['branch', '--show-current'], '读取分支').toString().trim() !== 'main') {
    throw new ReleaseError('正式发布需要在本地 main 分支上执行。');
  }
  if (git(['rev-parse', 'refs/heads/main'], '读取 main 提交').toString().trim() !== commit) {
    throw new ReleaseError('本地 main 已变化，请重新核对本次版本。');
  }
  if (git(['status', '--porcelain'], '检查暂存区和工作区').length) {
    throw new ReleaseError('请先提交本次更新。发布工具以已提交的 main 内容为准。');
  }
  const urls = git(['remote', 'get-url', '--push', '--all', 'origin'], '检查推送远端')
    .toString().trim().split(/\r?\n/);
  const known = [
    'https://github.com/' + repo + '.git', 'https://github.com/' + repo,
    'git@github.com:' + repo + '.git', 'ssh://git@github.com/' + repo + '.git',
  ];
  if (urls.length !== 1 || !known.includes(urls[0])) {
    throw new ReleaseError('origin 的推送地址与项目仓库不符。');
  }
}

async function download(url, label) {
  let response;
  try {
    response = await fetch(url, {
      redirect: 'error', signal: AbortSignal.timeout(connectionTimeout),
      headers: { 'Cache-Control': 'no-cache' },
    });
  } catch {
    throw new ReleaseError(label + '连接失败或超时。', { transient: true });
  }
  if (!response.ok) throw requestError(label, response.status);
  try { return readArtifact(Buffer.from(await response.arrayBuffer())); }
  catch (error) {
    if (error instanceof ReleaseError) throw error;
    throw new ReleaseError(label + '未返回有效的 UTF-8 脚本。');
  }
}

async function readWithRetry(read) {
  for (let i = 0; ; i++) {
    try { return await read(); }
    catch (error) {
      if (!error.transient || i === 2) throw error;
      await wait((i + 1) * 1000);
    }
  }
}

export async function waitForArtifact(read, target, label, delays = verifyDelays) {
  for (const delay of delays) {
    if (delay) await wait(delay);
    let artifact;
    try { artifact = await read(); }
    catch (error) {
      if (!error.transient) throw error;
      continue;
    }
    if (destinationState(target, artifact, label) === 'equal') return true;
  }
  return false;
}

function scriptCatApi(context) {
  return async (path, data) => {
    const isWrite = data !== undefined;
    if (isWrite && path !== apiPath + '/code') throw new ReleaseError('发布接口与脚本编号不符。');
    const url = site + '/api/v2' + path;
    let response;
    try {
      response = await context.request.fetch(url, {
        method: isWrite ? 'PUT' : 'GET', data,
        headers: { Accept: 'application/json', Origin: site, 'Cache-Control': 'no-cache' },
        timeout: connectionTimeout, maxRedirects: 0, maxRetries: 0,
      });
    } catch {
      throw new ReleaseError('ScriptCat 接口连接失败或超时。', { transient: true });
    }
    try {
      const status = response.status();
      const body = await response.json().catch(() => null);
      if (!response.ok() || body?.code !== 0) {
        throw requestError('ScriptCat 接口', status, body?.code);
      }
      return body.data;
    } finally {
      await response.dispose().catch(() => {});
    }
  };
}

async function openSession(headless) {
  let chromium;
  try { ({ chromium } = require('playwright')); }
  catch { throw new ReleaseError('浏览器发布功能需要先运行 npm --prefix tools ci。'); }
  // 始终使用独立资料目录。浏览器自行管理会话，工具不读取或导出登录凭据。
  const location = join(homedir(), '.chaoxing-speedrun', 'scriptcat-release');
  await mkdir(location, { recursive: true, mode: 0o700 });
  const actual = await realpath(location);
  const relation = relative(await realpath(root), actual);
  if (relation !== '..' && !relation.startsWith(process.platform === 'win32' ? '..\\' : '../') && !isAbsolute(relation)) {
    throw new ReleaseError('发布会话目录必须位于仓库之外。');
  }
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  try {
    return await chromium.launchPersistentContext(actual, {
      channel: 'msedge', headless, timeout: connectionTimeout,
      ...(proxy ? { proxy: { server: proxy } } : {}),
    });
  } catch {
    throw new ReleaseError('无法启动独立的 Edge 发布会话。请检查 Edge 安装和会话是否被占用。');
  }
}

async function checkSession(api) {
  let user;
  try { user = await readWithRetry(() => api('/users')); }
  catch (error) {
    if (error.status === 401) throw new ReleaseError('ScriptCat 发布会话未登录。请先运行 login。', { status: 401 });
    throw error;
  }
  const info = await readWithRetry(() => api(apiPath));
  if (info?.id !== id || info.name !== scriptName || info.type !== 1) {
    throw new ReleaseError('ScriptCat 条目与项目预期的脚本身份不一致。');
  }
  if (!Number.isSafeInteger(user?.user_id)
      || (user.user_id !== info.user_id && user.is_admin !== 1 && info.role !== 'manager')) {
    throw new ReleaseError('当前 ScriptCat 会话没有该脚本的发布权限。');
  }
  return info;
}

export async function existingScriptCatVersion(api, target) {
  let record;
  try {
    record = await readWithRetry(() => api(apiPath + '/versions/' + target.version + '/code'));
  } catch (error) {
    if (error.status === 400 && error.code === 101004) return false; // 实测此组合表示指定版本不存在。
    throw error;
  }
  if (record?.id !== id || record.script?.version !== target.version || typeof record.script.code !== 'string') {
    throw new ReleaseError('ScriptCat 已返回同版本记录，版本状态或源码尚无法核对。');
  }
  const archived = readArtifact(Buffer.from(record.script.code, 'utf8'));
  destinationState(target, archived, 'ScriptCat 历史版本');
  return true;
}

export async function submitScriptCat(api, target, changelog, readInstall, delays = verifyDelays) {
  const publicState = destinationState(target, await readWithRetry(readInstall), 'ScriptCat');
  if (publicState === 'equal') return 'already';
  const versions = await readWithRetry(() => api(apiPath + '/versions?page=1&size=20'));
  if (!Array.isArray(versions?.list)) throw new ReleaseError('无法核对 ScriptCat 版本列表。');
  let versionRecorded = false;
  for (const entry of versions.list) {
    if (!stableVersion.test(entry?.version)) continue;
    const order = compareVersions(entry.version, target.version);
    if (order > 0) throw new ReleaseError('ScriptCat 版本列表已有更高版本 ' + entry.version + '。');
    if (order === 0 && entry.version !== target.version) {
      throw new ReleaseError('ScriptCat 版本列表已有等价版本 ' + entry.version + '。');
    }
    if (order === 0) versionRecorded = true;
  }
  if (await existingScriptCatVersion(api, target)) {
    if (await waitForArtifact(readInstall, target, 'ScriptCat', delays)) return 'already';
    throw new ReleaseError('ScriptCat 已有该版本记录，公开文件尚未更新。请查看版本列表或审核状态。');
  }
  if (versionRecorded) throw new ReleaseError('ScriptCat 已列出该版本，源码尚不可读。请查看审核状态。');
  const current = await readWithRetry(() => api(apiPath + '/code'));
  if (current?.id !== id || current.type !== 1 || typeof current.content !== 'string'
      || !Array.isArray(current.tags) || typeof current.script?.code !== 'string') {
    throw new ReleaseError('无法核对 ScriptCat 的当前源码及发布信息。');
  }
  const currentArtifact = readArtifact(Buffer.from(current.script.code, 'utf8'));
  if (destinationState(target, currentArtifact, 'ScriptCat 当前源码') === 'equal') {
    if (await waitForArtifact(readInstall, target, 'ScriptCat', delays)) return 'already';
    throw new ReleaseError('ScriptCat 已收到本版源码，公开文件尚未更新。');
  }
  const payload = {
    code: target.code, version: target.version, content: current.content,
    tags: current.tags.filter(tag => tag.type === 2 && typeof tag.name === 'string').map(tag => tag.name),
    definition: '', changelog, is_pre_release: 0,
    ...(current.category?.id ? { category_id: current.category.id } : {}),
  };
  let uncertain = false;
  try { await api(apiPath + '/code', payload); }
  catch (error) {
    if (!error.transient) throw error;
    uncertain = true;
  }
  if (await waitForArtifact(readInstall, target, 'ScriptCat', delays)) return 'published';
  throw new ReleaseError(uncertain
    ? 'ScriptCat 写入结果未确认，公开文件仍未更新。请先核对版本列表。'
    : 'ScriptCat 已接受更新请求，公开文件仍未通过验收。请查看版本列表或审核状态。');
}

async function login() {
  const context = await openSession(false);
  try {
    const api = scriptCatApi(context);
    try { await checkSession(api); }
    catch (error) {
      if (error.status !== 401) throw error;
      const page = context.pages()[0] ?? await context.newPage();
      try { await page.goto(site + '/zh-CN/login', { timeout: connectionTimeout, waitUntil: 'domcontentloaded' }); }
      catch { throw new ReleaseError('无法打开 ScriptCat 登录页。'); }
      console.log('请在独立的 Edge 窗口完成 ScriptCat 登录。等待约 5 分钟。');
      const deadline = Date.now() + 300_000;
      while (true) {
        await wait(5000);
        try { await checkSession(api); break; }
        catch (error) {
          if (error.status !== 401 && !error.transient) throw error;
          if (Date.now() >= deadline) throw new ReleaseError('登录等待超时。');
        }
      }
    }
    console.log('ScriptCat 会话已通过登录及脚本权限核对。');
  } finally { await context.close().catch(() => {}); }
}

function printStage(label, status, artifact) {
  console.log(label + ' · ' + status + (artifact ? ' · ' + artifact.version + ' · SHA-256 ' + artifact.sha : ''));
}

function localArtifact(commit) {
  const bytes = git(['show', commit + ':' + filename], '读取已提交脚本');
  const artifact = readArtifact(bytes);
  const syntax = spawnSync(process.execPath, ['--check', '--input-type=commonjs'], {
    input: bytes, stdio: ['pipe', 'ignore', 'ignore'], timeout: 10_000,
  });
  if (syntax.status !== 0) throw new ReleaseError('已提交的脚本未通过 Node.js 语法检查。');
  return artifact;
}

async function run(args) {
  const [action = 'verify', option, expected, notesOption, notesPath] = args;
  const publish = action === 'publish';
  const validPublish = option === '--version' && expected
    && (args.length === 3 || (args.length === 5 && notesOption === '--changelog-file' && notesPath));
  if (!['verify', 'login', 'auth-check', 'publish'].includes(action)
      || (publish ? !validPublish : args.length > 1)) {
    throw new ReleaseError('用法：node tools/release.mjs verify | login | auth-check | publish --version 1.7.3 [--changelog-file <文件>]');
  }
  if (action === 'login') return login();
  if (action === 'auth-check') {
    const context = await openSession(true);
    try {
      await checkSession(scriptCatApi(context));
      console.log('ScriptCat 已登录，当前会话可以更新脚本 9309。');
    } finally { await context.close().catch(() => {}); }
    return;
  }

  const commit = git(['rev-parse', 'HEAD'], '读取当前提交').toString().trim();
  const target = localArtifact(commit);
  const metaFile = filename.replace(/\.user\.js$/, '.meta.js');
  checkUpdateHeader(target, readArtifact(git(['show', commit + ':' + metaFile], '读取更新信息')));
  if (publish && target.version !== expected) throw new ReleaseError('--version 与已提交脚本的 @version 不符。');
  const changelog = notesPath ? await readFile(notesPath, 'utf8').then(text => text.trim()).catch(() => '') : '更新至 ' + target.version;
  if (!changelog) throw new ReleaseError('更新日志文件无法读取或内容为空。');
  printStage('代码检查', '已提交脚本语法通过', target);
  const readRaw = () => download(raw, 'GitHub Raw');
  const readInstall = () => download(install, 'ScriptCat 安装文件');
  const [github, cat] = await Promise.allSettled([readWithRetry(readRaw), readWithRetry(readInstall)]);
  const stages = [
    ['GitHub 发布', github],
    ['ScriptCat 同步', cat],
  ].map(([label, result]) => {
    if (result.status === 'rejected') {
      printStage(label, '未验证');
      return { error: result.reason };
    }
    try {
      const state = destinationState(target, result.value, label);
      printStage(label, state === 'equal' ? '已通过' : '公开版本仍较旧', result.value);
      return { state };
    } catch (error) {
      printStage(label, '校验失败', result.value);
      return { error };
    }
  });
  for (const stage of stages) if (stage.error) throw stage.error;
  const [githubState, catState] = stages.map(stage => stage.state);
  if (githubState === 'equal' && catState === 'equal') {
    await verifyUpdate(target);
    console.log('两端已提供相同版本的文件。无需重复发布。');
    return;
  }
  if (!publish) throw new ReleaseError('公开文件尚未全部通过验收。');

  assertPublishCheckout(commit);
  const context = catState === 'older' ? await openSession(true) : null;
  const api = context && scriptCatApi(context);
  try {
    if (api) await checkSession(api);
    if (githubState === 'older') {
      git(['push', 'origin', commit + ':refs/heads/main'], '推送 GitHub main');
    }
    // 分支 Raw 可能还在缓存旧版。核对远端 main 的提交号及该提交的 Raw，再发布同一份文件。
    const remote = git(['ls-remote', '--heads', 'origin', 'main'], '查询远端 main').toString().trim();
    if (remote !== commit + '\trefs/heads/main') throw new ReleaseError('远端 main 与本地提交不一致，已停止发布。');
    const pinned = raw.replace('/refs/heads/main/', '/' + commit + '/');
    const source = await readWithRetry(() => download(pinned, 'GitHub 提交源码'));
    if (destinationState(target, source, 'GitHub 提交源码') !== 'equal') throw new ReleaseError('GitHub 提交源码版本不符。');
    printStage('GitHub main 提交', '已通过', source);
    if (api) {
      try {
        await submitScriptCat(api, target, changelog, readInstall);
      } catch (error) {
        printStage('ScriptCat 同步', '未通过公开安装验收');
        throw error;
      }
      printStage('ScriptCat 同步', '已通过', target);
    }
    await verifyUpdate(target, pinned);
    const [finalRaw, finalInstall] = await Promise.all([readWithRetry(readRaw), readWithRetry(readInstall)]);
    if (destinationState(target, finalInstall, 'ScriptCat 最终核对') !== 'equal') throw new ReleaseError('ScriptCat 安装文件尚未通过最终校验。');
    if (destinationState(target, finalRaw, 'GitHub 最终核对') !== 'equal') {
      throw new ReleaseError('GitHub 提交与 ScriptCat 已核对，main 的 Raw 分支地址仍返回旧版，请稍后只运行 verify。');
    }
    console.log('双平台发布完成。');
  } finally { if (context) await context.close().catch(() => {}); }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  run(process.argv.slice(2)).catch(error => {
    // 原始 HTTP 错误、响应体和 Playwright 错误都可能携带登录或账户数据。
    console.error(error instanceof ReleaseError ? error.message : '发布工具执行失败。');
    process.exitCode = 1;
  });
}
