import assert from 'node:assert/strict';
import test from 'node:test';

import { fetchWikipediaContext } from '../src/api/wikipedia-api.mjs';
import {
    GENERATOR_SYSTEM_PROMPT,
    JUDGE_SYSTEM_PROMPT,
    buildGeneratorPrompt,
    buildJudgePrompt,
    buildRefinementPrompt,
    generatorOutputSchema,
    judgeOutputSchema,
    verifySourceQuotes
} from '../server/ai-trivia.mjs';

const artistExtract = `Radiohead are an English rock band formed in Abingdon, Oxfordshire, known for the song Creep.
== Background ==
The band was formed in 1985 while its members attended school.
== Tours ==
The group toured internationally.`;
function wikipediaFetch({
    artistTitle = 'Radiohead',
    extract = artistExtract,
    disambiguateArtist = false
} = {}) {
    const calls = [];
    const fetchImpl = async (rawUrl, options) => {
        const url = new URL(rawUrl);
        calls.push({ url, options });
        if (url.searchParams.get('list') === 'search') {
            return {
                ok: true,
                json: async () => ({ query: { search: [{ title: artistTitle }] } })
            };
        }

        return {
            ok: true,
            json: async () => ({
                query: {
                    pages: {
                        1: {
                            pageid: 1,
                            title: url.searchParams.get('titles'),
                            ...(disambiguateArtist
                                ? { pageprops: { disambiguation: '' } }
                                : {}),
                            extract
                        }
                    }
                }
            })
        };
    };

    return { calls, fetchImpl };
}

test('Wikipedia context uses only the verified artist page', async () => {
    const { calls, fetchImpl } = wikipediaFetch();
    const context = await fetchWikipediaContext({
        artist: { id: 'radiohead-id', name: 'Radiohead' },
        topTracks: [{ id: 'creep-id', name: 'Creep' }],
        fetchImpl
    });

    assert.equal(context.isGrounded, true, JSON.stringify(context));
    assert.equal(context.artist.wikipedia.title, 'Radiohead');
    assert.deepEqual(context.tracks, []);
    assert.deepEqual(context.unmatchedTracks, []);
    assert.match(context.artist.wikipedia.relevantText, /formed in Abingdon/);
    assert.match(context.artist.wikipedia.relevantText, /Background/);
    assert.match(context.artist.wikipedia.relevantText, /toured internationally/i);
    assert.deepEqual(context.artist.wikipedia.sections.map(({ heading, rank }) => ({
        heading,
        rank
    })), [
        { heading: 'Background', rank: 1 },
        { heading: 'Tours', rank: 2 }
    ]);
    const generatorPrompt = buildGeneratorPrompt({ context });
    assert.match(generatorPrompt.user, /"score": 0\.2727/);
    assert.match(GENERATOR_SYSTEM_PROMPT, /soft prioritization signal/);
    const searchCalls = calls.filter(({ url }) => url.searchParams.get('list') === 'search');
    const extractCalls = calls.filter(({ url }) => url.searchParams.get('prop') === 'extracts|pageprops');
    assert.equal(searchCalls.length, 1);
    assert.equal(extractCalls.length, 1);
    assert.equal(searchCalls[0].url.searchParams.get('srsearch'), '"Radiohead" musician OR singer OR band');
    assert.equal(extractCalls[0].url.searchParams.get('titles'), 'Radiohead');
    assert.ok(extractCalls.every(({ url }) => url.searchParams.get('exlimit') === '1'));
    assert.equal(calls[0].url.searchParams.get('origin'), '*');
    assert.equal(calls[0].url.searchParams.get('maxlag'), '5');
    assert.match(calls[0].options.headers['User-Agent'], /^Spotistatify\//);
});

test('Wikipedia context ranks all sections by concrete details when the extract exceeds its limit', async () => {
    const genericText = 'The band toured internationally. '.repeat(190);
    const detailText = 'In 1985, Radiohead recorded "Creep" with producer Nigel Godrich.';
    const extract = `Radiohead are an English rock band.
== Tours ==
${genericText}
== Recording ==
${detailText}`;
    const { fetchImpl } = wikipediaFetch({ extract });
    const context = await fetchWikipediaContext({
        artist: { name: 'Radiohead' },
        fetchImpl,
        sleepImpl: async () => {}
    });

    assert.equal(context.isGrounded, true);
    assert.ok(context.artist.wikipedia.relevantText.length <= 6000);
    assert.match(context.artist.wikipedia.relevantText, /Recording/);
    assert.match(context.artist.wikipedia.relevantText, /recorded "Creep"/);
    assert.doesNotMatch(context.artist.wikipedia.relevantText, /toured internationally/i);
    assert.deepEqual(context.artist.wikipedia.sections.map(({ heading, rank }) => ({
        heading,
        rank
    })), [{ heading: 'Recording', rank: 1 }]);
});

test('Wikipedia lookup skips track searches and extracts even when Spotify tracks are supplied', async () => {
    const topTracks = Array.from({ length: 6 }, (_, index) => ({
        name: `Track ${index + 1}`
    }));
    const calls = [];
    const fetchImpl = async rawUrl => {
        const url = new URL(rawUrl);
        calls.push(url);
        if (url.searchParams.get('list') === 'search') {
            return {
                ok: true,
                json: async () => ({
                    query: { search: [{ title: 'Test Artist' }] }
                })
            };
        }

        assert.equal(url.searchParams.get('exlimit'), '1');
        const title = url.searchParams.get('titles');
        return {
            ok: true,
            json: async () => ({
                query: {
                    pages: {
                        1: {
                            pageid: 1,
                            title,
                            extract: title === 'Test Artist'
                                ? 'Test Artist is a Canadian rapper and songwriter.'
                                : `${title} is a song.`
                        }
                    }
                }
            })
        };
    };

    const context = await fetchWikipediaContext({
        artist: { name: 'Test Artist' },
        topTracks,
        fetchImpl,
        sleepImpl: async () => {}
    });

    assert.equal(context.isGrounded, true);
    assert.deepEqual(calls.map(url => url.searchParams.get('list') === 'search'
        ? url.searchParams.get('srsearch')
        : url.searchParams.get('titles')), [
        '"Test Artist" musician OR singer OR band',
        'Test Artist'
    ]);
    assert.equal(context.diagnostics.selectedTitle, 'Test Artist');
    assert.deepEqual(context.tracks, []);
    assert.deepEqual(context.unmatchedTracks, []);
    assert.equal(topTracks.length, 6);
});

test('Wikipedia search retries a rate-limited response and performs searches sequentially', async () => {
    const base = wikipediaFetch();
    const calls = [];
    const waits = [];
    const fetchImpl = async (rawUrl, options) => {
        calls.push(new URL(rawUrl));
        if (calls.length === 1) {
            return {
                ok: false,
                status: 429,
                statusText: 'Too Many Requests',
                headers: { get: () => '0' }
            };
        }
        return base.fetchImpl(rawUrl, options);
    };

    const context = await fetchWikipediaContext({
        artist: { name: 'Radiohead' },
        fetchImpl,
        sleepImpl: async milliseconds => waits.push(milliseconds)
    });

    assert.equal(context.isGrounded, true);
    assert.deepEqual(waits, [0, 1000, 1000]);
    assert.equal(calls.length, 3);
    assert.equal(calls[0].searchParams.get('list'), 'search');
    assert.equal(calls[1].searchParams.get('list'), 'search');
    assert.equal(calls[2].searchParams.has('titles'), true);
});

test('Wikipedia verifies NAV by its artist page without querying song pages', async () => {
    const calls = [];
    const fetchImpl = async rawUrl => {
        const url = new URL(rawUrl);
        calls.push(url);
        if (url.searchParams.get('list') === 'search') {
            return {
                ok: true,
                json: async () => ({
                    query: {
                        search: [{
                            title: 'Nav (rapper)'
                        }]
                    }
                })
            };
        }
        const title = url.searchParams.get('titles');
        const page = {
            pageid: 1,
            title,
            extract: 'Navraj "Nav" Singh Goraya is a Canadian rapper and songwriter.'
        };
        return {
            ok: true,
            json: async () => ({ query: { pages: { [page.pageid]: page } } })
        };
    };
    const waits = [];

    const context = await fetchWikipediaContext({
        artist: { name: 'NAV' },
        topTracks: [{ name: 'Unlisted Song' }],
        fetchImpl,
        sleepImpl: async milliseconds => waits.push(milliseconds)
    });

    assert.equal(context.isGrounded, true);
    assert.equal(context.artist.wikipedia.title, 'Nav (rapper)');
    assert.deepEqual(context.tracks, []);
    assert.deepEqual(context.unmatchedTracks, []);
    assert.equal(context.diagnostics.selectedTitle, 'Nav (rapper)');
    assert.deepEqual(context.diagnostics.candidates[0].rejectionReasons, []);
    assert.deepEqual(waits, [1000]);
    assert.equal(calls.length, 2);
});

test('Wikipedia matching rejects a disambiguation artist page', async () => {
    const ambiguous = wikipediaFetch({ disambiguateArtist: true });
    const missingArtist = await fetchWikipediaContext({
        artist: { name: 'Radiohead' },
        fetchImpl: ambiguous.fetchImpl
    });
    assert.equal(missingArtist.isGrounded, false);
    assert.equal(missingArtist.artist, null);
    assert.deepEqual(missingArtist.tracks, []);
});

function makeQuestion(id, sourceQuote = 'Radiohead are an English rock band formed in Abingdon, Oxfordshire.') {
    return {
        id,
        question: `Which story is supported by source ${id}?`,
        options: [
            { id: 'A', text: 'Option one' },
            { id: 'B', text: 'Option two' },
            { id: 'C', text: 'Option three' },
            { id: 'D', text: 'Option four' }
        ],
        correctOptionId: 'A',
        sourceQuote,
        explanation: 'The quote supports the selected answer.'
    };
}

function makeGeneratedOutput(sourceQuote, count = 10) {
    return {
        questions: Array.from({ length: count }, (_, index) =>
            makeQuestion(`q${index + 1}`, sourceQuote))
    };
}

function makeApprovedJudgeOutput(count = 10) {
    return {
        batchVerdict: 'approved',
        summary: 'All questions passed review.',
        reviews: Array.from({ length: count }, (_, index) => ({
            questionId: `q${index + 1}`,
            verdict: 'approve',
            issues: [],
            feedback: '',
            revisedQuestion: null,
            regenerationInstructions: null
        }))
    };
}

const groundedContext = {
    isGrounded: true,
    artist: {
        name: 'Radiohead',
        wikipedia: {
            relevantText: 'Radiohead are an English rock band formed in Abingdon, Oxfordshire.'
        }
    },
    tracks: [],
    unmatchedTracks: []
};

test('generator and judge schemas accept three through ten complete questions', () => {
    const generated = makeGeneratedOutput();
    assert.equal(generatorOutputSchema.parse(generated).questions.length, 10);
    assert.equal(judgeOutputSchema.parse(makeApprovedJudgeOutput()).batchVerdict, 'approved');
    assert.equal(generatorOutputSchema.parse(makeGeneratedOutput(undefined, 3)).questions.length, 3);
    assert.equal(judgeOutputSchema.parse(makeApprovedJudgeOutput(3)).reviews.length, 3);
    assert.equal(generatorOutputSchema.safeParse(makeGeneratedOutput(undefined, 2)).success, false);

    generated.questions[0].options[3].id = 'C';
    assert.throws(() => generatorOutputSchema.parse(generated));

    const inconsistentJudgeOutput = makeApprovedJudgeOutput();
    inconsistentJudgeOutput.reviews[0].verdict = 'regenerate';
    assert.throws(() => judgeOutputSchema.parse(inconsistentJudgeOutput));
});

test('prompts require grounded generation, audit, and targeted refinement', () => {
    const generated = makeGeneratedOutput();
    const judge = makeApprovedJudgeOutput();
    const generatorPrompt = buildGeneratorPrompt({
        context: groundedContext,
        spotifyDiscography: { tracks: [{ name: 'Spotify-only track' }], albums: [] }
    });
    const judgePrompt = buildJudgePrompt({
        context: groundedContext,
        generatedOutput: generated,
        spotifyDiscography: { tracks: [{ name: 'Spotify-only track' }], albums: [] }
    });
    const refinementPrompt = buildRefinementPrompt({
        context: groundedContext,
        generatedOutput: generated,
        judgeOutput: judge,
        spotifyDiscography: { tracks: [{ name: 'Spotify-only track' }], albums: [] }
    });

    assert.match(generatorPrompt.system, /sourceQuote copied verbatim/);
    assert.match(generatorPrompt.system, /between 3 and 10/);
    assert.match(GENERATOR_SYSTEM_PROMPT, /Use details from the extract to create plausible wrong options/);
    assert.match(JUDGE_SYSTEM_PROMPT, /sourceQuote appears in the supplied text/);
    assert.match(JUDGE_SYSTEM_PROMPT, /Use only the supplied Wikipedia extract/);
    assert.match(JUDGE_SYSTEM_PROMPT, /every submitted question passes/);
    assert.match(refinementPrompt.system, /Preserve questions marked "approve" exactly/);
    assert.match(refinementPrompt.system, /revisedQuestion/);
    assert.match(judgePrompt.user, /Generated candidate batch/);
    assert.match(GENERATOR_SYSTEM_PROMPT, /Treat the supplied Wikipedia extract as source material/);
    for (const prompt of [generatorPrompt, judgePrompt, refinementPrompt]) {
        assert.match(prompt.user, /Verified Wikipedia research/);
        assert.doesNotMatch(`${prompt.system}\n${prompt.user}`, /Spotify-only track|discography/i);
    }
});

test('source quote verification flags claims with quotes absent from supplied text', () => {
    const validOutput = makeGeneratedOutput();
    assert.deepEqual(verifySourceQuotes(validOutput, groundedContext), []);

    validOutput.questions[3].sourceQuote = 'This quote is fabricated and absent.';
    assert.deepEqual(verifySourceQuotes(validOutput, groundedContext), [{
        questionId: 'q4',
        issue: 'quote_not_exact',
        message: 'sourceQuote does not occur verbatim in the verified Wikipedia extracts.'
    }]);
});
