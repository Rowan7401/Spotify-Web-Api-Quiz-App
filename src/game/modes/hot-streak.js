import { QUESTION_IDS } from '../question-catalog.js';
import { getArtistGenres } from '../../utils/artist-genres.js';

export const HOT_STREAK_QUESTION_IDS = Object.freeze([
    QUESTION_IDS.FOLLOWERS,
    QUESTION_IDS.ARTIST_POPULARITY_RANKING,
    QUESTION_IDS.GENRES,
    QUESTION_IDS.TOP_TRACKS,
    QUESTION_IDS.TRACK_RELEASE,
    QUESTION_IDS.TRACK_LENGTH,
    QUESTION_IDS.TRACK_POPULARITY,
    QUESTION_IDS.ALBUM_COUNT,
    QUESTION_IDS.ALBUM_TRACK_COUNT,
    QUESTION_IDS.ALBUM_RELEASE
]);

export function selectHotStreakQuestion(random = Math.random, artist) {
    const questionIds = getArtistGenres(artist).length > 0
        ? HOT_STREAK_QUESTION_IDS
        : HOT_STREAK_QUESTION_IDS.filter(questionId => questionId !== QUESTION_IDS.GENRES);
    return questionIds[Math.floor(random() * questionIds.length)];
}
