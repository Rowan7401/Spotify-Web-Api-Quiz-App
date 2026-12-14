const WIKIPEDIA_API_URL = 'https://en.wikipedia.org/w/api.php';
const MAX_SEARCH_RESULTS = 4;
const MAX_CONTEXT_LENGTH = 6000;
const MAX_RETRIES = 2;
const MAX_RETRY_WAIT_MS = 30000;
const MIN_REQUEST_INTERVAL_MS = 1000;
const WIKIPEDIA_USER_AGENT = 'Spotistatify/1.0 (https://github.com/Rowan7401/Spotify-Web-Api-Quiz-App)';

const MUSIC_ENTITY = /\b(singer|songwriter|musician|rapper|band|musical group|recording artist|record producer|music producer|vocalist|composer)\b/i;

function normalizeText(value) {
    return value
        .normalize('NFKC')
        .replace(/[’‘]/g, "'")
        .toLocaleLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();
}

function getTitleBase(title) {
    return normalizeText(title.replace(/\s*\([^)]*\)\s*$/, ''));
}

function isPageResult(page) {
    return page
        && typeof page.title === 'string'
        && typeof page.extract === 'string'
        && !page.missing
        && !Object.hasOwn(page.pageprops || {}, 'disambiguation');
}

function getPageSections(extract) {
    const sections = [];
    let heading = null;
    let content = [];

    function saveSection() {
        const text = content.join('\n').trim();
        if (text) {
            sections.push({ heading, text });
        }
    }

    for (const line of extract.split(/\r?\n/)) {
        const wikiHeading = line.match(/^={2,6}\s*(.*?)\s*={2,6}$/);
        const nextHeading = wikiHeading?.[1]?.trim();

        if (nextHeading) {
            saveSection();
            heading = nextHeading;
            content = [];
        } else {
            content.push(line);
        }
    }

    saveSection();
    return sections;
}

function countMatches(text, pattern) {
    return [...text.matchAll(pattern)].length;
}

function scoreSection({ text }) {
    const wordCount = text.match(/[\p{L}\p{N}]+/gu)?.length || 1;
    const years = countMatches(text, /\b(?:1[5-9]\d{2}|20\d{2})\b/g);
    const numbers = countMatches(text, /\b\d+(?:[.,]\d+)*%?\b/g);
    const quotedPhrases = countMatches(text, /["“][^"”\n]{2,}["”]/g);
    const namedPhrases = countMatches(
        text,
        /\b[\p{Lu}][\p{L}'’-]*(?:\s+[\p{Lu}][\p{L}'’-]*)+\b/gu
    );
    const specificDetails = years * 3
        + Math.max(0, numbers - years)
        + quotedPhrases * 2
        + namedPhrases;

    return specificDetails / wordCount;
}

function truncateText(text, maxLength) {
    if (text.length <= maxLength) return text;
    const truncated = text.slice(0, maxLength);
    const sentenceBoundary = Math.max(
        truncated.lastIndexOf('. '),
        truncated.lastIndexOf('! '),
        truncated.lastIndexOf('? ')
    );

    return (sentenceBoundary > 0
        ? truncated.slice(0, sentenceBoundary + 1)
        : truncated).trimEnd();
}

function getRelevantExtract(extract, pageTitle) {
    const sections = getPageSections(extract);
    const introSection = sections.find(section => !section.heading);
    const intro = introSection?.text
        || extract.split(/\r?\n/).find(line => line.trim())?.trim()
        || '';
    const allSections = sections.filter(section => section.heading);
    const rankedSections = allSections
        .map((section, index) => ({ section, index, score: scoreSection(section) }))
        .sort((left, right) => right.score - left.score || left.index - right.index)
        .map((entry, index) => ({
            ...entry,
            rank: index + 1,
            score: Number(entry.score.toFixed(4))
        }));
    console.log('[Wikipedia] Section ranking:', {
        pageTitle,
        sections: rankedSections.map(({ section, rank, score }) => ({
            rank,
            heading: section.heading,
            score
        }))
    });
    const allParts = [
        intro,
        ...allSections.map(({ heading, text }) => `${heading}\n${text}`)
    ].filter(Boolean);
    const allText = allParts.join('\n\n').trim();

    if (allText.length <= MAX_CONTEXT_LENGTH) {
        const rankByIndex = new Map(rankedSections.map(({ index, rank, score }) =>
            [index, { rank, score }]
        ));
        return {
            sections: allSections.map((section, index) => ({
                ...section,
                ...rankByIndex.get(index)
            })),
            relevantText: allText || extract.slice(0, MAX_CONTEXT_LENGTH).trim()
        };
    }

    let remainingLength = MAX_CONTEXT_LENGTH - intro.length;
    const selectedSections = [];

    for (const { section, index, rank, score } of rankedSections) {
        const separatorLength = intro || selectedSections.length > 0 ? 2 : 0;
        const heading = `${section.heading}\n`;
        const textLength = remainingLength - separatorLength - heading.length;
        if (textLength <= 0) break;
        if (section.text.length > textLength && selectedSections.length > 0) continue;

        const selectedText = truncateText(section.text, textLength);
        if (!selectedText) continue;

        selectedSections.push({
            index,
            section: {
                ...section,
                text: selectedText,
                rank,
                score
            }
        });
        remainingLength -= separatorLength + heading.length + selectedText.length;
        if (selectedText.length < section.text.length) break;
    }

    const orderedSections = selectedSections
        .sort((left, right) => left.index - right.index)
        .map(({ section }) => section);
    const parts = [
        truncateText(intro, MAX_CONTEXT_LENGTH),
        ...orderedSections.map(({ heading, text }) => `${heading}\n${text}`)
    ].filter(Boolean);
    const relevantText = parts.join('\n\n').slice(0, MAX_CONTEXT_LENGTH).trim();

    return {
        sections: orderedSections,
        relevantText: relevantText || extract.slice(0, MAX_CONTEXT_LENGTH).trim()
    };
}

function retryDelay(response, attempt) {
    const retryAfter = response.headers?.get('retry-after');
    if (retryAfter) {
        const seconds = Number(retryAfter);
        if (Number.isFinite(seconds)) {
            return Math.max(0, seconds * 1000);
        }
        const date = Date.parse(retryAfter);
        if (Number.isFinite(date)) {
            return Math.max(0, date - Date.now());
        }
    }
    return 1000 * (2 ** attempt);
}

function isRetryableApiError(error) {
    return error?.code === 'maxlag' || error?.code === 'ratelimited';
}

function createPacedFetch(fetchImpl, sleepImpl) {
    let hasRequested = false;
    return async (...args) => {
        if (hasRequested) {
            await sleepImpl(MIN_REQUEST_INTERVAL_MS);
        }
        hasRequested = true;
        return fetchImpl(...args);
    };
}

async function requestWikipedia(params, fetchImpl, sleepImpl) {
    const url = new URL(WIKIPEDIA_API_URL);
    for (const [key, value] of Object.entries(params)) {
        url.searchParams.set(key, value);
    }
    url.searchParams.set('format', 'json');
    url.searchParams.set('origin', '*');
    url.searchParams.set('maxlag', '5');

    for (let attempt = 0; ; attempt += 1) {
        const response = await fetchImpl(url.toString(), {
            headers: {
                Accept: 'application/json',
                'User-Agent': WIKIPEDIA_USER_AGENT
            }
        });
        if (!response.ok) {
            const retryable = response.status === 429 || response.status === 503;
            const waitMs = retryDelay(response, attempt);
            if (retryable && attempt < MAX_RETRIES && waitMs <= MAX_RETRY_WAIT_MS) {
                await sleepImpl(waitMs);
                continue;
            }
            const error = new Error(`Wikipedia request failed (${response.status} ${response.statusText}).`);
            error.status = response.status;
            throw error;
        }

        const data = await response.json();
        if (!data || typeof data !== 'object' || Array.isArray(data)) {
            throw new Error('Wikipedia returned an invalid response.');
        }
        if (data.error) {
            const retryable = isRetryableApiError(data.error);
            const waitMs = retryDelay(response, attempt);
            if (retryable && attempt < MAX_RETRIES && waitMs <= MAX_RETRY_WAIT_MS) {
                await sleepImpl(waitMs);
                continue;
            }
            const error = new Error(`Wikipedia request failed: ${data.error.info || 'unknown API error'}`);
            error.status = data.error.code === 'ratelimited' ? 429 : 503;
            throw error;
        }
        return data;
    }
}

async function searchPages(query, fetchImpl, sleepImpl) {
    const data = await requestWikipedia({
        action: 'query',
        list: 'search',
        srsearch: query,
        srlimit: String(MAX_SEARCH_RESULTS)
    }, fetchImpl, sleepImpl);

    if (!Array.isArray(data.query?.search)) {
        throw new Error('Wikipedia returned an invalid search result.');
    }
    return data.query.search;
}

async function fetchPagesByTitles(titles, fetchImpl, sleepImpl) {
    const uniqueTitles = [...new Set(titles)];
    const pages = [];

    for (const title of uniqueTitles) {
        const data = await requestWikipedia({
            action: 'query',
            prop: 'extracts|pageprops',
            explaintext: '1',
            exlimit: '1',
            exsectionformat: 'wiki',
            redirects: '1',
            titles: title
        }, fetchImpl, sleepImpl);

        if (!data.query?.pages || typeof data.query.pages !== 'object') {
            throw new Error('Wikipedia returned an invalid page extract.');
        }
        pages.push(...Object.values(data.query.pages));
    }
    return pages;
}

function selectArtistPage(searchResults, pages, artist) {
    const artistName = normalizeText(artist.name);
    const titles = new Set(searchResults.map(result => result.title));
    const candidates = pages
        .filter(page => titles.has(page?.title))
        .map(page => {
            const validPage = isPageResult(page);
            const titleMatches = typeof page.title === 'string'
                && getTitleBase(page.title) === artistName;
            const extract = typeof page.extract === 'string' ? normalizeText(page.extract) : '';
            const mentionsArtist = extract.includes(artistName);
            const mentionsMusic = typeof page.extract === 'string' && MUSIC_ENTITY.test(page.extract);
            const rejectionReasons = [];

            if (!validPage) {
                rejectionReasons.push(Object.hasOwn(page?.pageprops || {}, 'disambiguation')
                    ? 'disambiguation_page'
                    : 'missing_or_invalid_extract');
            }
            if (!titleMatches) rejectionReasons.push('title_mismatch');
            if (!mentionsArtist) rejectionReasons.push('artist_name_not_in_extract');
            if (!mentionsMusic) rejectionReasons.push('music_role_not_in_extract');

            return {
                page,
                title: page.title,
                validPage,
                titleMatches,
                mentionsArtist,
                mentionsMusic,
                score: (titleMatches ? 4 : 0)
                    + (normalizeText(page.title) === artistName ? 1 : 0)
                    + (mentionsArtist ? 2 : 0)
                    + (mentionsMusic ? 2 : 0),
                rejectionReasons
            };
        })
        .sort((left, right) => right.score - left.score);
    const eligibleCandidates = candidates.filter(candidate => candidate.rejectionReasons.length === 0);
    const tied = eligibleCandidates[0]
        && eligibleCandidates[1]
        && eligibleCandidates[0].score === eligibleCandidates[1].score;
    const selectedCandidate = eligibleCandidates.length > 0 && !tied
        ? eligibleCandidates[0]
        : null;

    return {
        page: selectedCandidate?.page || null,
        diagnostics: {
            searchResultTitles: [...titles],
            candidates: candidates.map(({
                title,
                validPage,
                titleMatches,
                mentionsArtist,
                mentionsMusic,
                score,
                rejectionReasons
            }) => ({
                title,
                validPage,
                titleMatches,
                mentionsArtist,
                mentionsMusic,
                score,
                rejectionReasons
            })),
            tiedTopCandidates: Boolean(tied),
            selectedTitle: selectedCandidate?.title || null
        }
    };
}

function formatPage(page) {
    const { sections, relevantText } = getRelevantExtract(page.extract, page.title);
    return {
        title: page.title,
        pageId: page.pageid,
        sourceUrl: `https://en.wikipedia.org/?curid=${page.pageid}`,
        sections,
        relevantText
    };
}

export async function fetchWikipediaContext({
    artist,
    fetchImpl = globalThis.fetch,
    sleepImpl = milliseconds => new Promise(resolve => setTimeout(resolve, milliseconds))
}) {
    if (typeof artist?.name !== 'string' || !artist.name.trim()) {
        throw new Error('A Spotify artist name is required to search Wikipedia.');
    }
    if (typeof fetchImpl !== 'function') {
        throw new Error('A fetch implementation is required to contact Wikipedia.');
    }

    const pacedFetch = createPacedFetch(fetchImpl, sleepImpl);
    const searchResults = await searchPages(
        `"${artist.name.trim()}" musician OR singer OR band`,
        pacedFetch,
        sleepImpl
    );
    const candidateTitles = searchResults
        .filter(result => typeof result?.title === 'string'
            && getTitleBase(result.title) === normalizeText(artist.name))
        .map(result => result.title);
    const pages = await fetchPagesByTitles(candidateTitles, pacedFetch, sleepImpl);
    const artistMatch = selectArtistPage(searchResults, pages, artist);
    const artistPage = artistMatch.page;
    if (!artistPage) {
        return {
            isGrounded: false,
            artist: null,
            tracks: [],
            unmatchedTracks: [],
            diagnostics: artistMatch.diagnostics
        };
    }

    const formattedArtist = formatPage(artistPage);

    return {
        isGrounded: true,
        artist: {
            name: artist.name.trim(),
            spotifyId: artist.id || null,
            wikipedia: formattedArtist
        },
        tracks: [],
        unmatchedTracks: [],
        diagnostics: artistMatch.diagnostics
    };
}
