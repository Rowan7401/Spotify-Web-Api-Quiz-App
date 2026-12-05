'use strict';

const GET_ARTIST = `https://api.spotify.com/v1/artists/{{artistId}}`
const SEARCH_ARTISTS = 'https://api.spotify.com/v1/search';
const GET_ARTIST_TOP_TRACKS = `https://api.spotify.com/v1/artists/{id}/top-tracks?market=US`
//const GET_RELATED_ARTISTS = "https://api.spotify.com/v1/artists/{id}/related-artists"
const GET_TRACKS = "https://api.spotify.com/v1/tracks?market=US&ids={id}";
// const GET_TRACKS_ANALYSIS = "https://api.spotify.com/v1/audio-features/{id}";

const GET_ALBUMS = "https://api.spotify.com/v1/artists/{id}/albums?include_groups=album&market=US&limit=30&offset=5";

export const APIController = (function () {
    const workerTokenEndpoint = document.querySelector('meta[name="spotify-token-endpoint"]').content;
    const isLocalDevelopment = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
    const tokenEndpoint = isLocalDevelopment ? '/api/token' : workerTokenEndpoint;

    // private methods
    const _request = async (url, options) => {
        const response = await fetch(url, options);
        const responseText = await response.text();
        let data;

        try {
            data = responseText ? JSON.parse(responseText) : {};
        } catch (error) {
            if (!response.ok) {
                throw new Error(`Spotify API request failed (${response.status} ${response.statusText}).`);
            }
            throw new Error('Spotify returned an invalid response.');
        }

        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('Spotify returned an invalid response.');
        }

        if (!response.ok) {
            const apiMessage = data.error?.message || data.error_description || data.error;
            const detail = typeof apiMessage === 'string' ? `: ${apiMessage}` : '';
            throw new Error(`Spotify API request failed (${response.status} ${response.statusText})${detail}.`);
        }

        return data;
    }

    const _getToken = async () => {

        const data = await _request(tokenEndpoint, {
            method: 'POST'
        });

        if (typeof data.access_token !== 'string' || !data.access_token) {
            throw new Error('Spotify did not return an access token.');
        }
        return data.access_token;
    }

    const _getArtist = async (token, artistId) => {
        const url = GET_ARTIST.replace("{{artistId}}", artistId);
        return _request(url, {
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + token }
        });
    }

    const _searchArtists = async (token, query) => {
        const searchTerm = typeof query === 'string' ? query.trim() : '';
        if (!searchTerm) {
            throw new Error('Enter an artist name to search.');
        }

        const url = new URL(SEARCH_ARTISTS);
        url.searchParams.set('q', searchTerm);
        url.searchParams.set('type', 'artist');
        url.searchParams.set('limit', '10');

        const data = await _request(url.toString(), {
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + token }
        });

        if (!Array.isArray(data.artists?.items)) {
            throw new Error('Spotify returned an invalid artist search result.');
        }
        return data.artists.items;
    }

    const _getArtistTopTracks = async (token, artistId) => {
        var url = GET_ARTIST_TOP_TRACKS;
        url = url.replace("{id}", artistId);
        return _request(url, {
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + token }
        });
    }

    // const _getRelatedArtists = async (token, artistId) => {
    //     var url = GET_RELATED_ARTISTS;
    //     url = url.replace("{id}", artistId);
    //     const result = await fetch(`${url}`, {
    //         method: 'GET',
    //         headers: { 'Authorization': 'Bearer ' + token }
    //     });

    //     const data = await result.json();

    //     return data;
    // }

    const _getTracks = async (token, tracksId) => {
        var url = GET_TRACKS;
        url = url.replace("{id}", tracksId);
        return _request(url, {
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + token }
        });
    }

    // const _getTracksAnalysis = async (token, tracksId) => {
    //     var url = GET_TRACKS_ANALYSIS;
    //     url = url.replace("{id}", tracksId);
    //     const result = await fetch(`${url}`, {
    //         method: 'GET',
    //         headers: { 'Authorization': 'Bearer ' + token }
    //     });

    //     const data = await result.json();

    //     return data;
    // }

    const _getArtistAlbums = async (token, artistId) => {
        var url = GET_ALBUMS;
        url = url.replace("{id}", artistId);
        const data = await _request(url, {
            method: 'GET',
            headers: { 'Authorization': 'Bearer ' + token }
        });

        if (!Array.isArray(data.items)) {
            throw new Error('Spotify returned an invalid album list.');
        }
        return data;
    }

    return {
        getToken() {
            return _getToken();
        },
        getArtist(token, artistId) {
            return _getArtist(token, artistId);
        },
        searchArtists(token, query) {
            return _searchArtists(token, query);
        },
        getArtistTopTracks(token, artistId) {
            return _getArtistTopTracks(token, artistId);
        },
        // getRelatedArtists(token, artistId) {
        //     return _getRelatedArtists(token, artistId);
        // },
        // getTracksAnalysis(token, tracksId) {
        //     return _getTracksAnalysis(token, tracksId);
        // },
        getArtistAlbums(token, artistId) {
            return _getArtistAlbums(token, artistId);
        },
        getTracks(token, tracksId) {
            return _getTracks(token, tracksId);
        }
    }
})();
