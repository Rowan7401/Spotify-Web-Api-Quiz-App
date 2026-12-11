import { APIController } from '../api/spotify-api.js';
import { getAiTrivia } from '../api/ai-trivia-api.js';
import { UIController } from '../ui/ui-controller.js';
import { createAnswerController } from './answer-controller.js';
import { createArtistSelectionController } from './artist-selection-controller.js';
import { createStore } from './store.js';
import { createFeedbackController } from './feedback-controller.js';
import { setupQuestion } from './question-catalog.js';
import { PopularityMatchingQuestion } from './question-inputs/popularity-matching.js';
import { CHOOSE_QUESTION_BUTTONS } from './modes/choose-question.js';
import { createChooseQuestionController } from './modes/choose-question-controller.js';
import { createFullTestController } from './modes/full-test-controller.js';
import { createHotStreakController } from './modes/hot-streak-controller.js';
import { createAiTriviaController } from './modes/ai-trivia-controller.js';

const gameStore = createStore({
    score: { correct: 0, incorrect: 0 },
    artistSelected: false,
    mode: null,
    phase: 'artist-selection',
    questionIndex: 0,
    isFinalQuestion: false,
    questionSkipped: false
});

const elements = {
    artistSearchInput: document.getElementById('artist-search-input'),
    artistSearchResults: document.getElementById('artist-search-results'),
    questionChoices: ['q1', 'q2', 'q3', 'q4'].map(id => document.getElementById(id)),
    answerButtons: ['Abtn', 'Bbtn', 'Cbtn', 'Dbtn'].map(id => document.getElementById(id)),
    checkboxes: [1, 2, 3, 4].map(index => document.getElementById(`checkbox${index}`)),
    chooseQuestionButtons: CHOOSE_QUESTION_BUTTONS.map(({ buttonId, questionId }) => ({
        button: document.getElementById(buttonId),
        questionId
    })),
    submitButton: document.getElementById('submit'),
    resetButton: document.getElementById('reset-btn'),
    popupExitButton: document.getElementById('popup-exit-btn'),
    popupModeButton: document.getElementById('popup-mode-btn'),
    selectArtistButton: document.getElementById('select-artist-btn'),
    playAgainButton: document.getElementById('play-again-btn'),
    hotStreakButton: document.getElementById('hsbtn'),
    fullTestButton: document.getElementById('testbtn'),
    chooseModeButton: document.getElementById('chbtn'),
    aiTriviaButton: document.getElementById('ai-trivia-btn'),
    chooseGame: document.querySelector('.chooseGame'),
    chooseQuestion: document.querySelector('.chooseQ-game'),
    question: document.querySelector('.question'),
    qbox: document.querySelector('.qbox'),
    matchingGame: document.querySelector('.matching-game'),
    artistDetail: document.querySelector('.artist-detail'),
    albumDetail: document.querySelector('.album-detail'),
    popup: document.querySelector('.popup-center'),
    title: document.getElementById('popup-title'),
    icon: document.getElementById('fire'),
    score: document.getElementById('score'),
    dismissButton: document.getElementById('dismiss-popup-btn'),
    resetPage: document.querySelector('.reset-page'),
    matchingAnswerKey: document.getElementById('matching-answer-key')
};

let selectedArtistData = null;
let randomAlbumIndex;

function updateState(updates) {
    gameStore.update(state => ({ ...state, ...updates }));
}

function getScore() {
    return gameStore.getState().score;
}

function recordAnswer(isCorrect) {
    const score = getScore();
    const scoreKey = isCorrect ? 'correct' : 'incorrect';
    updateState({ score: { ...score, [scoreKey]: score[scoreKey] + 1 } });
}

function resetScore() {
    updateState({ score: { correct: 0, incorrect: 0 } });
}

function getQuestionContext() {
    if (!selectedArtistData) {
        throw new Error('Choose an artist before starting a game.');
    }
    return {
        ui: UIController,
        ...selectedArtistData,
        albumIndex: randomAlbumIndex,
        recordAnswer
    };
}

function selectAlbum() {
    const albums = selectedArtistData?.albums ?? [];
    if (albums.length === 0) {
        randomAlbumIndex = undefined;
        UIController.removeAlbumImage();
        return;
    }

    randomAlbumIndex = Math.floor(Math.random() * albums.length);
    const album = albums[randomAlbumIndex];
    UIController.createAlbumImage(UIController.getImageUrl(album.images), album.name);
}

function hideMatchingAnswerKey() {
    elements.matchingAnswerKey.replaceChildren();
    elements.matchingAnswerKey.classList.remove('active');
}

const answerController = createAnswerController(elements);
const artistSelectionController = createArtistSelectionController({
    api: APIController,
    ui: UIController,
    artistSearchInput: elements.artistSearchInput,
    artistSearchResults: elements.artistSearchResults,
    questionChoices: elements.questionChoices,
    answerButtons: elements.answerButtons,
    chooseQuestionButtons: elements.chooseQuestionButtons.map(({ button }) => button),
    checkboxes: elements.checkboxes,
    onSelectionChanged(isSelected, selection) {
        if (selection) {
            selectedArtistData = selection;
        } else {
            selectedArtistData = null;
        }
        updateState({ artistSelected: isSelected });
    }
});

const feedbackController = createFeedbackController({
    ui: UIController,
    getScore,
    getState: gameStore.getState,
    updateState,
    elements,
    onReturnToArtistSelection: returnToArtistSelection,
    onReturnToGameModes: returnToGameModes
});

const sharedModeDependencies = {
    ui: UIController,
    answer: answerController,
    feedback: feedbackController,
    elements,
    getQuestionContext,
    setupQuestion,
    recordAnswer,
    getScore,
    getState: gameStore.getState,
    updateState,
    selectAlbum,
    matchingQuestion: PopularityMatchingQuestion
};

const chooseQuestionController = createChooseQuestionController({
    ...sharedModeDependencies,
    buttons: elements.chooseQuestionButtons
});
const hotStreakController = createHotStreakController(sharedModeDependencies);
const fullTestController = createFullTestController(sharedModeDependencies);
const aiTriviaController = createAiTriviaController({
    api: { getAiTrivia },
    ui: UIController,
    answer: answerController,
    feedback: feedbackController,
    elements,
    getQuestionContext,
    recordAnswer,
    updateState
});

function showGameModes() {
    elements.chooseGame.classList.add('active');
    elements.chooseQuestion.classList.remove('active');
    elements.question.classList.remove('active');
    elements.qbox.classList.remove('active');
    elements.matchingGame.classList.remove('active');
    elements.resetPage.classList.remove('active');
}

function startMode(mode) {
    if (!gameStore.getState().artistSelected) {
        alert('You need to choose an artist first.');
        return;
    }

    resetScore();
    updateState({
        mode,
        phase: 'question',
        questionIndex: 0,
        isFinalQuestion: false,
        questionSkipped: false
    });
    elements.chooseGame.classList.remove('active');
    elements.question.classList.add('active');
    elements.resetPage.classList.remove('active');
    elements.score.textContent = '';
    hideMatchingAnswerKey();

    if (mode === 'hot-streak') {
        hotStreakController.start();
    } else if (mode === 'full-test') {
        fullTestController.start();
    } else if (mode === 'ai-trivia') {
        void aiTriviaController.start();
    } else {
        elements.chooseQuestion.classList.add('active');
        chooseQuestionController.start();
    }
}

function playAgain() {
    const { mode } = gameStore.getState();
    if (!mode) {
        showGameModes();
        return;
    }
    startMode(mode);
}

function returnToArtistSelection() {
    stopCurrentGame();
    resetGameplayViews();
    elements.chooseGame.classList.remove('active');
    updateState({
        artistSelected: false,
        mode: null,
        phase: 'artist-selection',
        questionIndex: 0,
        isFinalQuestion: false,
        questionSkipped: false
    });
    artistSelectionController.resetSelection();
}

function stopCurrentGame() {
    chooseQuestionController.stop();
    hotStreakController.stop();
    fullTestController.stop();
    aiTriviaController.stop();
    answerController.cancelPendingAnswers();
    feedbackController.stop();
    PopularityMatchingQuestion.stop();
}

function resetGameplayViews() {
    resetScore();
    elements.chooseQuestion.classList.remove('active');
    elements.question.classList.remove('active');
    elements.qbox.classList.remove('active');
    elements.matchingGame.classList.remove('active');
    elements.resetPage.classList.remove('active');
    elements.score.textContent = '';
    hideMatchingAnswerKey();
    UIController.removeAlbumImage();
    elements.albumDetail.classList.remove('active');
}

function returnToGameModes() {
    stopCurrentGame();
    resetGameplayViews();
    updateState({
        mode: null,
        phase: 'game-modes',
        questionIndex: 0,
        isFinalQuestion: false,
        questionSkipped: false
    });
    elements.chooseGame.classList.add('active');
}

elements.resetButton.addEventListener('click', returnToArtistSelection);
elements.selectArtistButton.addEventListener('click', returnToArtistSelection);
elements.hotStreakButton.addEventListener('click', () => startMode('hot-streak'));
elements.fullTestButton.addEventListener('click', () => startMode('full-test'));
elements.chooseModeButton.addEventListener('click', () => startMode('choose-question'));
elements.aiTriviaButton.addEventListener('click', () => startMode('ai-trivia'));
elements.playAgainButton.addEventListener('click', playAgain);

document.getElementById('prompt').textContent = 'Choose your quiz game mode';
artistSelectionController.loadArtists();
