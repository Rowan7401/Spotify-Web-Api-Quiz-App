import assert from 'node:assert/strict';
import test from 'node:test';

import { getAiTrivia } from '../src/api/ai-trivia-api.js';

test('AI trivia client posts only the selected Spotify artist ID to the local endpoint', async () => {
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    globalThis.window = { location: { hostname: 'localhost' } };
    globalThis.document = {
        querySelector() { return null; }
    };

    try {
        let request;
        const batch = { questions: Array.from({ length: 3 }, () => ({})) };
        const result = await getAiTrivia('spotify-artist-id', async (url, options) => {
            request = { url, options };
            return { ok: true, json: async () => batch };
        });

        assert.equal(request.url, '/api/trivia');
        assert.deepEqual(JSON.parse(request.options.body), { artistId: 'spotify-artist-id' });
        assert.equal(result, batch);
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
    }
});

test('AI trivia client uses its dedicated production endpoint', async () => {
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    globalThis.window = { location: { hostname: 'quiz.example' } };
    globalThis.document = {
        querySelector(selector) {
            assert.equal(selector, 'meta[name="ai-trivia-endpoint"]');
            return { content: 'https://worker.example/api/trivia' };
        }
    };

    try {
        let requestUrl;
        await getAiTrivia('spotify-artist-id', async url => {
            requestUrl = url;
            return { ok: true, json: async () => ({ questions: [{}, {}, {}] }) };
        });
        assert.equal(requestUrl, 'https://worker.example/api/trivia');
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
    }
});

test('AI trivia client rejects batches outside the approved question range', async () => {
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    globalThis.window = { location: { hostname: 'localhost' } };
    globalThis.document = {
        querySelector() { return null; }
    };

    try {
        for (const count of [2, 11]) {
            await assert.rejects(
                getAiTrivia('spotify-artist-id', async () => ({
                    ok: true,
                    json: async () => ({ questions: Array.from({ length: count }, () => ({})) })
                })),
                /between 3 and 10 approved questions/
            );
        }
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
    }
});

test('AI trivia client reports server failures without masking the message', async () => {
    const originalWindow = globalThis.window;
    const originalDocument = globalThis.document;
    globalThis.window = { location: { hostname: 'localhost' } };
    globalThis.document = {
        querySelector() { return null; }
    };

    try {
        await assert.rejects(
            getAiTrivia('spotify-artist-id', async () => ({
                ok: false,
                json: async () => ({ error: 'Rate limited. Try again.' })
            })),
            /Rate limited\. Try again\./
        );
    } finally {
        globalThis.window = originalWindow;
        globalThis.document = originalDocument;
    }
});
