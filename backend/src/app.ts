import { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { loadConfig } from "./env";
import { admin } from "./routes/admin";
import { game } from "./routes/game";
import type { AppEnv } from "./routes/util";
import { systemClock, type Clock } from "./services/clock";
import { GameError, HttpError } from "./services/errors";

/** The API app. Tests build one with a FakeClock; production uses the system clock. */
export function createApp({ clock = systemClock }: { clock?: Clock } = {}) {
  const app = new Hono<AppEnv>();

  app.use("*", async (c, next) => {
    c.set("ctx", { db: c.env.DB, clock, cfg: loadConfig(c.env) });
    await next();
  });

  app.get("/health", (c) => c.json({ status: "ok" }));
  app.route("/v1/admin", admin);
  app.route("/v1", game);

  app.notFound((c) => c.json({ detail: "Not Found" }, 404));

  app.onError((err, c) => {
    if (err instanceof GameError) {
      return c.json({ error: err.code, detail: err.message, ...err.extra }, err.status as ContentfulStatusCode);
    }
    if (err instanceof HttpError) {
      return c.json({ detail: err.detail }, err.status as ContentfulStatusCode);
    }
    console.error("Unhandled error", err);
    return c.json({ detail: "Internal Server Error" }, 500);
  });

  return app;
}
