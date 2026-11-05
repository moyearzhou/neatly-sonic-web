import test from 'node:test';
import assert from 'node:assert/strict';
import { refreshJenkinsPackages } from '../src/components/JenkinsPackageRefresh.mjs';
const options = { delay: async () => {} };
test('refresh syncs only selected platform, joins running tasks and never downloads binaries', async () => {
  const calls = [];
  let count = 0;
  const api = {
    get: async (path, config) => {
      calls.push(path); assert.equal(config.params.projectId, 7);
      const done = count++ > 0;
      return { code: 2000, data: [
        { id: 1, name: 'android', platform: 'Android', syncState: done ? 'SUCCESS' : 'IDLE', enabled: false },
        { id: 2, name: 'ios', platform: 'iOS', syncState: 'IDLE' },
        { id: 3, name: 'running', platform: 'Android', syncState: done ? 'SUCCESS' : 'RUNNING' },
      ] };
    },
    post: async (path, body, config) => { calls.push(path); assert.equal(config.params.id, 1); return { code: 2000 }; },
  };
  assert.deepEqual(await refreshJenkinsPackages(api, 7, 'Android', options), []);
  assert.deepEqual(calls, ['/controller/jenkinsPipelines/list', '/controller/jenkinsPipelines/sync', '/controller/jenkinsPipelines/list']);
});
test('partial sync failures are visible while successful tasks finish', async () => {
  let count = 0;
  const api = {
    get: async () => ({ code: 2000, data: [1, 2].map(id => ({ id, name: `ci${id}`, platform: 'iOS', syncState: count++ > 1 ? 'FAILED' : 'IDLE', syncDetail: 'Jenkins 连接失败' })) }),
    post: async (p, b, c) => c.params.id === 1 ? { code: 1003, message: '没有同步权限' } : { code: 2000 },
  };
  const errors = await refreshJenkinsPackages(api, 7, 'iOS', options);
  assert.match(errors.join('；'), /没有同步权限/);
  assert.match(errors.join('；'), /Jenkins 连接失败/);
});
test('missing config and permission failures are surfaced, navigation stops polling', async () => {
  await assert.rejects(refreshJenkinsPackages({ get: async () => ({ code: 2000, data: [] }) }, 7, 'Android', options), /尚未配置/);
  await assert.rejects(refreshJenkinsPackages({ get: async () => ({ code: 1003, message: '没有权限' }) }, 7, 'Android', options), /没有权限/);
  let active = true, reads = 0;
  const api = { get: async () => { reads++; return { code: 2000, data: [{ id: 1, platform: 'Android', syncState: 'RUNNING' }] }; } };
  assert.equal(await refreshJenkinsPackages(api, 7, 'Android', { isCurrent: () => active, delay: async () => { active = false; } }), null);
  assert.equal(reads, 1);
});
test('unfinished background tasks have a bounded wait without retrying sync', async () => {
  let time = 0;
  const api = { get: async () => ({ code: 2000, data: [{ id: 1, platform: 'Android', syncState: 'RUNNING' }] }) };
  await assert.rejects(refreshJenkinsPackages(api, 7, 'Android', { now: () => time, delay: async () => { time += 120000; } }), /同步超时/);
});
