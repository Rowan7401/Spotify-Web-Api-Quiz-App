import getSpotifyAccessToken from '../spotify-auth.mjs';
import { generateVettedTrivia, TriviaPipelineError, triviaRequestSchema } from '../server/trivia-pipeline.mjs';

const MAX_TRIVIA_BODY_BYTES = 4096;

export default {
    async fetch(request, env) {
        const allowedOrigin = env.GITHUB_PAGES_ORIGIN;
        const requestOrigin = request.headers.get('Origin');
        const corsHeaders = {
            'Access-Control-Allow-Origin': allowedOrigin || '',
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
            'Access-Control-Max-Age': '86400',
            'Cache-Control': 'no-store',
            Vary: 'Origin'
        };

        if (!allowedOrigin) {
            return jsonResponse({ error: 'Worker origin is not configured.' }, 500);
        }
        if (requestOrigin !== allowedOrigin) {
            return jsonResponse({ error: 'Origin is not allowed.' }, 403, corsHeaders);
        }
        if (request.method === 'OPTIONS') {
            return new Response(null, { status: 204, headers: corsHeaders });
        }
        if (request.method !== 'POST') {
            return jsonResponse({ error: 'Method not allowed.' }, 405, corsHeaders);
        }

        const { pathname } = new URL(request.url);
        if (pathname === '/api/token') {
            return handleTokenRequest(env, corsHeaders);
        }
        if (pathname === '/api/trivia') {
            return handleTriviaRequest(request, env, corsHeaders);
        }
        return jsonResponse({ error: 'Not found.' }, 404, corsHeaders);
    }
};

async function handleTokenRequest(env, corsHeaders) {
    if (!env.SPOTIFY_CLIENT_ID || !env.SPOTIFY_CLIENT_SECRET) {
        return jsonResponse({ error: 'Spotify credentials are not configured.' }, 500, corsHeaders);
    }

    try {
        const accessToken = await getSpotifyAccessToken(
            env.SPOTIFY_CLIENT_ID,
            env.SPOTIFY_CLIENT_SECRET
        );
        return jsonResponse({ access_token: accessToken }, 200, corsHeaders);
    } catch (error) {
        console.error('Spotify token request failed:', error.message);
        return jsonResponse({ error: 'Unable to retrieve a Spotify access token.' }, 502, corsHeaders);
    }
}

async function handleTriviaRequest(request, env, corsHeaders) {
    if (!env.OPENAI_API_KEY) {
        return jsonResponse({ error: 'OpenAI credentials are not configured.' }, 500, corsHeaders);
    }
    if (!env.AI_RATE_LIMITER) {
        return jsonResponse({ error: 'AI rate limiting is not configured.' }, 503, corsHeaders);
    }

    const body = await readJsonBody(request);
    if (!body.ok) {
        return jsonResponse({ error: body.error }, body.status, corsHeaders);
    }
    const parsedRequest = triviaRequestSchema.safeParse(body.value);
    if (!parsedRequest.success) {
        return jsonResponse({
            error: 'A valid Spotify artist ID is required.'
        }, 400, corsHeaders);
    }

    const remoteAddress = request.headers.get('CF-Connecting-IP') || 'unknown';
    let rateLimit;
    try {
        rateLimit = await env.AI_RATE_LIMITER.limit({ key: remoteAddress });
    } catch (error) {
        console.error('AI rate limiter request failed:', error.name || 'unknown_error');
        return jsonResponse({ error: 'AI rate limiting is temporarily unavailable.' }, 503, corsHeaders);
    }
    const { success } = rateLimit;
    if (!success) {
        return jsonResponse({
            error: 'AI trivia requests are temporarily rate-limited. Try again shortly.'
        }, 429, corsHeaders);
    }

    try {
        const result = await generateVettedTrivia({
            artistId: parsedRequest.data.artistId,
            spotifyClientId: env.SPOTIFY_CLIENT_ID,
            spotifyClientSecret: env.SPOTIFY_CLIENT_SECRET,
            openAiApiKey: env.OPENAI_API_KEY,
            model: env.OPENAI_MODEL
        });
        return jsonResponse(result, 200, corsHeaders);
    } catch (error) {
        const status = error instanceof TriviaPipelineError ? error.status : 502;
        const message = error instanceof TriviaPipelineError
            ? error.message
            : 'Unable to generate vetted trivia right now.';
        console.error('AI trivia request failed:', error.code || error.name || 'unknown_error');
        return jsonResponse({ error: message }, status, corsHeaders);
    }
}

async function readJsonBody(request) {
    const contentLength = Number(request.headers.get('Content-Length'));
    if (Number.isFinite(contentLength) && contentLength > MAX_TRIVIA_BODY_BYTES) {
        return { ok: false, status: 413, error: 'Request body is too large.' };
    }

    if (!request.body) {
        return { ok: false, status: 400, error: 'A JSON request body is required.' };
    }

    const reader = request.body.getReader();
    const chunks = [];
    let totalBytes = 0;
    while (true) {
        const { done, value } = await reader.read();
        if (done) {
            break;
        }
        totalBytes += value.byteLength;
        if (totalBytes > MAX_TRIVIA_BODY_BYTES) {
            await reader.cancel();
            return { ok: false, status: 413, error: 'Request body is too large.' };
        }
        chunks.push(value);
    }

    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    chunks.forEach(chunk => {
        bytes.set(chunk, offset);
        offset += chunk.byteLength;
    });

    try {
        return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
    } catch {
        return { ok: false, status: 400, error: 'Request body must be valid JSON.' };
    }
}

function jsonResponse(body, status, headers = {}) {
    return new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json', ...headers }
    });
}
