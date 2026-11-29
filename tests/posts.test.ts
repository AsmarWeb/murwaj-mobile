import assert from 'node:assert/strict';
import test from 'node:test';
import { Api } from '../src/core/api.ts';

test('Api sends FormData as multipart without forcing a JSON content type', async () => {
  let captured: RequestInit | undefined;
  const fetcher: typeof fetch = async (_input, init) => {
    captured = init;
    return new Response(JSON.stringify({ data: { id: 1 } }), {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  const api = new Api('https://example.test', fetcher);
  const form = new FormData();
  form.append('caption', 'Looking for a compact camera');

  const result = await api.request<{ data: { id: number } }>('/posts', 'test-token', 'en', {
    method: 'POST',
    body: form,
  });

  assert.equal(result.data.id, 1);
  assert.equal(captured?.body, form);
  const headers = captured?.headers as Record<string, string>;
  assert.equal(headers['Content-Type'], undefined);
  assert.equal(headers.Authorization, 'Bearer test-token');
});
