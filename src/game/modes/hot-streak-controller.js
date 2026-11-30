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
    function finishRound() {
        elements.question.classList.remove('active');
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.remove('active');
        elements.resetPage.classList.add('active');
    }

    function continueRound() {
        if (getScore().incorrect > 0) {
            finishRound();
            return;
        }
        elements.score.textContent = '';
        ui.removeAlbumImage();
        nextQuestion();
    }

    async function nextQuestion() {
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
        const pendingAnswer = answer.waitForAnswer(answerButtons);
        let timeoutId;
        const result = await Promise.race([
            pendingAnswer.promise.then(button => ({ button })),
            new Promise(resolve => {
                timeoutId = setTimeout(() => resolve({ timedOut: true }), QUESTION_TIMEOUT_MS);
            })
        ]);
        clearTimeout(timeoutId);
        if (result.timedOut) {
            pendingAnswer.cancel();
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
        elements.resetPage.classList.remove('active');
        elements.question.classList.add('active');
        nextQuestion();
    }

    return { start, stop: finishRound };
}
