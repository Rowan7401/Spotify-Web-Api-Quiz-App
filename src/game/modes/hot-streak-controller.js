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
    selectAlbum,
    matchingQuestion
}) {
    let matchingTimeoutId;

    function finishRound() {
        clearTimeout(matchingTimeoutId);
        matchingQuestion.cancel();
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

    function showQuestionFeedback(correctAnswers = null) {
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.remove('active');
        updateState({ phase: 'feedback' });
        feedback.showHotStreak({
            correctAnswers,
            onNext: continueRound,
            onFinish: finishRound
        });
    }

    function startMatchingQuestion(question) {
        const started = matchingQuestion.start(
            question.items,
            (correct, correctAnswers) => {
                clearTimeout(matchingTimeoutId);
                recordAnswer(correct);
                showQuestionFeedback(correctAnswers);
            },
            question.requiredItemId
        );
        if (!started) {
            updateState({ questionSkipped: true, phase: 'feedback' });
            feedback.showHotStreak({
                onNext: continueRound,
                onFinish: finishRound
            });
            return;
        }

        ui.removeAlbumImage();
        ui.setQuestionText(question.prompt);
        answer.configure(QUESTION_TYPES.POPULARITY_MATCHING);
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.add('active');
        matchingTimeoutId = setTimeout(() => {
            matchingQuestion.cancel();
            recordAnswer(false);
            showQuestionFeedback();
        }, QUESTION_TIMEOUT_MS);
    }

    async function nextQuestion() {
        updateState({ questionSkipped: false, phase: 'question' });
        const questionId = selectHotStreakQuestion(Math.random, getQuestionContext().artist);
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
            startMatchingQuestion(question);
            return;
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

        showQuestionFeedback();
    }

    function start() {
        elements.resetPage.classList.remove('active');
        elements.question.classList.add('active');
        nextQuestion();
    }

    return { start, stop: finishRound };
}
