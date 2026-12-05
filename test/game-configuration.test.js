import assert from 'node:assert/strict';
import test from 'node:test';

import {
    getQuestionDefinition,
    QUESTION_CATALOG,
    QUESTION_TYPES
} from '../src/game/question-catalog.js';
import {
    CHOOSE_QUESTION_BUTTONS
} from '../src/game/modes/choose-question.js';
import {
    FULL_TEST_QUESTION_IDS,
    getFullTestQuestion
} from '../src/game/modes/full-test.js';
import {
    HOT_STREAK_QUESTION_IDS,
    selectHotStreakQuestion
} from '../src/game/modes/hot-streak.js';
import { configureQuestionInput } from '../src/game/question-input.js';
import { createAnswerController } from '../src/game/answer-controller.js';
import { createFeedbackController } from '../src/game/feedback-controller.js';
import { createChooseQuestionController } from '../src/game/modes/choose-question-controller.js';

function createQuestionInputElements() {
    return {
        questionChoices: Array.from({ length: 4 }, () => ({ style: {} })),
        answerButtons: Array.from({ length: 4 }, () => ({ style: {} })),
        checkboxes: Array.from({ length: 4 }, () => ({
            checked: true,
            parentNode: { style: {} }
        })),
        submitButton: { style: {} }
    };
}

test('every configured game mode references registered questions', () => {
    const modeQuestionIds = [
        ...HOT_STREAK_QUESTION_IDS,
        ...FULL_TEST_QUESTION_IDS,
        ...CHOOSE_QUESTION_BUTTONS.map(({ questionId }) => questionId)
    ];

    modeQuestionIds.forEach(questionId => {
        assert.ok(QUESTION_CATALOG[questionId], `${questionId} is registered`);
    });
});

test('question catalog assigns a supported answer input type', () => {
    Object.values(QUESTION_CATALOG).forEach(({ type }) => {
        assert.ok(Object.values(QUESTION_TYPES).includes(type));
    });
});

test('hot streak question selection stays within its configured list', () => {
    assert.equal(selectHotStreakQuestion(() => 0), HOT_STREAK_QUESTION_IDS[0]);
    assert.equal(
        selectHotStreakQuestion(() => 0.999999),
        HOT_STREAK_QUESTION_IDS.at(-1)
    );
});

test('full test preserves its fourteen-question sequence', () => {
    assert.equal(FULL_TEST_QUESTION_IDS.length, 14);
    assert.equal(getFullTestQuestion(0), 'artist-popularity-ranking');
    assert.equal(getFullTestQuestion(6), 'song-popularity-ranking');
    assert.equal(getFullTestQuestion(10), 'song-popularity-ranking');
    assert.equal(getFullTestQuestion(13), FULL_TEST_QUESTION_IDS[13]);
    assert.equal(getFullTestQuestion(14), null);
});

test('popularity ranking questions are available in choose mode', () => {
    assert.ok(CHOOSE_QUESTION_BUTTONS.some(({ buttonId, questionId }) =>
        buttonId === 'artist-popularity' && questionId === 'artist-popularity-ranking'));
    assert.ok(CHOOSE_QUESTION_BUTTONS.some(({ buttonId, questionId }) =>
        buttonId === 'song-popularity' && questionId === 'song-popularity-ranking'));
});

test('artist popularity matching requires the selected artist to be included', () => {
    const setup = getQuestionDefinition('artist-popularity-ranking').setup;
    const question = setup({
        artist: { id: 'selected', name: 'Selected Artist', popularity: 80 },
        popularityArtists: [
            { id: 'selected', label: 'Selected Artist', popularity: 80 },
            { id: 'other', label: 'Other Artist', popularity: 60 }
        ]
    });

    assert.equal(question.requiredItemId, 'selected');
    assert.deepEqual(question.items[0], {
        id: 'selected',
        label: 'Selected Artist',
        popularity: 80
    });
});

test('unknown questions and input types fail explicitly', () => {
    assert.throws(() => getQuestionDefinition('not-a-question'), /Unknown question/);
    assert.throws(
        () => configureQuestionInput('unknown-input-type', {}),
        /Unknown question input type/
    );
});

test('multiple-choice input exposes choices and hides checkbox controls', () => {
    const elements = createQuestionInputElements();

    configureQuestionInput(QUESTION_TYPES.MULTIPLE_CHOICE, elements);

    assert.ok(elements.questionChoices.every(({ style }) => style.display === 'unset'));
    assert.ok(elements.answerButtons.every(({ style }) => style.display === 'unset'));
    assert.ok(elements.checkboxes.every(({ checked, parentNode }) =>
        !checked && parentNode.style.display === 'none'));
    assert.equal(elements.submitButton.style.display, 'none');
});

test('checkbox input exposes submit controls and hides multiple-choice controls', () => {
    const elements = createQuestionInputElements();

    configureQuestionInput(QUESTION_TYPES.CHECKBOX_SELECTION, elements);

    assert.ok(elements.questionChoices.every(({ style }) => style.display === 'none'));
    assert.ok(elements.answerButtons.every(({ style }) => style.display === 'none'));
    assert.ok(elements.checkboxes.every(({ checked, parentNode }) =>
        !checked && parentNode.style.display === 'unset'));
    assert.equal(elements.submitButton.style.display, 'unset');
});

test('matching input hides the standard quiz controls', () => {
    const elements = createQuestionInputElements();

    configureQuestionInput(QUESTION_TYPES.POPULARITY_MATCHING, elements);

    assert.ok(elements.questionChoices.every(({ style }) => style.display === 'none'));
    assert.ok(elements.answerButtons.every(({ style }) => style.display === 'none'));
    assert.ok(elements.checkboxes.every(({ checked, parentNode }) =>
        !checked && parentNode.style.display === 'none'));
    assert.equal(elements.submitButton.style.display, 'none');
});

test('artist search uses Spotify Search API and URL-encodes the query', async () => {
    const previousDocument = globalThis.document;
    const previousWindow = globalThis.window;
    const previousFetch = globalThis.fetch;
    let requestUrl;

    globalThis.document = {
        querySelector: () => ({ content: '/api/token' })
    };
    globalThis.window = { location: { hostname: 'localhost' } };
    globalThis.fetch = async (url, options) => {
        requestUrl = url;
        assert.equal(options.headers.Authorization, 'Bearer test-token');
        return {
            ok: true,
            text: async () => JSON.stringify({
                artists: { items: [{ id: 'artist-id', name: 'Artist Name' }] }
            })
        };
    };

    try {
        const { APIController } = await import('../src/api/spotify-api.js');
        const artists = await APIController.searchArtists('test-token', 'Artist & Name');

        assert.deepEqual(artists, [{ id: 'artist-id', name: 'Artist Name' }]);
        const url = new URL(requestUrl);
        assert.equal(url.pathname, '/v1/search');
        assert.equal(url.searchParams.get('q'), 'Artist & Name');
        assert.equal(url.searchParams.get('type'), 'artist');
        assert.equal(url.searchParams.get('limit'), '10');
    } finally {
        if (previousDocument === undefined) delete globalThis.document;
        else globalThis.document = previousDocument;
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
        if (previousFetch === undefined) delete globalThis.fetch;
        else globalThis.fetch = previousFetch;
    }
});

test('answer controller resolves the selected button and removes listeners', async () => {
    function createButton() {
        const listeners = new Map();
        return {
            listeners,
            addEventListener(eventName, handler) {
                listeners.set(eventName, handler);
            },
            removeEventListener(eventName, handler) {
                if (listeners.get(eventName) === handler) {
                    listeners.delete(eventName);
                }
            }
        };
    }

    const buttons = Array.from({ length: 4 }, createButton);
    const answerController = createAnswerController({
        answerButtons: buttons,
        questionChoices: [],
        checkboxes: [],
        submitButton: { style: {} }
    });
    const pendingAnswer = answerController.waitForAnswer(buttons);

    buttons[2].listeners.get('click')({ currentTarget: buttons[2] });

    assert.equal(await pendingAnswer.promise, buttons[2]);
    assert.ok(buttons.every(button => button.listeners.size === 0));
});

test('answer controller cancels pending answers and resolves waiters with null', async () => {
    function createButton() {
        const listeners = new Map();
        return {
            listeners,
            addEventListener(eventName, handler) {
                listeners.set(eventName, handler);
            },
            removeEventListener(eventName, handler) {
                if (listeners.get(eventName) === handler) {
                    listeners.delete(eventName);
                }
            }
        };
    }

    const buttons = Array.from({ length: 4 }, createButton);
    const answerController = createAnswerController({
        answerButtons: buttons,
        questionChoices: [],
        checkboxes: [],
        submitButton: { style: {} }
    });
    const pendingAnswer = answerController.waitForAnswer(buttons);

    answerController.cancelPendingAnswers();

    assert.equal(await pendingAnswer.promise, null);
    assert.ok(buttons.every(button => button.listeners.size === 0));

    const pendingMultipleChoice = answerController.waitForMultipleChoice(1);
    answerController.cancelPendingAnswers();
    assert.equal(await pendingMultipleChoice, null);
    assert.ok(buttons.every(button => button.listeners.size === 0));
});

test('feedback offers the appropriate mode and artist actions', () => {
    function createElement() {
        const listeners = new Map();
        const classes = new Set();
        return {
            textContent: '',
            listeners,
            classList: {
                add: name => classes.add(name),
                remove: name => classes.delete(name),
                toggle(name, force) {
                    if (force) {
                        classes.add(name);
                    } else {
                        classes.delete(name);
                    }
                },
                contains: name => classes.has(name)
            },
            addEventListener(eventName, handler) {
                listeners.set(eventName, handler);
            },
            removeEventListener(eventName, handler) {
                if (listeners.get(eventName) === handler) {
                    listeners.delete(eventName);
                }
            },
            click() {
                listeners.get('click')?.();
            },
            replaceChildren() {}
        };
    }

    const state = { questionSkipped: false, isFinalQuestion: false };
    const elements = {
        dismissButton: createElement(),
        popup: createElement(),
        popupExitButton: createElement(),
        popupModeButton: createElement(),
        matchingAnswerKey: createElement(),
        matchingGame: createElement(),
        question: createElement(),
        resetPage: createElement(),
        score: createElement(),
        title: createElement(),
        icon: createElement()
    };
    let returnedToArtistSelection = 0;
    let returnedToGameModes = 0;
    const feedback = createFeedbackController({
        ui: { appendScore() {}, removeAlbumImage() {} },
        getScore: () => ({ correct: 1, incorrect: 0 }),
        getState: () => state,
        updateState() {},
        elements,
        onReturnToArtistSelection() { returnedToArtistSelection++; },
        onReturnToGameModes() { returnedToGameModes++; }
    });

    feedback.showChooseQuestion({ correct: true, onNext() {} });
    assert.equal(elements.popupExitButton.textContent, 'Choose a different artist');
    assert.equal(elements.popupModeButton.textContent, 'Choose different gamemode');
    elements.popupExitButton.click();
    assert.equal(returnedToArtistSelection, 1);
    assert.equal(elements.popupExitButton.classList.contains('active'), false);
    assert.equal(elements.popupModeButton.classList.contains('active'), false);

    feedback.showHotStreak({ onNext() {}, onFinish() {} });
    assert.equal(elements.popupModeButton.textContent, 'Choose different gamemode');
    elements.popupModeButton.click();
    assert.equal(returnedToGameModes, 1);

    feedback.showFullTest({ onNext() {}, onFinish() {} });
    assert.equal(elements.popupModeButton.textContent, 'Quit Test');
    assert.equal(elements.popupModeButton.classList.contains('active'), true);
    elements.popupModeButton.click();
    assert.equal(returnedToGameModes, 2);

    state.isFinalQuestion = true;
    feedback.showFullTest({ onNext() {}, onFinish() {} });
    assert.equal(elements.popupModeButton.classList.contains('active'), false);
});

test('choose-question controller configures a question and returns to its menu', async () => {
    function createElement() {
        const listeners = new Map();
        const classes = new Set();
        return {
            style: {},
            listeners,
            classList: {
                add: name => classes.add(name),
                remove: name => classes.delete(name),
                contains: name => classes.has(name)
            },
            addEventListener(eventName, handler) {
                listeners.set(eventName, handler);
            },
            removeEventListener(eventName, handler) {
                if (listeners.get(eventName) === handler) {
                    listeners.delete(eventName);
                }
            },
            click() {
                listeners.get('click')?.();
            }
        };
    }

    const button = createElement();
    const elements = {
        albumDetail: createElement(),
        artistDetail: createElement(),
        chooseQuestion: createElement(),
        question: createElement(),
        qbox: createElement(),
        matchingGame: createElement(),
        submitButton: createElement(),
        answerButtons: []
    };
    let recordedAnswers = 0;
    let shownFeedback;
    let selectedAlbums = 0;
    const controller = createChooseQuestionController({
        buttons: [{ button, questionId: 'artist-followers' }],
        elements,
        ui: { },
        answer: {
            configure() {},
            waitForMultipleChoice: async () => true
        },
        feedback: {
            showChooseQuestion: feedback => { shownFeedback = feedback; }
        },
        getQuestionContext: () => ({}),
        setupQuestion: () => undefined,
        recordAnswer: () => { recordedAnswers++; },
        getScore: () => ({ correct: recordedAnswers, incorrect: 0 }),
        updateState() {},
        selectAlbum: () => { selectedAlbums++; },
        matchingQuestion: { start() { return false; } }
    });

    controller.start();
    button.click();
    await new Promise(resolve => setImmediate(resolve));

    assert.equal(recordedAnswers, 1);
    assert.equal(shownFeedback.correct, true);
    assert.equal(elements.chooseQuestion.classList.contains('active'), false);
    assert.equal(elements.question.classList.contains('active'), true);

    shownFeedback.onNext();
    assert.equal(elements.chooseQuestion.classList.contains('active'), true);
    assert.equal(button.listeners.size, 1);
    assert.equal(selectedAlbums, 2);
});
