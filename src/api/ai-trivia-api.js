const AI_TRIVIA_ENDPOINT_META = 'meta[name="ai-trivia-endpoint"]';

function getTriviaEndpoint() {
    if (['localhost', '127.0.0.1', '::1'].includes(window.location.hostname)) {
        return '/api/trivia';
    }

    const endpoint = document.querySelector(AI_TRIVIA_ENDPOINT_META)?.content;
    if (!endpoint) {
        throw new Error('The AI trivia endpoint is not configured.');
    }
    return endpoint;
}

export async function getAiTrivia(artistName, fetchImpl = globalThis.fetch) {
    if (typeof artistName !== 'string' || !artistName.trim() || artistName.trim().length > 200) {
        throw new Error('Choose an artist before starting story trivia.');
    }

    const response = await fetchImpl(getTriviaEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ artistName })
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
