import {
    getQuestionDefinition,
    QUESTION_TYPES
} from '../question-catalog.js';
import { getFullTestQuestion } from './full-test.js';
import { getArtistGenres } from '../../utils/artist-genres.js';

export function createFullTestController({
    ui,
    answer,
    feedback,
    elements,
    getQuestionContext,
    setupQuestion,
    recordAnswer,
    getScore,
    getState,
    updateState,
    selectAlbum,
    matchingQuestion
}) {
    let active = false;

    function finish() {
        active = false;
        elements.question.classList.remove('active');
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.remove('active');
        elements.resetPage.classList.add('active');
        updateState({ phase: 'complete' });
    }

    function start() {
        active = true;
        elements.resetPage.classList.remove('active');
        elements.question.classList.add('active');
        nextQuestion();
    }

    function nextQuestion() {
        if (!active) {
            return;
        }
        const questionIndex = getState().questionIndex;
        const includeGenreQuestion = getArtistGenres(getQuestionContext().artist).length > 0;
        const questionId = getFullTestQuestion(questionIndex, includeGenreQuestion);
        if (!questionId) {
            throw new RangeError(`No full-test question at index ${questionIndex}`);
        }

        updateState({
            questionIndex: questionIndex + 1,
            isFinalQuestion: !getFullTestQuestion(questionIndex + 1, includeGenreQuestion),
            questionSkipped: false,
            phase: 'question'
        });
        void askQuestion(questionId);
    }

    function showFeedback(correctAnswers = null) {
        if (!active) {
            return;
        }
        updateState({ phase: 'feedback' });
        feedback.showFullTest({
            correctAnswers,
            onNext: nextQuestion,
            onFinish: finish
        });
    }

    function startMatchingQuestion(question) {
        elements.qbox.classList.remove('active');
        ui.removeAlbumImage();

        if (!matchingQuestion.start(
            question.items,
            (correct, correctAnswers) => {
                if (!active) {
                    return;
                }
                recordAnswer(correct);
                elements.title.textContent = correct
                    ? 'Correct! Good job!'
                    : 'Incorrect... Get the next one!';
                elements.icon.textContent = correct ? '✅' : '❌';
                showFeedback(correctAnswers);
            },
            question.requiredItemId
        )) {
            updateState({ questionSkipped: true });
            elements.matchingGame.classList.remove('active');
            showFeedback();
            return;
        }

        ui.setQuestionText(question.prompt);
        answer.configure(QUESTION_TYPES.POPULARITY_MATCHING);
        elements.matchingGame.classList.add('active');
    }

    async function askQuestion(questionId) {
        const questionType = getQuestionDefinition(questionId).type;
        if (questionType === QUESTION_TYPES.POPULARITY_MATCHING) {
            const question = setupQuestion(questionId, getQuestionContext());
            startMatchingQuestion(question);
            return;
        }

        selectAlbum();
        const mcSpot = Math.floor(Math.random() * 4);
        const question = setupQuestion(questionId, {
            ...getQuestionContext(),
            mcSpot
        });
        if (question === false) {
            updateState({ questionSkipped: true });
            elements.qbox.classList.remove('active');
            showFeedback();
            return;
        }

        answer.configure(questionType);
        elements.qbox.classList.add('active');
        if (questionType === QUESTION_TYPES.CHECKBOX_SELECTION) {
            const previousCorrect = getScore().correct;
            const submitted = await answer.waitForAnswer([elements.submitButton]).promise;
            if (!active || submitted === null) {
                return;
            }
            elements.title.textContent = getScore().correct > previousCorrect
                ? 'Correct! Good job!'
                : 'Incorrect... Get the next one!';
            elements.icon.textContent = getScore().correct > previousCorrect ? '✅' : '❌';
        } else {
            const correct = await answer.waitForMultipleChoice(mcSpot);
            if (!active || correct === null) {
                return;
            }
            recordAnswer(correct);
            elements.title.textContent = correct
                ? 'Correct! Good job!'
                : 'Incorrect... Get the next one!';
            elements.icon.textContent = correct ? '✅' : '❌';
            elements.qbox.classList.remove('active');
        }
        showFeedback();
    }

    function stop() {
        active = false;
        answer.cancelPendingAnswers();
    }

    return { start, stop };
}
