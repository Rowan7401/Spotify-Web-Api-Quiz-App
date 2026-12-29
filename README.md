# Spotify-Web-Api-Quiz-App
Summer Project 2022

I made an easy web api app that allowed users to quiz themselves on the provided statistics within the Spotify API framework
Still adding minor fixes and touch ups.

## Running the app

The Spotify client secret must not be included in browser code. For local development, create an ignored `env.local` file in the repository root with these entries:

```text
SPOTIFY_CLIENT_ID=your-client-id
SPOTIFY_CLIENT_SECRET=your-new-client-secret
OPENAI_API_KEY=your-openai-project-api-key
OPENAI_MODEL=gpt-6-luna
```

Then run:

```sh
npm install
npm start
```

The start command loads `env.local` when present (Node.js 22.9 or newer). Open `http://localhost:3000`. Express serves the app and handles `/api/token` and `/api/trivia`; the browser never receives Spotify client credentials or the OpenAI API key. Environment variables already set in the shell take precedence over values in the file. The production AI trivia URL is configured separately from Spotify's token URL in the `ai-trivia-endpoint` meta tag in `index.html`.

The **AI Story Trivia** mode reuses the canonical artist name already fetched from Spotify during artist selection. It sends that name to `/api/trivia`, which validates it as untrusted input (non-empty, at most 200 characters, no control characters) before searching Wikipedia for a matching artist page. Wikipedia is the only factual source sent to the generator and judge; the trivia pipeline makes no Spotify API requests and does not need Spotify credentials. Spotify client credentials remain required by `/api/token` for the rest of the app. Wikipedia requests identify the app, are spaced at least one second apart, and use bounded retries for rate limits. Artist matching requires an exact normalized page title plus matching name and music-biography evidence. The pipeline generates up to ten questions, refines the batch at most twice, and returns between three and ten individually Judge-approved questions when their source quotes are verified. The default model is `gpt-6-luna`; override it with `OPENAI_MODEL`.

For the Cloudflare Worker, add the OpenAI key as a Worker secret named `OPENAI_API_KEY` (for example, `wrangler secret put OPENAI_API_KEY`). Do not put it in `[vars]`, browser code, or a committed file. `wrangler.toml` configures a per-IP rate limiter of three requests per minute as an abuse guard; Cloudflare documents that Worker rate limits are approximate and local to each Cloudflare location, not a hard account-wide spending cap. Set an OpenAI project budget/alert as an additional safeguard.

## Game code

The browser uses native JavaScript modules; no bundler is required. `src/api/spotify-api.js` handles Spotify requests, `src/ui/ui-controller.js` handles DOM updates, and `src/game/app-controller.js` composes the game services and connects the top-level game-mode buttons.

Artist loading is coordinated by `src/game/artist-selection-controller.js`. Users can search Spotify by artist name; the selector updates as they type, and selecting a result loads its details and a popularity-comparison pool. The pool first searches the selected artist's Spotify genres, then randomly tries Rock, Pop, Rap, Trap, electronic/EDM, Country, or R&B if those genres return too few popular results. The mode controllers under `src/game/modes/` own the question lifecycle for Choose Your Question, Hot Streak, and Full Test. Shared answer input and feedback are handled by `src/game/answer-controller.js` and `src/game/feedback-controller.js`.

Choose Your Question offers artist and game-mode choices in its answer popup. Hot Streak offers a game-mode choice in its feedback popup, and Full Test offers Quit Test between questions. These game-mode actions return to the mode menu, where Select a different artist opens artist selection. Hot Streak and completed Full Test rounds also offer Choose Another Artist at the end.

Game content is registered in `src/game/question-catalog.js`. Each entry identifies its answer input type and setup function; reusable input presentation lives in `src/game/question-input.js` and specialized input modules live in `src/game/question-inputs/`. Mode configuration in `src/game/modes/` determines question selection policy. To add a question, register its setup and input type, then include its ID in the applicable mode file.

Run the focused game configuration tests with `npm test`.
