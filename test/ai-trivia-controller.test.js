import assert from 'node:assert/strict';
import test from 'node:test';

import { createAiTriviaController } from '../src/game/modes/ai-trivia-controller.js';
import { QUESTION_TYPES } from '../src/game/question-catalog.js';

function createElement() {
    const activeClasses = new Set();
    return {
        classList: {
            add(name) { activeClasses.add(name); },
            remove(name) { activeClasses.delete(name); },
            contains(name) { return activeClasses.has(name); }
        }
    };
}

test('AI trivia controller loads a vetted batch and presents its first answer', async () => {
    const displayed = [];
    const updates = [];
    let answerType;
    let recordedAnswer;
    let feedback;
    const elements = {
        question: createElement(),
        qbox: createElement(),
        resetPage: createElement(),
        chooseGame: createElement()
    };
    const controller = createAiTriviaController({
        api: {
            async getAiTrivia(artistName) {
                assert.equal(artistName, 'Radiohead');
                return {
                    questions: Array.from({ length: 3 }, (_, index) => ({
                        id: `q${index + 1}`,
                        question: `Story ${index + 1}`,
                        options: [
                            { id: 'C', text: 'Wrong two' },
                            { id: 'A', text: 'Correct' },
                            { id: 'D', text: 'Wrong three' },
                            { id: 'B', text: 'Wrong one' }
                        ],
                        correctOptionId: 'A',
                        explanation: 'A sourced explanation.',
                        source: { title: 'Artist', url: 'https://en.wikipedia.org/?curid=1' }
                    }))
                };
            }
        },
        ui: {
            showStatus(message) { displayed.push(message); },
            setQuestionText(text) { displayed.push(text); },
            setMultipleChoiceChoices(choices) { displayed.push(choices); }
        },
        answer: {
            configure(type) { answerType = type; },
            async waitForMultipleChoice(index) {
                assert.equal(index, 0);
                return true;
            },
            cancelPendingAnswers() {}
        },
        feedback: {
            showAiTrivia(value) { feedback = value; }
        },
        elements,
        getQuestionContext: () => ({ artist: { id: 'spotify-artist-id', name: 'Radiohead' } }),
        recordAnswer(correct) { recordedAnswer = correct; },
        updateState(value) { updates.push(value); }
    });

    await controller.start();

    assert.equal(answerType, QUESTION_TYPES.MULTIPLE_CHOICE);
    assert.equal(recordedAnswer, true);
    assert.equal(feedback.question.id, 'q1');
    assert.equal(feedback.isFinalQuestion, false);
    assert.ok(displayed.includes('Story 1'));
    assert.deepEqual(displayed.find(Array.isArray), [
        'A: Correct',
        'B: Wrong one',
        'C: Wrong two',
        'D: Wrong three'
    ]);
    assert.equal(elements.qbox.classList.contains('active'), false);
    assert.deepEqual(updates.at(-1), { phase: 'feedback' });
});
