// Manual refresh reads Jenkins build metadata; package binaries remain lazy downloads.
export async function refreshJenkinsPackages(api, projectId, platform, {
  isCurrent = () => true,
  delay = () => new Promise(resolve => setTimeout(resolve, 1500)),
  now = Date.now,
} = {}) {
  const list = async () => {
    const response = await api.get('/controller/jenkinsPipelines/list', { params: { projectId } });
    if (response.code !== 2000) throw new Error(response.message || '读取流水线失败');
    return response.data.filter(row => row.platform === platform);
  };
  const pipelines = await list();
  if (!isCurrent()) return null;
  if (!pipelines.length) throw new Error('当前项目和平台尚未配置 Jenkins 流水线');
  const errors = [];
  const pending = new Set();
  for (const pipeline of pipelines) {
    if (!isCurrent()) return null;
    if (pipeline.syncState === 'RUNNING') { pending.add(pipeline.id); continue; }
    try {
      const response = await api.post('/controller/jenkinsPipelines/sync', null, { params: { id: pipeline.id } });
      if (response.code !== 2000) throw new Error(response.message || '提交同步失败');
      pending.add(pipeline.id);
    } catch (error) { errors.push(`${pipeline.name}：${error.message}`); }
  }
  const deadline = now() + 120000;
  while (pending.size) {
    if (!isCurrent()) return null;
    if (now() >= deadline) throw new Error('等待 Jenkins 同步超时，后台任务仍可能运行，请稍后刷新');
    await delay();
    if (!isCurrent()) return null;
    const current = await list();
    for (const id of pending) {
      const pipeline = current.find(row => row.id === id);
      if (pipeline?.syncState === 'RUNNING') continue;
      pending.delete(id);
      if (pipeline?.syncState !== 'SUCCESS')
        errors.push(`${pipeline?.name || '流水线'}：${pipeline?.syncDetail || '同步未完成或配置已删除'}`);
    }
  }
  return isCurrent() ? errors : null;
}
