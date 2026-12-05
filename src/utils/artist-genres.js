export function getArtistGenres(artist) {
    const seenGenres = new Set();
    return (Array.isArray(artist?.genres) ? artist.genres : [])
        .filter(genre => typeof genre === 'string')
        .map(genre => genre.trim())
        .filter(genre => {
            const key = genre.toLocaleLowerCase();
            if (!genre || seenGenres.has(key)) {
                return false;
            }
            seenGenres.add(key);
            return true;
        });
}
