import { configureQuestionInput } from './question-input.js';

export function createAnswerController({
    answerButtons,
    questionChoices,
    checkboxes,
    submitButton
}) {
    const pendingAnswers = new Set();

    function configure(type) {
        configureQuestionInput(type, {
            answerButtons,
            questionChoices,
            checkboxes,
            submitButton
        });
    }

    function waitForAnswer(buttons) {
        let resolveAnswer;
        let settled = false;
        const promise = new Promise(resolve => { resolveAnswer = resolve; });
        const cleanup = () => {
            buttons.forEach(button => button.removeEventListener('click', handleAnswer));
        };
        const settle = result => {
            if (settled) {
                return;
            }
            settled = true;
            cleanup();
            pendingAnswers.delete(cancel);
            resolveAnswer(result);
        };
        const handleAnswer = event => settle(event.currentTarget);
        const cancel = () => settle(null);

        pendingAnswers.add(cancel);
        buttons.forEach(button => button.addEventListener('click', handleAnswer));

        return {
            promise,
            cancel
        };
    }

    async function waitForMultipleChoice(correctIndex) {
        const { promise } = waitForAnswer(answerButtons);
        const selectedButton = await promise;
        if (selectedButton === null) {
            return null;
        }
        return answerButtons.indexOf(selectedButton) === correctIndex;
    }

    function cancelPendingAnswers() {
        Array.from(pendingAnswers).forEach(cancel => cancel());
    }

    return {
        configure,
        waitForAnswer,
        waitForMultipleChoice,
        cancelPendingAnswers
    };
}
