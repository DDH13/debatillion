/** A domain error the API renders as `{"error": code, "detail": message, ...extra}`. */
export class GameError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new GameError(404, "not_found", `${what} not found`);

/** A plain HTTP error rendered as `{"detail": detail}` (auth failures, request validation). */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: unknown,
  ) {
    super(typeof detail === "string" ? detail : `HTTP ${status}`);
  }
}

/**
 * Python's `repr()` for the values that appear in curator-facing messages, so error
 * text reads the same as it always has (e.g. `'Straw man' duplicates line 2`).
 */
export function pyRepr(value: unknown): string {
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number") return String(value);
  if (typeof value === "string") {
    const quote = value.includes("'") && !value.includes('"') ? '"' : "'";
    let out = "";
    for (const ch of value) {
      if (ch === "\\") out += "\\\\";
      else if (ch === quote) out += `\\${quote}`;
      else if (ch === "\n") out += "\\n";
      else if (ch === "\r") out += "\\r";
      else if (ch === "\t") out += "\\t";
      else if (ch < " " || ch === "\x7f") out += `\\x${ch.charCodeAt(0).toString(16).padStart(2, "0")}`;
      else out += ch;
    }
    return quote + out + quote;
  }
  if (Array.isArray(value)) return `[${value.map(pyRepr).join(", ")}]`;
  if (typeof value === "object") {
    return `{${Object.entries(value)
      .map(([k, v]) => `${pyRepr(k)}: ${pyRepr(v)}`)
      .join(", ")}}`;
  }
  return String(value);
}

/** Python's `str()` for scalars read from YAML/JSON content. */
export function pyStr(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  return typeof value === "object" ? pyRepr(value) : String(value);
}

/** Python's `round(x, ndigits)` for x ≥ 0: exact decimal comparison, ties to even. */
export function pyRound(x: number, ndigits: number): number {
  if (!Number.isFinite(x) || x < 0) return Math.round(x * 10 ** ndigits) / 10 ** ndigits;
  const [whole, frac = ""] = x.toFixed(ndigits + 30).split(".");
  let n = BigInt(whole + frac.slice(0, ndigits));
  const rest = frac.slice(ndigits);
  const above = rest[0] > "5" || (rest[0] === "5" && /[1-9]/.test(rest.slice(1)));
  const tie = rest[0] === "5" && !/[1-9]/.test(rest.slice(1));
  if (above || (tie && n % 2n === 1n)) n += 1n;
  return Number(n) / 10 ** ndigits;
}
