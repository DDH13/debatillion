import { describe, expect, it } from "vitest";
import { ADMIN, useClient } from "../helpers";
// The seed file ships with the backend; vite inlines it as a string.
import seed from "../../seed/prompts.yaml?raw";

describe("admin", () => {
  const c = useClient();

  it("admin requires the key", async () => {
    const client = c.current;
    expect((await client.post("/admin/rounds/schedule")).status).toBe(403);
    expect((await client.post("/admin/rounds/schedule", { headers: { "X-Admin-Key": "wrong" } })).status).toBe(403);
  });
});

describe("content import", () => {
  const c = useClient();

  it("validates imports", async () => {
    const client = c.current;
    const badYaml = await client.post("/admin/prompts/import", { body: "prompts: [", headers: ADMIN });
    expect(badYaml.status).toBe(422);
    const clash = `
prompts:
  - text: Clash
    answers:
      - {text: Alpha, aliases: [Same]}
      - {text: Beta, aliases: [same]}
`;
    let r = await client.post("/admin/prompts/import", { body: clash, headers: ADMIN });
    expect(r.status).toBe(422);
    expect(r.body.detail).toContain("belongs to both");
    expect(r.body.detail).toBe("'Clash': alias 'same' belongs to both 'Alpha' and 'Beta'");

    const good = '{"prompts": [{"text": "JSON works too", "answers": ["One", {"text": "Two", "prior": 3}]}]}';
    r = await client.post("/admin/prompts/import", { body: good, headers: ADMIN });
    expect(r.status).toBe(200);
    expect([r.body.prompts_created, r.body.answers_created]).toEqual([1, 2]);

    // Re-importing is idempotent: nothing new is created.
    r = await client.post("/admin/prompts/import", { body: good, headers: ADMIN });
    expect([r.body.prompts_created, r.body.prompts_updated, r.body.answers_created, r.body.aliases_created]).toEqual([
      0, 1, 0, 0,
    ]);
  });

  it("imports the seed file", async () => {
    const client = c.current;
    const r = await client.post("/admin/prompts/import", { body: seed, headers: ADMIN });
    expect(r.status).toBe(200);
    expect(r.body.prompts_created).toBeGreaterThanOrEqual(30);
    expect(r.body.warnings).toEqual([]);
  });
});
