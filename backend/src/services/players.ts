import { iso, type Clock } from "./clock";
import { jsonList, q } from "../db";

export async function hashToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 32 random bytes, base64url without padding (like Python's secrets.token_urlsafe(32)). */
function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function createPlayer(
  db: D1Database,
  clock: Clock,
  displayName: string | null,
): Promise<{ playerId: string; token: string }> {
  const token = newToken();
  const playerId = crypto.randomUUID();
  const now = iso(clock.now());
  await db.batch([
    q(
      db,
      "INSERT INTO players (id, token_hash, display_name, created_at, last_seen_at) VALUES (?, ?, ?, ?, ?)",
      playerId,
      await hashToken(token),
      displayName,
      now,
      now,
    ),
    q(db, "INSERT INTO player_stats (player_id) VALUES (?)", playerId),
  ]);
  return { playerId, token };
}

/** Look up a player by token and stamp last_seen_at, in one statement. */
export async function touchPlayer(db: D1Database, clock: Clock, token: string): Promise<string | null> {
  const row = await q(
    db,
    "UPDATE players SET last_seen_at = ? WHERE token_hash = ? RETURNING id",
    iso(clock.now()),
    await hashToken(token),
  ).first<{ id: string }>();
  return row?.id ?? null;
}

/** Recompute logbook totals from finished plays (final points once rescored). */
export function refreshPlayerTotals(db: D1Database, playerIds: readonly string[]): D1PreparedStatement {
  return q(
    db,
    `UPDATE player_stats
        SET rounds_played = agg.n, total_points = agg.total, best_points = agg.best
       FROM (
            SELECT player_id,
                   count(*) AS n,
                   coalesce(sum(coalesce(final_total_points, total_points)), 0) AS total,
                   coalesce(max(coalesce(final_total_points, total_points)), 0) AS best
              FROM plays
             WHERE finished_at IS NOT NULL AND player_id IN (SELECT value FROM json_each(?))
             GROUP BY player_id
       ) AS agg
      WHERE player_stats.player_id = agg.player_id`,
    jsonList([...new Set(playerIds)]),
  );
}
