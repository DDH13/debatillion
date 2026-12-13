import { createApp } from "./app";
import type { Env } from "./env";
import { gameDay, systemClock } from "./services/clock";
import { scheduleDailyRounds } from "./services/rounds";

const app = createApp();

/**
 * Nightly: keep 7 days of dailies scheduled. Plays are not rescored: the points a player sees
 * when they answer are final. `POST /admin/rounds/{id}/rescore` is still there for manual fixes.
 */
export async function nightly(env: Env, today: string): Promise<void> {
  const { created, warning } = await scheduleDailyRounds(env.DB, today, 7);
  console.log(`scheduled ${created.length} daily round(s)${warning ? `; warning: ${warning}` : ""}`);
}

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    // Static assets and SPA routes are served before the Worker runs (see wrangler.jsonc
    // run_worker_first); this is a fallback for anything else that reaches it.
    if (env.ASSETS && !pathname.startsWith("/v1/") && pathname !== "/health") {
      return env.ASSETS.fetch(request);
    }
    return app.fetch(request, env, ctx);
  },

  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(nightly(env, gameDay(systemClock)));
  },
} satisfies ExportedHandler<Env>;
