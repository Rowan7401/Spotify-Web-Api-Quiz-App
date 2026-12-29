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
    elements,
    onReturnToArtistSelection,
    onReturnToGameModes
}) {
    let dismissHandler = null;
    let artistActionHandler = null;
    let modeActionHandler = null;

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

    function hidePopupActions() {
        if (artistActionHandler) {
            elements.popupExitButton.removeEventListener('click', artistActionHandler);
            artistActionHandler = null;
        }
        elements.popupExitButton.classList.remove('active');
        if (modeActionHandler) {
            elements.popupModeButton.removeEventListener('click', modeActionHandler);
            modeActionHandler = null;
        }
        elements.popupModeButton.classList.remove('active');
    }

    function showArtistAction(label) {
        elements.popupExitButton.textContent = label;
        artistActionHandler = () => {
            hidePopupActions();
            onReturnToArtistSelection();
        };
        elements.popupExitButton.addEventListener('click', artistActionHandler);
        elements.popupExitButton.classList.add('active');
    }

    function showModeAction(label) {
        elements.popupModeButton.textContent = label;
        modeActionHandler = () => {
            hidePopupActions();
            onReturnToGameModes();
        };
        elements.popupModeButton.addEventListener('click', modeActionHandler);
        elements.popupModeButton.classList.add('active');
    }

    function dismissAfter(onDismiss) {
        const handleDismiss = () => {
            elements.dismissButton.removeEventListener('click', handleDismiss);
            dismissHandler = null;
            hidePopupActions();
            elements.popup.classList.remove('active');
            onDismiss();
        };
        if (dismissHandler) {
            elements.dismissButton.removeEventListener('click', dismissHandler);
        }
        dismissHandler = handleDismiss;
        elements.dismissButton.addEventListener('click', handleDismiss);
    }

    function stop() {
        if (dismissHandler) {
            elements.dismissButton.removeEventListener('click', dismissHandler);
            dismissHandler = null;
        }
        hidePopupActions();
        elements.popup.classList.remove('active');
        setMatchingAnswerKey(null);
    }

    function showHotStreak({ correctAnswers = null, onNext, onFinish }) {
        hidePopupActions();
        showModeAction('Choose different gamemode');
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
        hidePopupActions();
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

        showModeAction('Quit Test');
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
        hidePopupActions();
        showArtistAction('Choose a different artist');
        showModeAction('Choose different gamemode');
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

    function showAiTrivia({ question, correct, isFinalQuestion, onNext, onFinish }) {
        hidePopupActions();
        setMatchingAnswerKey(null);
        elements.matchingGame.classList.remove('active');
        elements.popup.classList.add('active');
        elements.icon.textContent = correct ? '✅' : '❌';
        elements.title.textContent = correct ? 'Correct!' : 'Not quite!';
        elements.score.replaceChildren();

        const explanation = document.createElement('p');
        explanation.textContent = question.explanation;
        elements.score.append(explanation);

        if (typeof question.sourceQuote === 'string') {
            const sourceQuote = document.createElement('blockquote');
            sourceQuote.textContent = `"${question.sourceQuote}"`;
            elements.score.append(sourceQuote);
        }

        if (typeof question.source?.url === 'string'
            && question.source.url.startsWith('https://en.wikipedia.org/')) {
            const sourceLink = document.createElement('a');
            sourceLink.href = question.source.url;
            sourceLink.target = '_blank';
            sourceLink.rel = 'noopener noreferrer';
            sourceLink.textContent = `Source: ${question.source.title || 'Wikipedia'}`;
            elements.score.append(sourceLink);
        }

        if (isFinalQuestion) {
            const score = getScore();
            elements.title.textContent = `Story trivia complete: ${score.correct}/${score.correct + score.incorrect}`;
            elements.dismissButton.textContent = 'Finish';
            dismissAfter(() => {
                elements.question.classList.remove('active');
                elements.resetPage.classList.add('active');
                updateState({ phase: 'complete' });
                onFinish();
            });
            return;
        }

        showModeAction('Quit Story Trivia');
        elements.dismissButton.textContent = 'Next Question';
        dismissAfter(() => {
            elements.score.replaceChildren();
            updateState({ questionSkipped: false });
            onNext();
        });
    }

    return { showHotStreak, showFullTest, showChooseQuestion, showAiTrivia, stop };
}
