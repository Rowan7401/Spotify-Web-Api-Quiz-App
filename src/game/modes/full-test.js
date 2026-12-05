import { QUESTION_IDS } from '../question-catalog.js';

export const FULL_TEST_QUESTION_IDS = Object.freeze([
    QUESTION_IDS.ARTIST_POPULARITY_RANKING,
    QUESTION_IDS.FOLLOWERS,
    QUESTION_IDS.GENRES,
    QUESTION_IDS.TOP_TRACKS,
    QUESTION_IDS.TRACK_RELEASE,
    QUESTION_IDS.TRACK_LENGTH,
    QUESTION_IDS.SONG_POPULARITY_RANKING,
    QUESTION_IDS.ALBUM_COUNT,
    QUESTION_IDS.ALBUM_TRACK_COUNT,
    QUESTION_IDS.ALBUM_RELEASE,
    QUESTION_IDS.SONG_POPULARITY_RANKING,
    QUESTION_IDS.TRACK_RELEASE,
    QUESTION_IDS.ALBUM_TRACK_COUNT,
    QUESTION_IDS.ALBUM_RELEASE
]);

export function getFullTestQuestionIds(includeGenreQuestion = true) {
    return includeGenreQuestion
        ? FULL_TEST_QUESTION_IDS
        : FULL_TEST_QUESTION_IDS.filter(questionId => questionId !== QUESTION_IDS.GENRES);
}

export function getFullTestQuestion(questionIndex, includeGenreQuestion = true) {
    return getFullTestQuestionIds(includeGenreQuestion)[questionIndex] ?? null;
}
