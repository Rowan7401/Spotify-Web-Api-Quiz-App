import { configureQuestionInput } from './question-input.js';

export function createAnswerController({
    answerButtons,
    questionChoices,
    checkboxes,
    submitButton
}) {
    function configure(type) {
        configureQuestionInput(type, {
            answerButtons,
            questionChoices,
            checkboxes,
            submitButton
        });
    }

    function waitForAnswer(buttons) {
        let cleanup = () => {};
        const promise = new Promise(resolve => {
            const handleAnswer = event => {
                cleanup();
                resolve(event.currentTarget);
            };

            cleanup = () => {
                buttons.forEach(button => button.removeEventListener('click', handleAnswer));
            };
            buttons.forEach(button => button.addEventListener('click', handleAnswer));
        });

        return {
            promise,
            cancel: () => cleanup()
        };
    }

    async function waitForMultipleChoice(correctIndex) {
        const { promise } = waitForAnswer(answerButtons);
        const selectedButton = await promise;
        return answerButtons.indexOf(selectedButton) === correctIndex;
    }

    return { configure, waitForAnswer, waitForMultipleChoice };
}
