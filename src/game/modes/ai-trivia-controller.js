import { QUESTION_TYPES } from '../question-catalog.js';

export function createAiTriviaController({
    api,
    ui,
    answer,
    feedback,
    elements,
    getQuestionContext,
    recordAnswer,
    updateState
}) {
    let active = false;
    let questions = [];

    function finish() {
        active = false;
        questions = [];
        elements.question.classList.remove('active');
        elements.qbox.classList.remove('active');
        elements.resetPage.classList.add('active');
        updateState({ phase: 'complete' });
    }

    async function start() {
        active = true;
        questions = [];
        elements.resetPage.classList.remove('active');
        elements.question.classList.add('active');
        ui.showStatus('Researching the artist and preparing up to ten approved story questions. This may take a little while.');

        try {
            const batch = await api.getAiTrivia(getQuestionContext().artist.name);
            if (!active) {
                return;
            }
            questions = batch.questions;
            ui.showStatus('');
            await askQuestion(0);
        } catch (error) {
            if (!active) {
                return;
            }
            ui.showStatus(`Unable to start story trivia. ${error.message}`, true);
            active = false;
            elements.question.classList.remove('active');
            elements.qbox.classList.remove('active');
            elements.chooseGame.classList.add('active');
            updateState({ mode: null, phase: 'game-modes' });
        }
    }

    async function askQuestion(index) {
        if (!active) {
            return;
        }
        const question = questions[index];
        if (!question) {
            finish();
            return;
        }

        updateState({
            questionIndex: index + 1,
            isFinalQuestion: index === questions.length - 1,
            questionSkipped: false,
            phase: 'question'
        });
        const options = [...question.options]
            .sort((left, right) => left.id.localeCompare(right.id));
        ui.setQuestionText(question.question);
        ui.setMultipleChoiceChoices(options.map(option => `${option.id}: ${option.text}`));
        answer.configure(QUESTION_TYPES.MULTIPLE_CHOICE);
        elements.qbox.classList.add('active');

        const correctIndex = options.findIndex(
            option => option.id === question.correctOptionId
        );
        const correct = await answer.waitForMultipleChoice(correctIndex);
        if (!active || correct === null) {
            return;
        }

        recordAnswer(correct);
        elements.qbox.classList.remove('active');
        updateState({ phase: 'feedback' });
        feedback.showAiTrivia({
            question,
            correct,
            isFinalQuestion: index === questions.length - 1,
            onNext: () => askQuestion(index + 1),
            onFinish: finish
        });
    }

    function stop() {
        active = false;
        questions = [];
        answer.cancelPendingAnswers();
    }

    return { start, stop };
}
