/**
 * A CSV reader with the behaviour of Python's `csv.reader` (excel dialect,
 * non-strict) over text opened with `newline=""`, which the admin CSV import was
 * written against. It yields each record with the physical line number it ended on
 * (`reader.line_num`). A blank line yields an empty record.
 */

const enum S {
  StartRecord,
  StartField,
  InField,
  InQuoted,
  QuoteInQuoted,
  EatCrnl,
}

export class CsvError extends Error {}

export function* readCsv(source: string): Generator<{ cells: string[]; lineNum: number }> {
  const lines = source.match(/[^\r\n]*(\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  let state = S.StartRecord;
  let fields: string[] = [];
  let field = "";
  let lineNum = 0;
  const save = () => {
    fields.push(field);
    field = "";
  };

  for (const line of lines) {
    lineNum += 1;
    for (const c of line) {
      switch (state) {
        case S.StartRecord:
          if (c === "\n" || c === "\r") {
            state = S.EatCrnl;
            break;
          }
          state = S.StartField;
        // falls through
        case S.StartField:
          if (c === "\n" || c === "\r") {
            save();
            state = S.EatCrnl;
          } else if (c === '"') state = S.InQuoted;
          else if (c === ",") save();
          else {
            field += c;
            state = S.InField;
          }
          break;
        case S.InField:
          if (c === "\n" || c === "\r") {
            save();
            state = S.EatCrnl;
          } else if (c === ",") {
            save();
            state = S.StartField;
          } else field += c;
          break;
        case S.InQuoted:
          if (c === '"') state = S.QuoteInQuoted;
          else field += c;
          break;
        case S.QuoteInQuoted:
          if (c === '"') {
            field += c;
            state = S.InQuoted;
          } else if (c === ",") {
            save();
            state = S.StartField;
          } else if (c === "\n" || c === "\r") {
            save();
            state = S.EatCrnl;
          } else {
            field += c; // non-strict: text after a closing quote is kept
            state = S.InField;
          }
          break;
        case S.EatCrnl:
          if (c !== "\n" && c !== "\r") {
            throw new CsvError("new-line character seen in unquoted field - do you need to open the file with newline=''?");
          }
          break;
      }
    }
    // End of the physical line. A quoted field can span lines; anything else ends the record.
    if (state === S.InQuoted) continue;
    if (state === S.StartField || state === S.InField || state === S.QuoteInQuoted) save();
    yield { cells: fields, lineNum };
    fields = [];
    state = S.StartRecord;
  }
  // End of input inside a quoted field: non-strict mode keeps what was read.
  if (state === S.InQuoted) {
    save();
    yield { cells: fields, lineNum };
  }
}
