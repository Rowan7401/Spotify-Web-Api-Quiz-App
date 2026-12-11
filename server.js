const express = require('express');
const path = require('path');

const app = express();
const port = process.env.PORT || 3000;

app.post('/api/trivia', express.json({ limit: '4kb' }), async (request, response) => {
    try {
        const { generateVettedTrivia, TriviaPipelineError, triviaRequestSchema } =
            await import('./server/trivia-pipeline.mjs');
        const parsedRequest = triviaRequestSchema.safeParse(request.body);
        if (!parsedRequest.success) {
            return response.status(400).json({ error: 'A valid Spotify artist ID is required.' });
        }

        const result = await generateVettedTrivia({
            artistId: parsedRequest.data.artistId,
            spotifyClientId: process.env.SPOTIFY_CLIENT_ID,
            spotifyClientSecret: process.env.SPOTIFY_CLIENT_SECRET,
            openAiApiKey: process.env.OPENAI_API_KEY,
            model: process.env.OPENAI_MODEL,
            onEvent: event => console.info('[AI trivia]', JSON.stringify(event))
        });
        return response.set('Cache-Control', 'no-store').json(result);
    } catch (error) {
        const status = Number.isInteger(error.status) ? error.status : 502;
        const code = typeof error?.code === 'string' ? error.code : 'internal_error';
        const message = error instanceof Error ? error.message : 'Unable to generate vetted trivia.';
        console.error('[AI trivia] request_failed', JSON.stringify({
            status,
            code,
            message
        }));
        return response.set('Cache-Control', 'no-store').status(status).json({
            error: message,
            code
        });
    }
});

app.post('/api/token', async (request, response) => {
    const { SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET } = process.env;

    if (!SPOTIFY_CLIENT_ID || !SPOTIFY_CLIENT_SECRET) {
        return response.status(500).json({ error: 'Spotify credentials are not configured.' });
    }

    try {
        const { default: getSpotifyAccessToken } = await import('./spotify-auth.mjs');
        response.set('Cache-Control', 'no-store').json({
            access_token: await getSpotifyAccessToken(SPOTIFY_CLIENT_ID, SPOTIFY_CLIENT_SECRET)
        });
    } catch (error) {
        console.error('Spotify token request failed:', error.message);
        response.status(502).json({ error: 'Unable to retrieve a Spotify access token.' });
    }
});

app.use('/server', (request, response) => response.sendStatus(404));
app.use(express.static(path.join(__dirname), { dotfiles: 'deny' }));

app.use((error, request, response, next) => {
    if (error.type === 'entity.too.large') {
        return response.status(413).json({ error: 'Request body is too large.' });
    }
    if (error instanceof SyntaxError && error.status === 400 && Object.hasOwn(error, 'body')) {
        return response.status(400).json({ error: 'Request body must be valid JSON.' });
    }
    return next(error);
});

app.listen(port, () => {
    console.log(`Spotistatify is available on port ${port}.`);
});
