import { getQuestionDefinition, QUESTION_TYPES } from '../question-catalog.js';
import { selectHotStreakQuestion } from './hot-streak.js';

const QUESTION_TIMEOUT_MS = 33000;

export function createHotStreakController({
    ui,
    answer,
    feedback,
    elements,
    getQuestionContext,
    setupQuestion,
    recordAnswer,
    getScore,
    updateState,
    selectAlbum
}) {
    let active = false;
    let pendingAnswer = null;
    let timeoutId = null;

    function finishRound() {
        active = false;
        elements.question.classList.remove('active');
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.remove('active');
        elements.resetPage.classList.add('active');
    }

    function continueRound() {
        if (!active) {
            return;
        }
        if (getScore().incorrect > 0) {
            finishRound();
            return;
        }
        elements.score.textContent = '';
        ui.removeAlbumImage();
        nextQuestion();
    }

    async function nextQuestion() {
        if (!active) {
            return;
        }
        updateState({ questionSkipped: false, phase: 'question' });
        const questionId = selectHotStreakQuestion();
        const questionType = getQuestionDefinition(questionId).type;
        const mcSpot = Math.floor(Math.random() * 4);
        selectAlbum();

        const question = setupQuestion(questionId, {
            ...getQuestionContext(),
            mcSpot
        });

        if (question === false) {
            if (!active) {
                return;
            }
            updateState({ questionSkipped: true, phase: 'feedback' });
            elements.qbox.classList.remove('active');
            feedback.showHotStreak({
                onNext: continueRound,
                onFinish: finishRound
            });
            return;
        }

        if (questionType === QUESTION_TYPES.POPULARITY_MATCHING) {
            throw new Error('Hot Streak does not support popularity matching questions.');
        }

        answer.configure(questionType);
        elements.qbox.classList.add('active');

        const answerButtons = questionType === QUESTION_TYPES.CHECKBOX_SELECTION
            ? [elements.submitButton]
            : elements.answerButtons;
        const answerWait = answer.waitForAnswer(answerButtons);
        pendingAnswer = answerWait;
        const result = await Promise.race([
            answerWait.promise.then(button => ({ button })),
            new Promise(resolve => {
                timeoutId = setTimeout(() => resolve({ timedOut: true }), QUESTION_TIMEOUT_MS);
            })
        ]);
        clearTimeout(timeoutId);
        timeoutId = null;
        pendingAnswer = null;
        if (!active) {
            return;
        }
        if (result.timedOut) {
            answerWait.cancel();
            recordAnswer(false);
        } else if (questionType === QUESTION_TYPES.MULTIPLE_CHOICE) {
            recordAnswer(elements.answerButtons.indexOf(result.button) === mcSpot);
        }

        elements.qbox.classList.remove('active');
        updateState({ phase: 'feedback' });
        feedback.showHotStreak({
            onNext: continueRound,
            onFinish: finishRound
        });
    }

    function start() {
        active = true;
        elements.resetPage.classList.remove('active');
        elements.question.classList.add('active');
        nextQuestion();
    }

    function stop() {
        active = false;
        clearTimeout(timeoutId);
        timeoutId = null;
        pendingAnswer?.cancel();
        pendingAnswer = null;
        answer.cancelPendingAnswers();
    }

    return { start, stop };
}
