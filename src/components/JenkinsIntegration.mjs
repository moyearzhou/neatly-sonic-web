export const defaultPatterns = {
  Android: '**/*.apk',
  iOS: '**/*.ipa',
  Harmony: '**/*.hap',
};
export function newPipeline(projectId) {
  return {
    projectId,
    name: '',
    connectionId: null,
    jobPath: '',
    branch: '',
    platform: 'Android',
    artifactPattern: defaultPatterns.Android,
    enabled: false,
    pollMinutes: 5,
  };
}
export const syncLabels = {
  IDLE: '待同步',
  RUNNING: '同步中',
  SUCCESS: '同步成功',
  FAILED: '同步失败',
};
export function connectionPayload(form) {
  const { id, name, baseUrl, username, apiToken, clearToken } = form;
  return { id, name, baseUrl, username, apiToken, clearToken: !!clearToken };
}
