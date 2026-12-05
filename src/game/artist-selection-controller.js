import { getArtistGenres } from '../utils/artist-genres.js';

const POPULARITY_COMPARISON_GENRES = Object.freeze([
    { label: 'Rock', query: 'rock' },
    { label: 'Pop', query: 'pop' },
    { label: 'Rap', query: 'rap' },
    { label: 'Trap', query: 'trap' },
    { label: 'EDM', query: 'electronic' },
    { label: 'Country', query: 'country' },
    { label: 'R&B', query: 'r&b' }
]);
const COMPARISON_ARTIST_COUNT = 5;
const MINIMUM_COMPARISON_ARTISTS = 3;

async function searchPopularityArtistsByGenre({ api, token, artist, genre }) {
    try {
        const escapedGenre = genre.query
            .replaceAll('\\', '\\\\')
            .replaceAll('"', '\\"');
        const results = await api.searchArtists(token, `genre:"${escapedGenre}"`);
        const candidates = getPopularityArtistCandidates(results, artist);
        if (candidates.length >= MINIMUM_COMPARISON_ARTISTS) {
            return candidates;
        }
        console.info(
            `Spotify returned too few popular artists for the ${genre.label} genre; trying another genre.`
        );
    } catch (error) {
        console.error(`Unable to search for ${genre.label} artists:`, error);
    }

    return null;
}

export function getPopularityArtistCandidates(artists, selectedArtist) {
    const selectedName = typeof selectedArtist?.name === 'string'
        ? selectedArtist.name.trim().toLocaleLowerCase()
        : '';
    const seenIds = new Set();
    const seenNames = new Set(selectedName ? [selectedName] : []);

    return (Array.isArray(artists) ? artists : [])
        .filter(candidate => {
            const name = typeof candidate?.name === 'string' ? candidate.name.trim() : '';
            const nameKey = name.toLocaleLowerCase();
            if (typeof candidate?.id !== 'string'
                || !candidate.id
                || candidate.id === selectedArtist?.id
                || !name
                || !Number.isFinite(candidate.popularity)
                || candidate.popularity <= 0
                || seenIds.has(candidate.id)
                || seenNames.has(nameKey)) {
                return false;
            }

            seenIds.add(candidate.id);
            seenNames.add(nameKey);
            return true;
        })
        .map(candidate => ({
            id: candidate.id,
            label: candidate.name.trim(),
            popularity: candidate.popularity
        }))
        .sort((left, right) => right.popularity - left.popularity)
        .slice(0, COMPARISON_ARTIST_COUNT);
}

export async function loadPopularityArtistCandidates({
    api,
    token,
    artist,
    random = Math.random
}) {
    const artistGenres = getArtistGenres(artist)
        .map(query => ({ label: query, query }));
    const seenArtistGenres = new Set(
        artistGenres.map(genre => genre.query.toLocaleLowerCase())
    );

    for (const genre of artistGenres) {
        const candidates = await searchPopularityArtistsByGenre({
            api,
            token,
            artist,
            genre
        });
        if (candidates) {
            return { popularityArtists: candidates };
        }
    }

    const availableGenres = POPULARITY_COMPARISON_GENRES.filter(
        genre => !seenArtistGenres.has(genre.query.toLocaleLowerCase())
    );
    while (availableGenres.length > 0) {
        const genreIndex = Math.floor(random() * availableGenres.length);
        const genre = availableGenres.splice(genreIndex, 1)[0];
        const candidates = await searchPopularityArtistsByGenre({
            api,
            token,
            artist,
            genre
        });
        if (candidates) {
            return { popularityArtists: candidates };
        }
    }

    console.error('No searched genre returned enough popular artists for ranking.');
    return { popularityArtists: [] };
}

export function createArtistSelectionController({
    api,
    ui,
    artistSearchInput,
    artistSearchResults,
    questionChoices,
    answerButtons,
    chooseQuestionButtons,
    checkboxes,
    onSelectionChanged
}) {
    let token;
    let searchTimeout;
    let searchRequestId = 0;
    let lastSearchQuery = '';

    function initialize() {
        document.querySelector('.dropdown').classList.add('active');
        ui.setArtistSearchResults([]);
        document.querySelector('.reset-page').classList.remove('active');
        questionChoices.forEach(choice => { choice.style.display = 'none'; });
        chooseQuestionButtons.forEach(button => { button.style.display = 'none'; });
        checkboxes.forEach(checkbox => {
            checkbox.checked = false;
            checkbox.parentNode.style.display = 'none';
        });
        answerButtons.forEach(button => { button.style.display = 'none'; });
    }

    async function loadArtists() {
        initialize();
        try {
            token = await api.getToken();
            ui.storeToken(token);
            ui.showStatus('');
        } catch (error) {
            ui.showStatus(`Unable to connect to Spotify. ${error.message}`, true);
        }
    }

    async function selectArtist(artistId) {
        if (!artistId) {
            return;
        }

        onSelectionChanged(false);
        ui.showStatus('Loading artist details...');
        try {
            const selectedArtist = await api.getArtist(token, artistId);
            if (!selectedArtist || typeof selectedArtist !== 'object') {
                throw new Error('Spotify returned an invalid artist response.');
            }
            const artistGenres = getArtistGenres(selectedArtist);

            const popularityArtistsPromise = loadPopularityArtistCandidates({
                api,
                token,
                artist: { ...selectedArtist, genres: artistGenres }
            });
            let topTracksResponse = { tracks: [] };
            try {
                topTracksResponse = await api.getArtistTopTracks(token, artistId);
            } catch (error) {
                console.error('Unable to load Spotify top tracks:', error);
            }
            const topTracks = Array.isArray(topTracksResponse?.tracks)
                ? topTracksResponse.tracks
                : [];

            const tracksId = topTracks.filter(track => track?.id)
                .slice(0, 10)
                .map(track => track.id)
                .join('%2C');
            let topTenResponse = { tracks: [] };
            if (tracksId) {
                try {
                    topTenResponse = await api.getTracks(token, tracksId);
                } catch (error) {
                    console.error('Unable to load Spotify track details:', error);
                }
            }

            let albumsResponse = { items: [] };
            try {
                albumsResponse = await api.getArtistAlbums(token, artistId);
            } catch (error) {
                console.error('Unable to load Spotify albums:', error);
            }
            const albums = Array.isArray(albumsResponse?.items)
                ? albumsResponse.items.filter(album => album && typeof album === 'object')
                : [];
            const { popularityArtists } = await popularityArtistsPromise;

            const selection = {
                artist: {
                    ...selectedArtist,
                    name: selectedArtist.name || 'this artist',
                    genres: artistGenres
                },
                artistTopTracks: { tracks: topTracks },
                artistTopTen: {
                    tracks: Array.isArray(topTenResponse?.tracks) ? topTenResponse.tracks : []
                },
                artistAlbums: { ...albumsResponse, items: albums },
                albums,
                popularityArtists
            };

            ui.createArtistImage(ui.getImageUrl(selection.artist.images), selection.artist.name);
            document.querySelector('.dropdown').classList.remove('active');
            document.querySelector('.artist-detail').classList.add('active');
            document.querySelector('.chooseGame').classList.add('active');
            document.getElementById('prompt-title').style.display = 'none';
            onSelectionChanged(true, selection);
            ui.showStatus('');
        } catch (error) {
            ui.showStatus(`Unable to load this artist. ${error.message}`, true);
        }
    }

    function resetSelection() {
        clearTimeout(searchTimeout);
        searchRequestId += 1;
        lastSearchQuery = '';
        onSelectionChanged(false);
        artistSearchInput.value = '';
        ui.setArtistSearchResults([]);
        const fields = ui.inputField();
        fields.ArtistDetail.replaceChildren();
        fields.AlbumDetail.replaceChildren();
        document.querySelector('.dropdown').classList.add('active');
        document.querySelector('.artist-detail').classList.remove('active');
        document.querySelector('.album-detail').classList.remove('active');
        document.querySelector('.chooseGame').classList.remove('active');
        document.getElementById('prompt-title').style.display = '';
        ui.showStatus('');
    }
    async function searchArtists(query) {
        const searchTerm = query.trim();
        if (!searchTerm || searchTerm === lastSearchQuery) {
            return;
        }
        if (!token) {
            ui.showStatus('Spotify is still connecting. Try searching again in a moment.', true);
            return;
        }

        lastSearchQuery = searchTerm;
        const requestId = ++searchRequestId;
        ui.showStatus('Searching Spotify...');
        try {
            const results = await api.searchArtists(token, searchTerm);
            if (requestId !== searchRequestId) {
                return;
            }
            const artists = results.filter(artist => typeof artist?.id === 'string'
                && typeof artist.name === 'string');
            ui.setArtistSearchResults(artists);

            if (artists.length === 0) {
                ui.showStatus(`No Spotify artists found for "${searchTerm}".`);
                return;
            }
            ui.showStatus(`Found ${artists.length} artists. Choose one below.`);
        } catch (error) {
            if (requestId === searchRequestId) {
                lastSearchQuery = '';
                ui.showStatus(`Unable to search Spotify artists. ${error.message}`, true);
            }
        }
    }

    function handleSearchInput() {
        clearTimeout(searchTimeout);
        searchRequestId += 1;
        lastSearchQuery = '';

        const query = artistSearchInput.value.trim();
        if (!query) {
            ui.setArtistSearchResults([]);
            ui.showStatus('');
            return;
        }

        searchTimeout = setTimeout(() => searchArtists(query), 300);
    }

    function handleSearchBlur() {
        clearTimeout(searchTimeout);
        searchArtists(artistSearchInput.value);
    }

    artistSearchResults.addEventListener('click', event => {
        const result = event.target.closest?.('[data-artist-id]');
        if (result && artistSearchResults.contains(result)) {
            selectArtist(result.dataset.artistId);
        }
    });
    artistSearchInput.addEventListener('input', handleSearchInput);
    artistSearchInput.addEventListener('blur', handleSearchBlur);

    return { loadArtists, selectArtist, resetSelection };
}
