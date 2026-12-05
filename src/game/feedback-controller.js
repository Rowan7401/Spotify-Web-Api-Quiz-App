const GRADE_THRESHOLDS = [
    [0.93, 'A'], [0.90, 'A-'], [0.87, 'B+'], [0.84, 'B'], [0.80, 'B-'],
    [0.77, 'C+'], [0.74, 'C'], [0.70, 'C-'], [0.67, 'D+'], [0.64, 'D'],
    [0.60, 'D-']
];

export function createFeedbackController({
    ui,
    getScore,
    getState,
    updateState,
    elements
}) {
    function getGrade(percentage) {
        return GRADE_THRESHOLDS.find(([threshold]) => percentage >= threshold)?.[1] ?? 'F';
    }

    function setMatchingAnswerKey(correctAnswers) {
        elements.matchingAnswerKey.replaceChildren();
        elements.matchingAnswerKey.classList.toggle(
            'active',
            Array.isArray(correctAnswers) && correctAnswers.length > 0
        );
        if (!Array.isArray(correctAnswers)) {
            return;
        }

        const answersByScore = new Map();
        correctAnswers.forEach(({ popularity, label }) => {
            if (!answersByScore.has(popularity)) {
                answersByScore.set(popularity, []);
            }
            answersByScore.get(popularity).push(label);
        });
        answersByScore.forEach((labels, popularity) => {
            const answer = document.createElement('li');
            const scoreLabel = labels.length > 1 ? `${popularity} (x${labels.length})` : popularity;
            answer.textContent = `${scoreLabel} - ${labels.join(', ')}`;
            elements.matchingAnswerKey.append(answer);
        });
    }

    function dismissAfter(onDismiss) {
        const handleDismiss = () => {
            elements.dismissButton.removeEventListener('click', handleDismiss);
            elements.popup.classList.remove('active');
            onDismiss();
        };
        elements.dismissButton.addEventListener('click', handleDismiss);
    }

    function showHotStreak({ correctAnswers = null, onNext, onFinish }) {
        const score = getScore();
        elements.popup.classList.add('active');
        setMatchingAnswerKey(correctAnswers);
        ui.appendScore(` Hot Streak of ${score.correct}!`);
        if (score.incorrect !== 0) {
            elements.score.textContent = `Final Score: Hot Streak of ${score.correct}!`;
            elements.dismissButton.textContent = 'Dismiss';
            elements.title.textContent = score.correct < 5
                ? '🧊Game Over!🧊 Cold round...'
                : '🔥Game Over!🔥 You were on fire!';
            dismissAfter(() => {
                setMatchingAnswerKey(null);
                onFinish();
            });
            return;
        }

        elements.dismissButton.textContent = 'Next Question';
        elements.title.textContent = getState().questionSkipped ? 'Question skipped' : 'Correct!!';
        dismissAfter(() => {
            setMatchingAnswerKey(null);
            onNext();
        });
    }

    function showFullTest({ correctAnswers = null, onNext, onFinish }) {
        const score = getScore();
        const state = getState();
        const total = score.correct + score.incorrect;
        const percentageRaw = total === 0 ? 0 : score.correct / total;
        const percentage = Math.round(percentageRaw * 10000) / 100;

        elements.popup.classList.add('active');
        elements.matchingGame.classList.remove('active');
        setMatchingAnswerKey(correctAnswers);
        ui.appendScore(` Score: ${score.correct}/${total} answered`);
        if (state.questionSkipped) {
            elements.title.textContent = 'Question skipped';
            elements.icon.textContent = 'ℹ️';
        }

        if (state.isFinalQuestion) {
            elements.title.textContent = total === 0
                ? 'No score: Spotify did not provide data for any questions.'
                : ` Grade: [${getGrade(percentageRaw)}] Final score: ${percentage}%`;
            if (state.questionSkipped && total > 0) {
                elements.title.textContent += ' (question skipped)';
            }
            elements.dismissButton.textContent = 'Dismiss';
            dismissAfter(() => {
                elements.matchingGame.classList.remove('active');
                setMatchingAnswerKey(null);
                elements.question.classList.remove('active');
                elements.resetPage.classList.add('active');
                updateState({ questionSkipped: false, phase: 'complete' });
                onFinish();
            });
            return;
        }

        elements.dismissButton.textContent = 'Next Question';
        dismissAfter(() => {
            elements.matchingGame.classList.remove('active');
            setMatchingAnswerKey(null);
            ui.removeAlbumImage();
            elements.score.textContent = '';
            updateState({ questionSkipped: false });
            onNext();
        });
    }

    function showChooseQuestion({ correct, correctAnswers = null, onNext }) {
        elements.popup.classList.add('active');
        setMatchingAnswerKey(correctAnswers);
        ui.appendScore(` Score ${getScore().correct} / ${getScore().incorrect + getScore().correct}!`);

        if (getState().questionSkipped) {
            elements.title.textContent = 'Question skipped';
            elements.icon.textContent = 'ℹ️';
        } else {
            elements.title.textContent = correct ? 'Correct!!' : 'Incorrect!!';
            elements.icon.textContent = correct ? '✅' : '❌';
        }
        elements.dismissButton.textContent = 'Next Question';
        dismissAfter(() => {
            elements.score.textContent = '';
            ui.removeAlbumImage();
            elements.matchingGame.classList.remove('active');
            setMatchingAnswerKey(null);
            elements.question.classList.remove('active');
            elements.chooseQuestion.classList.add('active');
            updateState({ questionSkipped: false });
            onNext();
        });
    }

    return { showHotStreak, showFullTest, showChooseQuestion };
}
