import { describe, it, expect, vi, beforeEach } from "vitest";
import { ADMIN_KEY, adminApi } from "./admin";
import { ApiError, TOKEN_KEY } from "./client";

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("admin api", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    localStorage.setItem(ADMIN_KEY, "sekrit");
    localStorage.setItem(TOKEN_KEY, "player-token");
  });

  it("sends the admin key and never the player token", async () => {
    fetchMock.mockResolvedValueOnce(json(200, []));
    await adminApi.prompts({ status: "draft", q: "fallacy", pack: "" });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/admin/prompts?status=draft&q=fallacy");
    expect(init.headers["X-Admin-Key"]).toBe("sekrit");
    expect(init.headers.Authorization).toBeUndefined();
  });

  it("sends JSON bodies for edits and handles 204", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { id: 3 })).mockResolvedValueOnce(new Response(null, { status: 204 }));
    await adminApi.updateAnswer(3, { prior_count: 7 });
    expect(fetchMock.mock.calls[0][0]).toBe("/v1/admin/answers/3");
    expect(fetchMock.mock.calls[0][1].method).toBe("PATCH");
    expect(fetchMock.mock.calls[0][1].body).toBe('{"prior_count":7}');
    await expect(adminApi.deleteAnswer(3)).resolves.toBeUndefined();
  });

  it("posts CSV as text/csv with the dry-run flag", async () => {
    fetchMock.mockResolvedValueOnce(json(200, { dry_run: true, created: 1, updated: 0, unchanged: 0, rows: [] }));
    await adminApi.importCsv(9, "Straw man,10\n", true);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/admin/prompts/9/answers/import?dry_run=true");
    expect(init.headers["Content-Type"]).toBe("text/csv");
    expect(init.body).toBe("Straw man,10\n");
  });

  it("keeps line errors from a rejected CSV", async () => {
    fetchMock.mockResolvedValueOnce(
      json(422, { error: "invalid_csv", detail: "line 2: bad", errors: [{ line: 2, message: "bad" }] }),
    );
    const err = await adminApi.importCsv(9, "x", true).catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.code).toBe("invalid_csv");
    expect(err.extra.errors).toEqual([{ line: 2, message: "bad" }]);
  });

  it("spells out request-validation errors", async () => {
    fetchMock.mockResolvedValueOnce(
      json(422, { detail: [{ loc: ["body", "prior_count"], msg: "Input should be greater than or equal to 0" }] }),
    );
    const err = await adminApi.updateAnswer(1, { prior_count: -1 }).catch((e) => e);
    expect(err.detail).toBe("prior_count: Input should be greater than or equal to 0");
  });

  it("fetches packs without any credentials", async () => {
    fetchMock.mockResolvedValueOnce(json(200, []));
    await adminApi.packs();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/v1/packs");
    expect(init.headers.Authorization).toBeUndefined();
    expect(init.headers["X-Admin-Key"]).toBeUndefined();
  });
});
