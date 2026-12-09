# Debatillion

A daily debate-trivia game. Every day all players get the same seven open prompts, with 25 seconds
each to name a valid answer. The rarer the answer, the more it scores.

| Folder | What it is |
|---|---|
| [`backend/`](backend) | The JSON API under `/v1` (see [`backend/README.md`](backend/README.md)) |
| [`frontend/`](frontend) | The React + Vite web client (see [`frontend/README.md`](frontend/README.md)) |

Both halves used to be separate repos (`debatillion` and `debatillion-ui`). They were merged
with their full history, so `git log -- frontend/` and `git log --follow backend/<file>` still
show the original commits.
