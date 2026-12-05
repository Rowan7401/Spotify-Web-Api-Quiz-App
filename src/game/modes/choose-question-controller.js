import { getQuestionDefinition, QUESTION_IDS, QUESTION_TYPES } from '../question-catalog.js';
import { getArtistGenres } from '../../utils/artist-genres.js';

export function createChooseQuestionController({
    buttons,
    elements,
    ui,
    answer,
    feedback,
    getQuestionContext,
    setupQuestion,
    recordAnswer,
    getScore,
    updateState,
    selectAlbum,
    matchingQuestion
}) {
    let activeHandlers = [];

    function removeQuestionChoiceListeners() {
        activeHandlers.forEach(({ button, handler }) => {
            button.removeEventListener('click', handler);
        });
        activeHandlers = [];
    }

    function showQuestionMenu() {
        const hasArtistGenres = getArtistGenres(getQuestionContext().artist).length > 0;
        elements.albumDetail.classList.remove('active');
        elements.artistDetail.classList.add('active');
        elements.chooseQuestion.classList.add('active');
        elements.question.classList.remove('active');
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.remove('active');
        buttons.forEach(({ button, questionId }) => {
            button.style.display = questionId === QUESTION_IDS.GENRES && !hasArtistGenres
                ? 'none'
                : 'unset';
        });
    }

    function finishQuestion({ correct, correctAnswers = null, skipped = false }) {
        updateState({ questionSkipped: skipped, phase: 'feedback' });
        elements.qbox.classList.remove('active');
        elements.matchingGame.classList.remove('active');
        elements.chooseQuestion.classList.remove('active');
        elements.question.classList.add('active');
        feedback.showChooseQuestion({
            correct,
            correctAnswers,
            onNext: start
        });
    }

    function startMatchingQuestion(question) {
        const started = matchingQuestion.start(
            question.items,
            (correct, correctAnswers) => {
                recordAnswer(correct);
                finishQuestion({ correct, correctAnswers });
            },
            question.requiredItemId
        );
        if (!started) {
            ui.setQuestionText('Not enough distinct Spotify popularity data for four matches. Skipping this question.');
            finishQuestion({ correct: false, skipped: true });
            return;
        }

        ui.setQuestionText(question.prompt);
        answer.configure(QUESTION_TYPES.POPULARITY_MATCHING);
        elements.question.classList.add('active');
        elements.chooseQuestion.classList.remove('active');
        elements.matchingGame.classList.add('active');
    }

    async function startQuestion(questionId) {
        removeQuestionChoiceListeners();
        updateState({ questionSkipped: false, phase: 'question' });

        const questionType = getQuestionDefinition(questionId).type;
        const mcSpot = Math.floor(Math.random() * 4);
        const question = setupQuestion(questionId, {
            ...getQuestionContext(),
            mcSpot
        });

        if (question === false) {
            finishQuestion({ correct: false, skipped: true });
            return;
        }
        if (questionType === QUESTION_TYPES.POPULARITY_MATCHING) {
            startMatchingQuestion(question);
            return;
        }

        answer.configure(questionType);
        elements.question.classList.add('active');
        elements.chooseQuestion.classList.remove('active');
        elements.qbox.classList.add('active');

        if (questionType === QUESTION_TYPES.CHECKBOX_SELECTION) {
            const previousCorrect = getScore().correct;
            const submission = answer.waitForAnswer([elements.submitButton]);
            const submitted = await submission.promise;
            if (submitted === null) {
                return;
            }
            finishQuestion({ correct: getScore().correct > previousCorrect });
            return;
        }

        const correct = await answer.waitForMultipleChoice(mcSpot);
        if (correct === null) {
            return;
        }
        recordAnswer(correct);
        finishQuestion({ correct });
    }

    function start() {
        removeQuestionChoiceListeners();
        showQuestionMenu();
        selectAlbum();
        const hasArtistGenres = getArtistGenres(getQuestionContext().artist).length > 0;
        buttons.filter(({ questionId }) =>
            questionId !== QUESTION_IDS.GENRES || hasArtistGenres
        ).forEach(({ button, questionId }) => {
            const handler = () => { startQuestion(questionId); };
            button.addEventListener('click', handler);
            activeHandlers.push({ button, handler });
        });
    }

    function stop() {
        removeQuestionChoiceListeners();
        answer.cancelPendingAnswers();
        elements.chooseQuestion.classList.remove('active');
    }

    return { start, stop };
}
