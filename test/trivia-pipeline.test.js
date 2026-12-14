import assert from 'node:assert/strict';
import test from 'node:test';

import {
    DEFAULT_OPENAI_MODEL,
    generateVettedTrivia,
    MAX_REFINEMENT_ROUNDS,
    TriviaPipelineError
} from '../server/trivia-pipeline.mjs';

const artistId = 'A'.repeat(22);
const sourceQuote = 'Radiohead are an English rock band known for the song Creep.';
const artistExtract = `${sourceQuote}
== Background ==
The group formed in 1985.`;
const songExtract = `Creep is a song by the English rock band Radiohead.
== Recording ==
The band recorded the song in 1992.`;

function makeQuestions(count = 10) {
    return {
        questions: Array.from({ length: count }, (_, index) => ({
            id: `q${index + 1}`,
            question: `Which supported story is question number ${index + 1}?`,
            options: [
                { id: 'A', text: 'First answer' },
                { id: 'B', text: 'Second answer' },
                { id: 'C', text: 'Third answer' },
                { id: 'D', text: 'Fourth answer' }
            ],
            correctOptionId: 'A',
            sourceQuote,
            explanation: 'The source quote supports this answer.'
        }))
    };
}

function makeJudge({ needsRefinement = false, questionCount = 10 } = {}) {
    return {
        batchVerdict: needsRefinement ? 'needs_refinement' : 'approved',
        summary: needsRefinement ? 'One question needs a fresher fact.' : 'All questions passed.',
        reviews: Array.from({ length: questionCount }, (_, index) => ({
            questionId: `q${index + 1}`,
            verdict: needsRefinement && index === 0 ? 'regenerate' : 'approve',
            issues: needsRefinement && index === 0 ? ['low_trivia_quality'] : [],
            feedback: needsRefinement && index === 0 ? 'Use a more memorable fact.' : '',
            revisedQuestion: null,
            regenerationInstructions: needsRefinement && index === 0
                ? 'Replace with a distinct supported recording fact.'
                : null
        }))
    };
}

function makePartialJudge(approvedCount, questionCount = 10) {
    return {
        batchVerdict: approvedCount === questionCount ? 'approved' : 'needs_refinement',
        summary: `${approvedCount} of ${questionCount} passed review.`,
        reviews: Array.from({ length: questionCount }, (_, index) => ({
            questionId: `q${index + 1}`,
            verdict: index < approvedCount ? 'approve' : 'regenerate',
            issues: index < approvedCount ? [] : ['low_trivia_quality'],
            feedback: index < approvedCount ? '' : 'Replace with a supported story.',
            revisedQuestion: null,
            regenerationInstructions: index < approvedCount
                ? null
                : 'Use a distinct fact grounded in the artist page.'
        }))
    };
}

function createFetch({ judgeRounds = [], wikipediaStatus, questionCount = 10 } = {}) {
    const calls = [];
    let judgeIndex = 0;
    const fetchImpl = async (rawUrl, options = {}) => {
        const url = new URL(rawUrl);
        calls.push({ url, options });

        if (url.hostname === 'accounts.spotify.com') {
            return jsonResponse({ access_token: 'spotify-test-token' });
        }
        if (url.hostname === 'api.spotify.com') {
            if (url.pathname.endsWith('/top-tracks')) {
                return jsonResponse({
                    tracks: [{ id: 'track-id', name: 'Creep', album: { name: 'Pablo Honey' } }]
                });
            }
            if (url.pathname.endsWith('/albums')) {
                return jsonResponse({ items: [{ name: 'Pablo Honey' }] });
            }
            return jsonResponse({ id: artistId, name: 'Radiohead' });
        }
        if (url.hostname === 'en.wikipedia.org') {
            if (wikipediaStatus) {
                return {
                    ...jsonResponse({}, wikipediaStatus),
                    headers: { get: () => '60' }
                };
            }
            if (url.searchParams.get('list') === 'search') {
                const search = url.searchParams.get('srsearch');
                return jsonResponse({
                    query: {
                        search: [{ title: search.includes('"Creep"') ? 'Creep' : 'Radiohead' }]
                    }
                });
            }
            const title = url.searchParams.get('titles');
            const page = title === 'Radiohead'
                ? { pageid: 1, title, extract: artistExtract }
                : { pageid: 2, title, extract: songExtract };
            return jsonResponse({ query: { pages: { [page.pageid]: page } } });
        }
        if (url.hostname === 'api.openai.com') {
            const body = JSON.parse(options.body);
            assert.equal(body.model, DEFAULT_OPENAI_MODEL);
            assert.equal(body.text.format.type, 'json_schema');
            assert.equal(body.text.format.strict, true);
            const result = body.text.format.name === 'trivia_questions'
                ? makeQuestions(questionCount)
                : judgeRounds[judgeIndex++] || makeJudge();
            return jsonResponse({ output_text: JSON.stringify(result) });
        }
        throw new Error(`Unexpected request to ${url.hostname}`);
    };

    return { calls, fetchImpl };
}

function jsonResponse(body, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        statusText: status === 200 ? 'OK' : 'Error',
        json: async () => body
    };
}

test('pipeline generates, judges, and returns only source-verified questions', async () => {
    assert.equal(DEFAULT_OPENAI_MODEL, 'gpt-6-luna');
    const { calls, fetchImpl } = createFetch();
    const events = [];
    const result = await generateVettedTrivia({
        artistId,
        spotifyClientId: 'spotify-client',
        spotifyClientSecret: 'spotify-secret',
        openAiApiKey: 'openai-test-key',
        fetchImpl,
        onEvent: event => events.push(event)
    });

    assert.equal(result.questions.length, 10);
    assert.equal(result.questions[0].source.title, 'Radiohead');
    assert.equal(result.questions[0].source.url, 'https://en.wikipedia.org/?curid=1');
    assert.equal(result.review.refinementRounds, 0);
    assert.equal(calls.filter(({ url }) => url.hostname === 'api.openai.com').length, 2);
    const spotifyCalls = calls.filter(({ url }) => url.hostname === 'api.spotify.com');
    assert.deepEqual(spotifyCalls.map(({ url }) => url.pathname), [`/v1/artists/${artistId}`]);
    const openAiInputs = calls
        .filter(({ url }) => url.hostname === 'api.openai.com')
        .map(({ options }) => JSON.parse(options.body).input);
    assert.ok(openAiInputs.every(input => !/spotify|discography/i.test(JSON.stringify(input))));
    const extractCalls = calls.filter(({ url }) => url.hostname === 'en.wikipedia.org'
        && url.searchParams.has('titles'));
    assert.deepEqual(extractCalls.map(({ url }) => url.searchParams.get('titles')), ['Radiohead']);
    assert.deepEqual(events.map(event => event.stage), [
        'spotify_research_complete',
        'wikipedia_match_complete',
        'generator_complete',
        'judge_review_complete',
        'pipeline_complete'
    ]);
    assert.equal(events[1].selectedPageTitle, 'Radiohead');
    assert.equal(events[3].batchVerdict, 'approved');
});

test('pipeline reports Wikipedia rate limiting as a retryable service error', async () => {
    const { fetchImpl } = createFetch({ wikipediaStatus: 429 });

    await assert.rejects(
        () => generateVettedTrivia({
            artistId,
            spotifyClientId: 'spotify-client',
            spotifyClientSecret: 'spotify-secret',
            openAiApiKey: 'openai-test-key',
            fetchImpl
        }),
        error => error instanceof TriviaPipelineError
            && error.status === 503
            && error.code === 'wikipedia_temporarily_unavailable'
            && /Wait a moment/.test(error.message)
    );
});

test('pipeline follows bounded judge feedback with a regeneration round', async () => {
    const { calls, fetchImpl } = createFetch({
        judgeRounds: [makeJudge({ needsRefinement: true }), makeJudge()]
    });
    const result = await generateVettedTrivia({
        artistId,
        spotifyClientId: 'spotify-client',
        spotifyClientSecret: 'spotify-secret',
        openAiApiKey: 'openai-test-key',
        fetchImpl
    });

    assert.equal(result.review.refinementRounds, 1);
    assert.equal(calls.filter(({ url }) => url.hostname === 'api.openai.com').length, 4);
    assert.equal(MAX_REFINEMENT_ROUNDS, 2);
});

test('pipeline returns three approved questions after refinement instead of rejecting the batch', async () => {
    const { calls, fetchImpl } = createFetch({
        judgeRounds: [
            makePartialJudge(7),
            makePartialJudge(5),
            makePartialJudge(3)
        ]
    });
    const result = await generateVettedTrivia({
        artistId,
        spotifyClientId: 'spotify-client',
        spotifyClientSecret: 'spotify-secret',
        openAiApiKey: 'openai-test-key',
        fetchImpl
    });

    assert.deepEqual(result.questions.map(question => question.id), ['q1', 'q2', 'q3']);
    assert.equal(result.review.candidateQuestionCount, 10);
    assert.equal(result.review.approvedQuestionCount, 3);
    assert.equal(result.review.refinementRounds, 2);
    assert.equal(calls.filter(({ url }) => url.hostname === 'api.openai.com').length, 6);
});

test('pipeline supports a generator batch of three questions', async () => {
    const { fetchImpl } = createFetch({
        questionCount: 3,
        judgeRounds: [makeJudge({ questionCount: 3 })]
    });
    const result = await generateVettedTrivia({
        artistId,
        spotifyClientId: 'spotify-client',
        spotifyClientSecret: 'spotify-secret',
        openAiApiKey: 'openai-test-key',
        fetchImpl
    });

    assert.equal(result.questions.length, 3);
    assert.equal(result.review.candidateQuestionCount, 3);
    assert.equal(result.review.approvedQuestionCount, 3);
});

test('pipeline rejects malformed artist IDs before contacting external APIs', async () => {
    const { calls, fetchImpl } = createFetch();
    await assert.rejects(
        generateVettedTrivia({
            artistId: 'not-an-id',
            spotifyClientId: 'spotify-client',
            spotifyClientSecret: 'spotify-secret',
            openAiApiKey: 'openai-test-key',
            fetchImpl
        }),
        error => error instanceof TriviaPipelineError
            && error.status === 400
            && error.code === 'invalid_artist_id'
    );
    assert.equal(calls.length, 0);
});

test('pipeline rejects a batch when fewer than three questions pass review', async () => {
    const { calls, fetchImpl } = createFetch({
        judgeRounds: [
            makePartialJudge(2),
            makePartialJudge(2),
            makePartialJudge(2)
        ]
    });
    await assert.rejects(
        generateVettedTrivia({
            artistId,
            spotifyClientId: 'spotify-client',
            spotifyClientSecret: 'spotify-secret',
            openAiApiKey: 'openai-test-key',
            fetchImpl
        }),
        error => error instanceof TriviaPipelineError
            && error.status === 422
            && error.code === 'trivia_insufficient_approved_questions'
    );
    assert.equal(calls.filter(({ url }) => url.hostname === 'api.openai.com').length, 6);
});
