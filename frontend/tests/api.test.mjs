import assert from 'node:assert/strict';
import test from 'node:test';
import { ApiError, checkModule } from '../dist/api.js';
import { errorText } from '../dist/presentation.js';

test('failed transport never yields a type-check result', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('network intentionally disconnected'); };
  try {
    await assert.rejects(checkModule('level_01', 'nat'), error => error instanceof ApiError && error.code === 'NETWORK_ERROR');
  } finally { globalThis.fetch = original; }
});

test('HTTP backend errors remain errors and source is never sent', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async (_path, options) => {
    assert.deepEqual(JSON.parse(options.body), { levelId: 'level_01', moduleId: 'nat' });
    return new Response(JSON.stringify({ error: { code: 'LEAN_UNAVAILABLE' } }), { status: 503 });
  };
  try {
    await assert.rejects(checkModule('level_01', 'nat'), error => error.code === 'LEAN_UNAVAILABLE');
    assert.match(errorText(new ApiError('LEAN_UNAVAILABLE')), /后端暂不可用/);
  } finally { globalThis.fetch = original; }
});

test('malformed server response is not treated as successful checking', async () => {
  const original = globalThis.fetch;
  globalThis.fetch = async () => new Response('{}', { status: 200 });
  try {
    await assert.rejects(checkModule('level_01', 'nat'), error => error.code === 'INVALID_RESPONSE');
  } finally { globalThis.fetch = original; }
});
