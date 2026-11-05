// Remote tabs have their own Vuex instance; always fetch projects on entry.
export async function loadHarmonyProjects(api, preferredId, isCurrent = () => true) {
  const response = await api.get('/controller/projects/list');
  if (!isCurrent()) return null;
  if (response.code !== 2000 || !Array.isArray(response.data))
    throw new Error(response.message || '读取关联项目失败');
  return {
    projects: response.data,
    selected: response.data.find(project => project.id === preferredId) || null,
  };
}
