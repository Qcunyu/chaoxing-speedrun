import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkUpdateUrls, compareVersions, destinationState, readArtifact, submitScriptCat, waitForArtifact } from './release.mjs';

const root = '/scripts/9309';
const make = (version, body = '0;') => readArtifact(Buffer.from([
  '// ==UserScript==',
  '// @name 学习通速通 · Chaoxing Any%',
  '// @namespace chaoxing-deepseek-study-helper',
  '// @version ' + version,
  '// ==/UserScript==',
  body,
].join('\n')));
const older = make('1.7.1');
const target = make('1.7.2');
const missing = Object.assign(new Error('not found'), { status: 400, code: 101004 });

test('update checks and downloads stay on the existing ScriptCat entry', () => {
  const base = 'https://scriptcat.org/scripts/code/9309/' + encodeURIComponent('学习通速通 · Chaoxing Any%');
  const code = make('2.2').code.replace('// ==/UserScript==',
    '// @updateURL ' + base + '.meta.js\n// @downloadURL ' + base + '.user.js\n// ==/UserScript==');
  const parse = data => readArtifact(Buffer.from(data));
  checkUpdateUrls(parse(code));
  assert.throws(() => checkUpdateUrls(parse(code.replace('.meta.js', '.user.js'))), /地址/);
  assert.throws(() => checkUpdateUrls(parse(code.replace('9309', '9999'))), /地址/);
  assert.throws(() => checkUpdateUrls(older), /地址/);
  assert.throws(() => parse(code.replace('@version', '@updateURL none\n// @version')), /重复/);
});

test('validates identity, metadata and numeric version progression', () => {
  assert.equal(compareVersions('1.7', '1.7.0'), 0);
  assert.equal(compareVersions('1.10', '1.9.9'), 1);
  assert.throws(() => make('1.7.2-beta'), /正式版本号/);
  assert.throws(() => readArtifact(Buffer.from(target.code.replace('Any%', 'New'))), /脚本名称/);
  assert.throws(() => readArtifact(Buffer.from(target.code.replace('@version 1.7.2', '@version 1.7.2\n// @version 1.7.3'))), /重复/);
  assert.equal(destinationState(target, older, 'GitHub'), 'older');
  assert.throws(() => destinationState(older, target, 'GitHub'), /高于目标/);
  assert.throws(() => destinationState(target, make('1.7.2', '1;'), 'GitHub'), /SHA-256/);
});

test('does not call the publishing API when the public artifact already matches', async () => {
  const api = async () => assert.fail('already published');
  assert.equal(await submitScriptCat(api, target, '', async () => target), 'already');
});

function mockApi({ versions = [older.version], article = null, onWrite = () => {} } = {}) {
  const writes = [];
  const api = async (path, payload) => {
    if (path.startsWith(root + '/versions?')) return { list: versions.map(version => ({ version })) };
    if (path === root + '/versions/' + target.version + '/code') {
      if (!article) throw missing;
      return { id: 9309, script: { version: article.version, code: article.code } };
    }
    assert.equal(path, root + '/code');
    if (payload) {
      writes.push(payload);
      return onWrite();
    }
    return {
      id: 9309, type: 1, content: '既有说明',
      category: { id: 10 }, tags: [{ type: 2, name: '自选' }, { type: 3, name: '站点生成' }],
      script: { code: older.code },
    };
  };
  return { api, writes };
}

test('recognizes a registered version still awaiting public visibility', async () => {
  const { api, writes } = mockApi({ versions: [target.version], article: target });
  await assert.rejects(submitScriptCat(api, target, '', async () => older, [0, 0]), /已有该版本记录/);
  assert.equal(writes.length, 0);
});

test('blocks a listed version even when its code endpoint has no accessible record', async () => {
  const { api, writes } = mockApi({ versions: [target.version] });
  await assert.rejects(submitScriptCat(api, target, '', async () => older, [0]), /已列出该版本/);
  assert.equal(writes.length, 0);
});

test('publishes once to the existing script and verifies the exact returned bytes', async () => {
  let visible = older;
  const { api, writes } = mockApi({ onWrite: () => { visible = target; } });
  assert.equal(await submitScriptCat(api, target, '更新至 1.7.2', async () => visible, [0]), 'published');
  assert.deepEqual(writes, [{
    code: target.code, version: '1.7.2', content: '既有说明', category_id: 10,
    tags: ['自选'], definition: '', changelog: '更新至 1.7.2', is_pre_release: 0,
  }]);
});

test('a lost write response triggers bounded reads but no second write', async () => {
  let reads = 0;
  const { api, writes } = mockApi({
    onWrite: () => { throw Object.assign(new Error('timeout'), { transient: true }); },
  });
  await assert.rejects(submitScriptCat(api, target, '', async () => {
    reads++;
    return older;
  }, [0, 0, 0]), /写入结果未确认/);
  assert.equal(reads, 4);
  assert.equal(writes.length, 1);
});

test('an explicit rejection remains a rejection with no additional submissions', async () => {
  const { api, writes } = mockApi({
    onWrite: () => { throw Object.assign(new Error('forbidden'), { status: 403 }); },
  });
  await assert.rejects(submitScriptCat(api, target, '', async () => older, [0, 0]), /forbidden/);
  assert.equal(writes.length, 1);
});

test('public verification succeeds only on both version and SHA-256', async () => {
  let reads = 0;
  assert.equal(await waitForArtifact(async () => reads++ ? target : older, target, 'ScriptCat', [0, 0]), true);
  await assert.rejects(waitForArtifact(async () => make('1.7.2', '1;'), target, 'ScriptCat', [0]), /SHA-256/);
});
