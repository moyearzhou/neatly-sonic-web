import test from 'node:test';
import assert from 'node:assert/strict';
import { loadHarmonyProjects } from '../src/views/RemoteEmulator/HarmonyProjects.mjs';
test('direct Harmony remote entry fetches projects and restores only an accessible selection', async () => {
  const projects = [{ id: 1, projectName: 'ZotPaper' }];
  const api = { get: async path => { assert.equal(path, '/controller/projects/list'); return { code: 2000, data: projects }; } };
  const result = await loadHarmonyProjects(api, 1);
  assert.deepEqual(result.projects, projects);
  assert.equal(result.selected, projects[0]);
  assert.equal((await loadHarmonyProjects(api, 99)).selected, null);
});
test('empty projects, permission failures and disposed pages remain distinct', async () => {
  assert.deepEqual(await loadHarmonyProjects({ get: async () => ({ code: 2000, data: [] }) }), { projects: [], selected: null });
  await assert.rejects(loadHarmonyProjects({ get: async () => ({ code: 1003, message: '没有项目读取权限' }) }), /没有项目读取权限/);
  assert.equal(await loadHarmonyProjects({ get: async () => ({ code: 2000, data: [{ id: 1 }] }) }, 1, () => false), null);
});
