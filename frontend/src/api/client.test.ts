import { describe, it, expect, vi, beforeEach } from "vitest";
import { ApiError, request, TOKEN_KEY, TOKEN_BACKUP_KEY } from "./client";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("api client", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("creates a player when there is no token and sends it as a bearer", async () => {
    fetchMock
      .mockResolvedValueOnce(json(201, { player_id: "p1", token: "tok-1" }))
      .mockResolvedValueOnce(json(200, { ok: true }));
    const out = await request<{ ok: boolean }>("GET", "/me/logbook");
    expect(out).toEqual({ ok: true });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/players");
    expect(localStorage.getItem(TOKEN_KEY)).toBe("tok-1");
    const headers = fetchMock.mock.calls[1][1].headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tok-1");
  });

  it("recreates the player on 401 and retries once", async () => {
    localStorage.setItem(TOKEN_KEY, "stale");
    fetchMock
      .mockResolvedValueOnce(json(401, { detail: "Unknown token" }))
      .mockResolvedValueOnce(json(201, { player_id: "p2", token: "fresh" }))
      .mockResolvedValueOnce(json(200, { ok: 1 }));
    await expect(request("GET", "/rounds/today")).resolves.toEqual({ ok: 1 });
    expect(localStorage.getItem(TOKEN_KEY)).toBe("fresh");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("keeps a backup of a replaced token", async () => {
    localStorage.setItem(TOKEN_KEY, "stale");
    fetchMock
      .mockResolvedValueOnce(json(401, { detail: "Unknown token" }))
      .mockResolvedValueOnce(json(201, { player_id: "p2", token: "fresh" }))
      .mockResolvedValueOnce(json(200, {}));
    await request("GET", "/rounds/today");
    expect(localStorage.getItem(TOKEN_BACKUP_KEY)).toBe("stale");
  });

  it("does not replace the player on a 401 that isn't the backend's", async () => {
    localStorage.setItem(TOKEN_KEY, "keep");
    fetchMock.mockResolvedValueOnce(new Response("<html>proxy auth</html>", { status: 401 }));
    await expect(request("GET", "/rounds/today")).rejects.toMatchObject({ status: 401 });
    expect(localStorage.getItem(TOKEN_KEY)).toBe("keep");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("a late 401 for an old token retries with the new token instead of creating another player", async () => {
    localStorage.setItem(TOKEN_KEY, "old");
    let releaseB: (r: Response) => void = () => {};
    fetchMock.mockImplementation(async (url: string, init: RequestInit) => {
      const auth = (init.headers as Record<string, string> | undefined)?.Authorization;
      if (url === "/v1/players") return json(201, { player_id: "p2", token: "new" });
      if (url === "/v1/b" && auth === "Bearer old") return new Promise<Response>((r) => (releaseB = r));
      if (auth === "Bearer old") return json(401, { detail: "Unknown token" });
      return json(200, { ok: url });
    });
    const b = request("GET", "/b");
    await expect(request("GET", "/a")).resolves.toEqual({ ok: "/v1/a" });
    releaseB(json(401, { detail: "Unknown token" }));
    await expect(b).resolves.toEqual({ ok: "/v1/b" });
    expect(fetchMock.mock.calls.filter((c) => c[0] === "/v1/players")).toHaveLength(1);
    expect(localStorage.getItem(TOKEN_KEY)).toBe("new");
  });

  it("does not loop forever on repeated 401", async () => {
    localStorage.setItem(TOKEN_KEY, "stale");
    fetchMock
      .mockResolvedValueOnce(json(401, { detail: "Unknown token" }))
      .mockResolvedValueOnce(json(201, { player_id: "p2", token: "fresh" }))
      .mockResolvedValueOnce(json(401, { detail: "Unknown token" }));
    await expect(request("GET", "/rounds/today")).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("parses game errors with code, detail and extra fields", async () => {
    localStorage.setItem(TOKEN_KEY, "t");
    fetchMock.mockResolvedValueOnce(
      json(409, { error: "already_played", detail: "You have already played this round", play_id: "abc" }),
    );
    const err = (await request("POST", "/rounds/1/plays").catch((e: unknown) => e)) as ApiError;
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(409);
    expect(err.code).toBe("already_played");
    expect(err.detail).toBe("You have already played this round");
    expect(err.extra).toEqual({ play_id: "abc" });
  });

  it("parses plain HTTP errors and non-JSON bodies", async () => {
    localStorage.setItem(TOKEN_KEY, "t");
    fetchMock.mockResolvedValueOnce(json(422, { detail: [{ msg: "bad" }] }));
    const err = (await request("POST", "/x", {}).catch((e: unknown) => e)) as ApiError;
    expect(err.code).toBe("http_422");
    fetchMock.mockResolvedValueOnce(new Response("oops", { status: 502 }));
    const err2 = (await request("GET", "/x").catch((e: unknown) => e)) as ApiError;
    expect(err2).toMatchObject({ status: 502, code: "http_502" });
  });

  it("sends JSON bodies", async () => {
    localStorage.setItem(TOKEN_KEY, "t");
    fetchMock.mockResolvedValueOnce(json(200, { status: "rejected", seconds_remaining: 3 }));
    await request("POST", "/plays/a/prompts/1/answer", { text: "x" });
    const init = fetchMock.mock.calls[0][1];
    expect(init.body).toBe(JSON.stringify({ text: "x" }));
    expect(init.headers["Content-Type"]).toBe("application/json");
  });
});
