# Debatillion UI: design and build plan

## Context
The Debatillion backend (`/Users/dineth/Code/personal/debatillion`, FastAPI + Postgres, JSON under `/v1`) is finished, but there is no frontend. Debatillion is a daily debate-trivia game with Krillion's mechanics. Every day all players get the same 7 open prompts ("Name a competitive debate format"). Each prompt gives 25 s to type a valid answer, and the rarer the answer, the more it scores. The user wants a UI that looks and plays like Krillion (krillion.io). `/Users/dineth/Code/personal/debatillion-ui` is empty and is not yet a git repo.

**Decided with the user:** the look is a **pixel debate chamber**: Krillion's retro pixel/CRT feel with Debatillion's own scene and metaphor. The backend's `AGENTS.md` says the mechanics follow Krillion but the names and look are Debatillion's own, with no ocean terms. We also don't copy Krillion's art.

**What Krillion looks like** (seen on the live site): a full-bleed pixel-art scene (sky, sea, boat) under the title. The VT323 pixel font is used throughout. The title is drawn with pink/cyan chromatic offset, and a faint CRT scanline overlay covers the screen. Primary buttons are large cyan neon outlines on dark navy ("▼ BEGIN DESCENT ▼"), with small outlined chips underneath (ARCHIVE ⟲ · THEMED PACKS · UNLIMITED ∞) and "DIVE #143" bottom left. It has a collapsible "▸ HOW TO PLAY" list, a ☰ slide-out menu, and a dark navy loading screen with a glowing sprite and spaced-out text ("DESCENDING…"). Each tier has its own CSS colour.

## Goals / non-goals / anti-goals
- **Goals:** play today's round end to end against the real backend. Also: results with a house standing, climb log and share text, archive, packs, unlimited, and a logbook (streak/avg/best). Mobile-first, keyboard-friendly (type + Enter). Feels like Krillion.
- **Non-goals (v1):** sound, party/multiplayer, accounts/OAuth, purchases/ads, display names, an admin UI, backend changes.
- **Anti-goals:** Krillion's ocean wording or art; showing answers in share text; trusting the client clock for scoring (the server decides, and the client timer is only for display).

## Approaches (my call; the user handed me the how)
- **Chosen: React 18 + Vite + TypeScript SPA**, with hand-written CSS (custom properties, no UI kit) and react-router. The Vite dev server proxies `/v1` → `http://localhost:8000`, because **the backend has no CORS middleware**. The proxy avoids touching the backend. For production, serve the build behind the same origin, or add CORS later.
- Rejected: Next.js. SSR adds nothing, since every request is a per-device token call.
- Rejected: vanilla TS. The game state machine, routing and tests are cleaner with React.
- Rejected: Tailwind or a component kit. The pixel/neon look is bespoke and easier in plain CSS.

## Backend facts the UI relies on (from `src/debatillion/schemas/api.py`, `services/gameplay.py`, `services/scoring.py`)
- `POST /v1/players` → `{player_id, token}`, shown only once. Store it in `localStorage` (`debatillion.token`) and send `Authorization: Bearer`. On a 401 "Unknown token", create a new player and retry once.
- `GET /rounds/today` → `RoundOut {id, kind, number, round_date, prompt_count, played, play_id, finished}`. A 503 `no_round` means there's no content: show an "intermission" screen.
- `POST /rounds/{id}/plays`, `POST /packs/{slug}/plays`, `POST /unlimited/plays` → `PlayStarted {play_id, round, counts_for_streak}`. A 409 `already_played` carries `play_id`: go to its results (if finished) or resume it.
- `POST /plays/{id}/prompts/{pos}/serve` starts the server clock. Serving again returns the original `served_at`, `seconds_remaining` and `outcome` (`pending|answered|passed|timed_out`). Positions must go in order, or the server answers 409 `out_of_order` or `prompt_open`.
- `POST .../answer {text, confirm_answer_id?}` → `accepted {answer, tier, tier_label, points, provisional}` | `suggestion {suggestion, suggestion_answer_id}` | `rejected` (clock keeps running, no penalty) | `timed_out`. A confirm must resend the same typed text plus `confirm_answer_id`.
- `POST .../pass` → `PassOut {outcome}`. `POST /plays/{id}/finish` → `PlayResults`. `GET /plays/{id}/results` is the same, plus 409 `not_finished`.
- `PlayResults`: `total_points, rescored, share_text, streak, house{players, better_than, buckets[14]}`, and per prompt `{text, rules_note, outcome, your_answer, tier, tier_label, points, provisional, your_count, your_share, total_answers, top_answers[{answer,count,share}], gem}`.
- `GET /archive?page=` (20 per page), `GET /packs` → `[{slug,title,description,prompt_count}]`, `GET /me/logbook` → `{current_streak,best_streak,rounds_played,average_points,best_points,last_daily_date}`.
- Errors: `{error, detail, ...extra}` for game errors and `{detail}` for HTTP errors.
- Tiers (key → label → points → share square): `stock_argument` Stock Argument 10 ⬜, `fine_point` Fine Point 30 🟩, `rare_rebuttal` Rare Rebuttal 60 🟦, `esoteric_theory` Esoteric Theory 85 🟪, `silver_bullet` Silver Bullet 100 🟨, miss ⬛. The maximum is 700.

## Calls I made (check these)
- The metaphor: "votes from the house" and the Ascent, a backdrop that climbs the house as votes come in. The start button says "Take the floor".
- Tier colours copy the backend's share-square colours, so the grid and the screen match.
- A "ready?" card before every prompt, so a clock never starts before the player sees it. Krillion may go straight on; this is safer with server clocks.
- No sound in v1. Self-hosted VT323 font. Plain CSS. Vite proxy instead of adding CORS to the backend.
- Resume state lives in localStorage alongside the token.

## Look and feel (pixel debate chamber)
- **Palette:** night navy background (`#0b1020` → `#05070f` gradient), neon cyan primary (`#4de3ff`), magenta accent (`#ff4f8b`) for the title offset and live elements, parchment text (`#e6e9f2`), muted `#7d8db0`. **Tier colours match the share squares** so the grid and the UI agree: Stock Argument `#c9d1e0`, Fine Point `#4fd17a`, Rare Rebuttal `#4d8dff`, Esoteric Theory `#b07bff`, Silver Bullet `#ffd166`, miss `#3d4f6e`.
- **Type:** VT323 everywhere (self-hosted via `@fontsource/vt323`, no runtime call to Google). Big tracked uppercase for headings and buttons.
- **CRT layer:** a fixed full-screen scanline overlay (repeating-linear-gradient) plus a soft vignette. The title gets a pink/cyan text-shadow offset with a subtle flicker. Honour `prefers-reduced-motion`.
- **Scene (home):** a pixel-art debating chamber drawn as inline SVG with `shape-rendering: crispEdges`: tiered green benches on both sides, a central dispatch box/podium, a hanging chandelier/lamp and a speaker's chair. It's lit from above, with a slow lamp glow and benches that "murmur" (small sprite bob). Original art built from rectangles.
- **Metaphor (replaces Krillion's depth):** points are **"votes from the house"**. During a round the play screen's backdrop is **the Ascent** (`AscentScene`): a tall pixel cutaway of the house that scrolls upward as votes come in, through floor, public gallery (more of the crowd waves the higher you are), rafters (chandeliers, moths), clock tower (pigeons, moon) and night sky (stars, fireworks near the top). Progress is `sqrt(total / max)` (`game/ascent.ts`), so ordinary totals still move it. A rail on the right edge (`AscentRail`) shows the same climb, with one band per zone lit as you pass it and a speaker marker carrying the vote total. A perfect round (`prompt_count × 100`, 700 for a daily) reaches the top of the sky. The reveal's stair climb ends at a trophy on the top step. Copy: "Take the floor", "Round #12", "the daily round", "7 prompts · 25 seconds · rarer arguments carry the house". Loading text: "CALLING THE HOUSE TO ORDER…".
- **Layout:** a centred column (max ~560 px) over the scene, mobile-first. The ☰ menu slides out: Today's round · Unlimited ∞ · Packs · Archive ⟲ · Logbook · How to play.

## Screens (routes)
1. **Home `/`:** title, tagline, chamber scene, collapsible "▸ HOW TO PLAY" (6 short lines in our own words), a big **▶ TAKE THE FLOOR ◀** button, "ROUND #N" bottom left, and chips ARCHIVE ⟲ · PACKS · UNLIMITED ∞. When today is already finished the button becomes "SEE TODAY'S VERDICT", and the logbook strip shows 🔥streak. Mid-play it becomes "RESUME ROUND".
2. **Play `/play/:playId`:** top bar with "PROMPT 3/7", the running vote total and the rail, over the Ascent backdrop. Below it:
   - the prompt text, large, with `rules_note` in brackets;
   - a **25 s pixel fuse bar** that drains cyan → magenta and flashes in the last 5 s, with the seconds shown;
   - the answer input (autofocus, Enter submits) and a **PASS** button;
   - feedback:
     - *rejected*: input shake, "Not on the list. Keep going.", the text stays selected;
     - *suggestion*: an inline chip "Did you mean **Lincoln-Douglas**? [YES] [NO]". YES resends with `confirm_answer_id`; NO clears it and keeps typing;
     - *accepted*: a tier stamp card in that tier's colour ("STRONG CASE · +30", plus "provisional" if so). The backdrop and the rail climb, then a ~1.5 s auto-advance or a NEXT button.
   - Between prompts a short "PROMPT 4 OF 7 — ready?" card with a NEXT button. Serving only happens on NEXT, so the clock never starts unseen. At 0 s locally the input locks and the client calls `pass`, recording a passed or timed-out miss. After the last prompt the client calls `finish` → results.
3. **Results `/results/:playId`:** the verdict panel has:
   - a big total ("385 VOTES");
   - the **house** histogram of the round's finished totals, with your column in gold and "Better than N% of today's house · P players". It says "First to divide the house" when you're alone;
   - the **climb log**, a little stair per prompt as high as its tier with the tier's pixel icon, and misses as PASS/TIME stubs;
   - a pixel-flame streak, and the "provisional" note when not `rescored`;
   - the share text once, as a dashed "clipping" with **COPY / SHARE** (`navigator.share` falling back to clipboard; text = backend `share_text` + site URL). A stamped "COPIED" toast appears and fades.

   Then **the Hansard**: one row per prompt (icon, prompt, your answer, "N others gave this" or "The house said: …" for a miss, points). Tapping a row opens it to show the rarity strip (five steps lit to your tier, "provisional" spelled out), the top-5 bars with yours in your tier's colour, and the gem. Last comes **the order paper**: the five tiers with points and quips, the ones you reached lit, and your best marked.
4. **Archive `/archive`:** a paged list of past rounds (number, date, played ✓ / score link). Tap to play (doesn't count for the streak) or view results.
5. **Packs `/packs`:** cards from `GET /packs` (title, description, prompt count) with a START button. **Unlimited** is a home chip that starts straight away.
6. **Logbook `/logbook`:** streak, best streak, rounds played, average, best, as big pixel stat tiles.

## Code structure (new files in `debatillion-ui/`)
- `package.json`, `vite.config.ts` (react plugin, `/v1` proxy to `VITE_API_TARGET` defaulting to `http://localhost:8000`), `tsconfig.json`, `index.html`, `README.md`, `.gitignore`, `docs/superpowers/specs/2026-12-05-debatillion-ui-design.md` (this design).
- `src/api/client.ts`: a typed `fetch` wrapper that handles the token (localStorage), recreates the player on 401, and throws `ApiError {status, code, detail, extra}`. `src/api/types.ts` mirrors `schemas/api.py`. `src/api/endpoints.ts` has one function per endpoint.
- `src/game/tiers.ts`: tier key → label, points, colour, square, plus `maxPoints(promptCount)`.
- `src/game/playMachine.ts`: a pure reducer for one play: `ready(k) → serving → answering(feedback) → resolved(tier|miss) → ready(k+1) … → finishing → done`. It handles every server error:
  - `already_resolved` → treat the prompt as resolved and move on;
  - `play_finished` → go to results;
  - `prompt_open` / `out_of_order` / `not_served` → re-sync through resume;
  - `unfinished` on finish → resume.
- `src/game/progress.ts`: **resume without hidden clocks.** The backend has no read-only play state, and serving an unserved position starts its clock. So localStorage keeps `debatillion.play.<playId> = {served, resolved}`, where `served` is written *before* each serve call and `resolved` after each outcome. On reload:
  - when `served > resolved`, re-serve `served` (the backend returns its original clock, or an expired or resolved outcome);
  - otherwise show the "ready?" card for `resolved + 1` and don't serve until NEXT.
  - With no record (another device), the ready card's NEXT serves positions from 1 in order and skips the resolved ones. Only in that case can a stale prompt be served unexpectedly.
  - Resume is offered for today's daily (from `RoundOut.play_id`/`finished`) and for the most recent unfinished pack or unlimited play, whose `{playId, roundTitle}` is also kept in localStorage, because no endpoint lists plays.
- **Round length is `round.prompt_count`, not 7.** Packs can have fewer prompts. The "PROMPT k/N" label, the Ascent maximum (`N × 100`) and the share grid all use it. `PackOut.prompt_count` is the pack's total, not the round length.
- `src/game/useCountdown.ts`: the fuse's full length is `deadline − served_at` (server `answer_seconds`, default 25). The local deadline is `performance.now() + seconds_remaining*1000`. At local 0 the client calls `pass`. The server's 2 s grace means this usually records `passed` rather than `timed_out`, and both show as a miss.
- **Other edge cases:**
  - a 409 `already_played` without `play_id` (a race) → re-fetch `/rounds/today` for it;
  - 404 `no_prompts` on a pack or unlimited start → "this pack is exhausted" message;
  - 503 `no_round` → intermission screen.
- `src/pages/{Home,Play,Results,Archive,Packs,Logbook}.tsx`, `src/components/{ChamberScene,CrtOverlay,Title,Menu,FuseBar,AscentScene,AscentRail,PodiumClimb,TierStamp,TierIcon,HouseChart,ClimbLog,TierLegend,RarityStrip,PixelFlame,TopAnswers,PixelButton,Loading}.tsx`, `src/styles/{tokens.css,crt.css,global.css}`.
- **Tests:** Vitest + React Testing Library. Cover the `playMachine` reducer (accept, suggestion confirm/decline, rejected keeps the clock, timeout → pass, `already_resolved`/`play_finished` handling), `progress.ts` (resume never serves an unserved position when a record exists), `client.ts` (401 → recreate + retry, error parsing), `tiers.ts`, and a Play page test with a mocked API that walks a full 7-prompt round.

## Implementation order
1. `git init` (user's global rule: **no** Claude co-author lines in commits). Scaffold Vite React TS, add `@fontsource/vt323`, `react-router-dom`, `vitest`, `@testing-library/react`, `jsdom`. Commit the design doc.
2. API layer + types + tests.
3. Tier table + play reducer + countdown, test-first.
4. Styles/tokens, CRT overlay, title, pixel button, chamber SVG scene, menu.
5. Pages in order: Home → Play → Results → Archive/Packs/Logbook.
6. Polish: animations, reduced motion, mobile widths, loading, error and "no round" states, README (how to run against the backend).

## Verification
1. `npm test`: all Vitest suites pass. `npm run build` and `tsc --noEmit` are clean.
2. Start the backend: `cd ../debatillion && docker compose up -d db && uv run alembic upgrade head && uv run debatillion import-prompts seed/prompts.yaml && uv run debatillion schedule-rounds --days 7 && uv run uvicorn debatillion.main:app`. Then `npm run dev`.
3. In Chrome (claude-in-chrome) at `http://localhost:5173`, on desktop and at mobile width:
   - play today's round. Type a wrong answer (rejected, clock keeps going), a typo (suggestion → YES accepted), a correct answer (climb, tier stamp, backdrop rises), a PASS, and let one prompt time out;
   - check that results show the total, the grid, top answers and the gem, and that share copies text with no answers in it;
   - reload mid-round (resumes without starting a hidden clock); revisit home (shows "see today's verdict"); 409 on replay → results;
   - play one archive round (streak unchanged in the logbook), one pack and one unlimited round.
4. Take screenshots of home, play and results to show the user.
