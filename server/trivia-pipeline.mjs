import { z } from 'zod';

import { fetchWikipediaContext } from '../src/api/wikipedia-api.mjs';
import {
    buildGeneratorPrompt,
    buildJudgePrompt,
    buildRefinementPrompt,
    generatorJsonSchema,
    generatorOutputSchema,
    judgeJsonSchema,
    judgeOutputSchema,
    MIN_TRIVIA_QUESTIONS,
    verifySourceQuotes
} from './ai-trivia.mjs';

export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';
export const MAX_REFINEMENT_ROUNDS = 2;
const MAX_OUTPUT_TOKENS = 7000;
const OPENAI_RESPONSES_ENDPOINT = 'https://api.openai.com/v1/responses';

export const triviaRequestSchema = z.object({
    artistName: z.string()
        .trim()
        .min(1)
        .max(200)
        .refine(name => !/[\u0000-\u001f\u007f-\u009f]/.test(name))
}).strict();

export class TriviaPipelineError extends Error {
    constructor(status, code, message) {
        super(message);
        this.name = 'TriviaPipelineError';
        this.status = status;
        this.code = code;
    }
}

function emitEvent(onEvent, event) {
    if (typeof onEvent === 'function') {
        onEvent(event);
    }
}

function logJudgeOutcome(onEvent, judgeOutput, refinementRound) {
    emitEvent(onEvent, {
        stage: 'judge_review_complete',
        refinementRound,
        batchVerdict: judgeOutput.batchVerdict,
        approvedQuestionCount: judgeOutput.reviews
            .filter(review => review.verdict === 'approve').length,
        reviewedQuestionCount: judgeOutput.reviews.length,
        reviews: judgeOutput.reviews.map(({ questionId, verdict, issues }) => ({
            questionId,
            verdict,
            issues
        }))
    });
}

function parseJudgeOutput(output, generatedOutput) {
    const parsed = judgeOutputSchema.parse(output);
    const expectedIds = new Set(generatedOutput.questions.map(question => question.id));
    const actualIds = parsed.reviews.map(review => review.questionId);
    if (actualIds.length !== expectedIds.size
        || actualIds.some(questionId => !expectedIds.has(questionId))) {
        throw new TriviaPipelineError(
            502,
            'openai_incomplete_judge_review',
            'OpenAI did not review every generated question exactly once.'
        );
    }
    return parsed;
}

function parseRefinedOutput(output, previousOutput) {
    const parsed = generatorOutputSchema.parse(output);
    const expectedIds = new Set(previousOutput.questions.map(question => question.id));
    const actualIds = parsed.questions.map(question => question.id);
    if (actualIds.length !== expectedIds.size
        || actualIds.some(questionId => !expectedIds.has(questionId))) {
        throw new TriviaPipelineError(
            502,
            'openai_invalid_refinement_batch',
            'OpenAI changed the question set during refinement.'
        );
    }
    return parsed;
}

async function fetchJson(url, options, fetchImpl, service) {
    let response;
    try {
        response = await fetchImpl(url, options);
    } catch {
        throw new TriviaPipelineError(502, `${service}_unavailable`, `${service} is temporarily unavailable.`);
    }

    if (!response.ok) {
        throw new TriviaPipelineError(502, `${service}_request_failed`, `${service} request failed (${response.status}).`);
    }

    try {
        return await response.json();
    } catch {
        throw new TriviaPipelineError(502, `${service}_invalid_response`, `${service} returned an invalid response.`);
    }
}

function extractOutputText(response) {
    if (typeof response.output_text === 'string') {
        return response.output_text;
    }
    const text = response.output
        ?.flatMap(item => Array.isArray(item.content) ? item.content : [])
        .find(item => item.type === 'output_text')?.text;
    return typeof text === 'string' ? text : null;
}

async function requestStructuredOutput({
    apiKey,
    model,
    prompt,
    schemaName,
    schema,
    fetchImpl
}) {
    const response = await fetchJson(OPENAI_RESPONSES_ENDPOINT, {
        method: 'POST',
        headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json'
        },
        body: JSON.stringify({
            model,
            store: false,
            input: [
                { role: 'system', content: prompt.system },
                { role: 'user', content: prompt.user }
            ],
            text: {
                format: {
                    type: 'json_schema',
                    name: schemaName,
                    strict: true,
                    schema
                }
            },
            max_output_tokens: MAX_OUTPUT_TOKENS
        }),
        signal: AbortSignal.timeout(60_000)
    }, fetchImpl, 'OpenAI');

    const outputText = extractOutputText(response);
    if (!outputText) {
        throw new TriviaPipelineError(502, 'openai_empty_response', 'OpenAI returned no structured trivia output.');
    }
    try {
        return JSON.parse(outputText);
    } catch {
        throw new TriviaPipelineError(502, 'openai_invalid_json', 'OpenAI returned invalid structured trivia output.');
    }
}

function sourceForQuote(question, context) {
    const quote = question.sourceQuote.replace(/\s+/g, ' ').trim();
    const pages = [
        context.artist.wikipedia,
        ...context.tracks.map(track => track.wikipedia)
    ];
    return pages.find(page =>
        page.relevantText.replace(/\s+/g, ' ').trim().includes(quote)
    );
}

export async function generateVettedTrivia({
    artistName,
    openAiApiKey,
    model = DEFAULT_OPENAI_MODEL,
    fetchImpl = globalThis.fetch,
    onEvent
}) {
    const validatedRequest = triviaRequestSchema.safeParse({ artistName });
    if (!validatedRequest.success) {
        throw new TriviaPipelineError(400, 'invalid_artist_name', 'A valid Spotify artist name is required.');
    }
    if (!openAiApiKey) {
        throw new TriviaPipelineError(500, 'openai_credentials_missing', 'OpenAI credentials are not configured.');
    }
    if (typeof fetchImpl !== 'function') {
        throw new TriviaPipelineError(500, 'fetch_unavailable', 'A fetch implementation is required.');
    }

    let wikipediaContext;
    try {
        wikipediaContext = await fetchWikipediaContext({
            artist: { name: validatedRequest.data.artistName },
            fetchImpl
        });
        emitEvent(onEvent, {
            stage: 'wikipedia_match_complete',
            artistName: wikipediaContext.artist?.name || validatedRequest.data.artistName,
            isGrounded: wikipediaContext.isGrounded,
            selectedPageTitle: wikipediaContext.artist?.wikipedia?.title || null,
            sourcePageCount: wikipediaContext.isGrounded ? 1 : 0,
            diagnostics: wikipediaContext.diagnostics
        });
    } catch (error) {
        if (error?.status === 429 || error?.status === 503) {
            throw new TriviaPipelineError(
                503,
                'wikipedia_temporarily_unavailable',
                'Wikipedia is temporarily rate-limiting or delaying research requests. Wait a moment and try again.'
            );
        }
        throw new TriviaPipelineError(
            502,
            'wikipedia_request_failed',
            'Unable to retrieve Wikipedia research. Please try again shortly.'
        );
    }
    if (!wikipediaContext.isGrounded) {
        throw new TriviaPipelineError(
            422,
            'wikipedia_artist_not_verified',
            'A matching Wikipedia biography could not be verified for this Spotify artist.'
        );
    }

    const sharedInput = { context: wikipediaContext };
    let generatedOutput = generatorOutputSchema.parse(await requestStructuredOutput({
        apiKey: openAiApiKey,
        model,
        prompt: buildGeneratorPrompt(sharedInput),
        schemaName: 'trivia_questions',
        schema: generatorJsonSchema,
        fetchImpl
    }));
    emitEvent(onEvent, {
        stage: 'generator_complete',
        questionCount: generatedOutput.questions.length
    });
    let judgeOutput = parseJudgeOutput(await requestStructuredOutput({
        apiKey: openAiApiKey,
        model,
        prompt: buildJudgePrompt({ ...sharedInput, generatedOutput }),
        schemaName: 'trivia_judgment',
        schema: judgeJsonSchema,
        fetchImpl
    }), generatedOutput);
    logJudgeOutcome(onEvent, judgeOutput, 0);

    let refinementRounds = 0;
    while (judgeOutput.batchVerdict !== 'approved'
        && refinementRounds < MAX_REFINEMENT_ROUNDS) {
        emitEvent(onEvent, {
            stage: 'refinement_started',
            refinementRound: refinementRounds + 1
        });
        generatedOutput = parseRefinedOutput(await requestStructuredOutput({
            apiKey: openAiApiKey,
            model,
            prompt: buildRefinementPrompt({
                ...sharedInput,
                generatedOutput,
                judgeOutput
            }),
            schemaName: 'trivia_questions',
            schema: generatorJsonSchema,
            fetchImpl
        }), generatedOutput);
        judgeOutput = parseJudgeOutput(await requestStructuredOutput({
            apiKey: openAiApiKey,
            model,
            prompt: buildJudgePrompt({ ...sharedInput, generatedOutput }),
            schemaName: 'trivia_judgment',
            schema: judgeJsonSchema,
            fetchImpl
        }), generatedOutput);
        refinementRounds += 1;
        logJudgeOutcome(onEvent, judgeOutput, refinementRounds);
    }

    const approvedIds = new Set(judgeOutput.reviews
        .filter(review => review.verdict === 'approve')
        .map(review => review.questionId));
    const approvedQuestions = generatedOutput.questions
        .filter(question => approvedIds.has(question.id));
    if (approvedQuestions.length < MIN_TRIVIA_QUESTIONS) {
        emitEvent(onEvent, {
            stage: 'pipeline_rejected',
            reason: 'insufficient_approved_questions',
            approvedQuestionCount: approvedQuestions.length,
            minimumRequired: MIN_TRIVIA_QUESTIONS
        });
        throw new TriviaPipelineError(
            422,
            'trivia_insufficient_approved_questions',
            `Only ${approvedQuestions.length} questions passed review; at least ${MIN_TRIVIA_QUESTIONS} are required.`
        );
    }

    const approvedOutput = { questions: approvedQuestions };
    const quoteIssues = verifySourceQuotes(approvedOutput, wikipediaContext);
    if (quoteIssues.length > 0) {
        emitEvent(onEvent, {
            stage: 'source_quote_verification_failed',
            questionIds: quoteIssues.map(issue => issue.questionId),
            issueCount: quoteIssues.length
        });
        throw new TriviaPipelineError(
            422,
            'trivia_source_quote_failed',
            'At least one final question did not include an exact quote from its verified sources.'
        );
    }

    const sources = [
        wikipediaContext.artist.wikipedia,
        ...wikipediaContext.tracks.map(track => track.wikipedia)
    ];
    emitEvent(onEvent, {
        stage: 'pipeline_complete',
        artistName: wikipediaContext.artist.name,
        questionCount: approvedQuestions.length,
        refinementRounds
    });
    return {
        artist: wikipediaContext.artist,
        questions: approvedQuestions.map(question => {
            const source = sourceForQuote(question, wikipediaContext);
            return {
                ...question,
                source: { title: source.title, url: source.sourceUrl }
            };
        }),
        sources: sources.map(({ title, sourceUrl }) => ({ title, url: sourceUrl })),
        review: {
            summary: judgeOutput.summary,
            refinementRounds,
            candidateQuestionCount: generatedOutput.questions.length,
            approvedQuestionCount: approvedQuestions.length
        }
    };
}
