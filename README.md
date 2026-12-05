# Spotify-Web-Api-Quiz-App
Summer Project 2022

I made an easy web api app that allowed users to quiz themselves on the provided statistics within the Spotify API framework
Still adding minor fixes and touch ups.

## Running the app

The Spotify client secret must not be included in browser code. For local development, create an ignored `env.local` file in the repository root with these entries:

```text
SPOTIFY_CLIENT_ID=your-client-id
SPOTIFY_CLIENT_SECRET=your-new-client-secret
```

Then run:

```sh
npm install
npm start
```

The start command loads `env.local` when present (Node.js 22.9 or newer). Open `http://localhost:3000`. Express serves the app and exchanges credentials at `/api/token`; the browser receives only the short-lived access token used for Spotify API requests. Environment variables already set in the shell take precedence over values in the file.

## Game code

The browser uses native JavaScript modules; no bundler is required. `src/api/spotify-api.js` handles Spotify requests, `src/ui/ui-controller.js` handles DOM updates, and `src/game/app-controller.js` composes the game services and connects the top-level game-mode buttons.

Artist loading is coordinated by `src/game/artist-selection-controller.js`. Users can search Spotify by artist name; the selector updates as they type, and selecting a result loads its details and a popularity-comparison pool. The pool first searches the selected artist's Spotify genres, then randomly tries Rock, Pop, Rap, Trap, electronic/EDM, Country, or R&B if those genres return too few popular results. The mode controllers under `src/game/modes/` own the question lifecycle for Choose Your Question, Hot Streak, and Full Test. Shared answer input and feedback are handled by `src/game/answer-controller.js` and `src/game/feedback-controller.js`.

Choose Your Question offers artist and game-mode choices in its answer popup. Hot Streak offers a game-mode choice in its feedback popup, and Full Test offers Quit Test between questions. These game-mode actions return to the mode menu, where Select a different artist opens artist selection. Hot Streak and completed Full Test rounds also offer Choose Another Artist at the end.

Game content is registered in `src/game/question-catalog.js`. Each entry identifies its answer input type and setup function; reusable input presentation lives in `src/game/question-input.js` and specialized input modules live in `src/game/question-inputs/`. Mode configuration in `src/game/modes/` determines question selection policy. To add a question, register its setup and input type, then include its ID in the applicable mode file.

Run the focused game configuration tests with `npm test`.
