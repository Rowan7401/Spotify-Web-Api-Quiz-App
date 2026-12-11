const SPOTIFY_TOKEN_META = 'meta[name="spotify-token-endpoint"]';

function getTriviaEndpoint() {
    const tokenEndpoint = document.querySelector(SPOTIFY_TOKEN_META)?.content;
    if (!tokenEndpoint) {
        throw new Error('The AI trivia endpoint is not configured.');
    }

    if (['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) {
        return '/api/trivia';
    }
    return `${new URL(tokenEndpoint).origin}/api/trivia`;
}

export async function getAiTrivia(artistId, fetchImpl = globalThis.fetch) {
    if (typeof artistId !== 'string' || !artistId) {
        throw new Error('Choose an artist before starting story trivia.');
    }

    const response = await fetchImpl(getTriviaEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artistId })
    });

    let data;
    try {
        data = await response.json();
    } catch {
        throw new Error('The AI trivia service returned an invalid response.');
    }

    if (!response.ok) {
        const message = typeof data?.error === 'string'
            ? data.error
            : 'Unable to generate story trivia.';
        throw new Error(message);
    }
    if (!Array.isArray(data?.questions)
        || data.questions.length < 3
        || data.questions.length > 10) {
        throw new Error('The AI trivia service must return between 3 and 10 approved questions.');
    }

    return data;
}
