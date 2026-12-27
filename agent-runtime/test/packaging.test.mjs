import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { contextTokenBudget } from '../context-policy.mjs';

const read = path => readFileSync(new URL('../../' + path, import.meta.url), 'utf8');

test('the backend ships without a separate Agent worker', () => {
  for (const path of ['.goreleaser.yaml', 'desktop/package.json', 'desktop/src/runtime.cjs', '.github/workflows/release.yml', '.github/workflows/windows-desktop.yml']) {
    assert.doesNotMatch(read(path), /agent-runtime|AGENT_NODE_BINARY|AGENT_RUNTIME_PATH/, path);
  }
  for (const path of ['Dockerfile', 'Dockerfile.release']) {
    const docker = read(path);
    assert.doesNotMatch(docker, /agent-deps|node:22|worker\.mjs|npm ci/);
    assert.match(docker, /USER 1000:1000/);
  }
  assert.match(read('Dockerfile'), /COPY agent-runtime\/context-policy\.mjs \/app\/agent-runtime\/context-policy\.mjs/);
});

test('the frontend displays the same compaction threshold as the backend', () => {
  assert.equal(contextTokenBudget(), 365600);
  assert.equal(contextTokenBudget(257001), 205600);
  for (const limit of [1, null, 3.5, Infinity]) assert.throws(() => contextTokenBudget(limit));
});
