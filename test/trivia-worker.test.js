import assert from 'node:assert/strict';
import test from 'node:test';

import worker from '../cloudflare/worker.mjs';

const allowedOrigin = 'https://rowan7401.github.io';

function createRequest(path, { origin = allowedOrigin, method = 'POST', body = '{}' } = {}) {
    return new Request(`https://worker.example${path}`, {
        method,
        headers: {
            Origin: origin,
            'Content-Type': 'application/json'
        },
        body: method === 'POST' ? body : undefined
    });
}

test('Worker rejects unapproved origins before handling billable routes', async () => {
    const response = await worker.fetch(createRequest('/api/trivia', { origin: 'https://untrusted.example' }), {
        GITHUB_PAGES_ORIGIN: allowedOrigin
    });

    assert.equal(response.status, 403);
    assert.deepEqual(await response.json(), { error: 'Origin is not allowed.' });
});

test('Worker fails closed when AI rate limiting is not configured', async () => {
    const response = await worker.fetch(createRequest('/api/trivia'), {
        GITHUB_PAGES_ORIGIN: allowedOrigin,
        OPENAI_API_KEY: 'test-key'
    });

    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'AI rate limiting is not configured.' });
});

test('Worker applies per-IP rate limiting before starting a trivia request', async () => {
    let rateLimitKey;
    const response = await worker.fetch(createRequest('/api/trivia', {
        body: JSON.stringify({ artistId: 'A'.repeat(22) })
    }), {
        GITHUB_PAGES_ORIGIN: allowedOrigin,
        OPENAI_API_KEY: 'test-key',
        AI_RATE_LIMITER: {
            async limit({ key }) {
                rateLimitKey = key;
                return { success: false };
            }
        }
    });

    assert.equal(response.status, 429);
    assert.equal(rateLimitKey, 'unknown');
});

test('Worker rejects invalid trivia request bodies', async () => {
    const response = await worker.fetch(createRequest('/api/trivia', {
        body: JSON.stringify({ artistId: 'invalid' })
    }), {
        GITHUB_PAGES_ORIGIN: allowedOrigin,
        OPENAI_API_KEY: 'test-key',
        AI_RATE_LIMITER: { async limit() { throw new Error('Must not call limiter for invalid IDs'); } }
    });

    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: 'A valid Spotify artist ID is required.' });
});
