import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  newPipeline,
  defaultPatterns,
  connectionPayload,
} from '../src/components/JenkinsIntegration.mjs';
test('new pipelines are opt-in and platform rules use native packages', () => {
  assert.equal(newPipeline(7).projectId, 7);
  assert.equal(newPipeline(7).enabled, false);
  assert.equal(defaultPatterns.Harmony, '**/*.hap');
  assert.equal(defaultPatterns.iOS, '**/*.ipa');
});
test('saving settings never echoes server token state or ciphertext', () => {
  const payload = connectionPayload({
    id: 1,
    name: 'ci',
    baseUrl: 'https://ci.example.com',
    username: 'u',
    apiToken: 'new',
    encryptedToken: 'secret',
    hasToken: true,
  });
  assert.equal(payload.apiToken, 'new');
  assert.ok(!('encryptedToken' in payload));
  assert.ok(!('hasToken' in payload));
});
