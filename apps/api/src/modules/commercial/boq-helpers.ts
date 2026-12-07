import { BadRequestException } from "@nestjs/common";

export const importFields = ["description", "modelPartNo", "quantity", "unit", "note", "section", "buyingPrice", "buyingCurrencyCode"] as const;
export type ImportField = typeof importFields[number];

export function decimalText(value: string, field: string, allowZero: boolean, integerDigits = 14, fractionalDigits = 4) {
  const text = value.trim();
  const pattern = new RegExp("^[0-9]{1," + integerDigits + "}(?:\\.[0-9]{1," + fractionalDigits + "})?$");
  if (!pattern.test(text) || (!allowZero && !/[1-9]/.test(text))) throw new BadRequestException(field + " must be a valid " + (allowZero ? "nonnegative" : "positive") + " decimal.");
  const [whole, fraction] = text.split(".");
  const normalized = (whole ?? "0").replace(/^0+(?=\d)/, "");
  const decimals = fraction?.replace(/0+$/, "");
  return decimals ? normalized + "." + decimals : normalized;
}

export function noteFlag(note: string | null): "LOW_INFORMATION" | "NORMAL" {
  return note !== null && Array.from(note.trim()).length === 1 ? "LOW_INFORMATION" : "NORMAL";
}

// Excel clipboard TSV supports quoted cells, embedded tabs/newlines and doubled quotes.
export function parseClipboard(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  let endedQuote = false;
  for (let i = 0; i < text.length; i++) {
    const character = text[i];
    if (quoted) {
      if (character === '"') {
        if (text[i + 1] === '"') { cell += '"'; i++; }
        else { quoted = false; endedQuote = true; }
      } else cell += character;
    } else if (character === "\t" || character === "\n" || character === "\r") {
      row.push(cell); cell = ""; endedQuote = false;
      if (character !== "\t") {
        if (character === "\r" && text[i + 1] === "\n") i++;
        if (row.some((entry) => entry !== "")) rows.push(row);
        row = [];
      }
    } else if (character === '"' && cell === "" && !endedQuote) quoted = true;
    else {
      if (endedQuote || character === '"') throw new BadRequestException("Invalid quoted clipboard cell.");
      cell += character;
    }
  }
  if (quoted) throw new BadRequestException("Unclosed quoted clipboard cell.");
  row.push(cell);
  if (row.some((entry) => entry !== "")) rows.push(row);
  if (rows.length > 201 || rows.some((entry) => entry.length > 80)) throw new BadRequestException("Paste up to 200 data rows and 80 columns.");
  return rows;
}

export function mapClipboard(text: string, mapping: Record<string, number>, hasHeader: boolean) {
  const rows = parseClipboard(text);
  const data = hasHeader ? rows.slice(1) : rows;
  if (!data.length || data.length > 200) throw new BadRequestException("Paste 1 to 200 data rows.");
  const used = new Set<number>();
  for (const [key, index] of Object.entries(mapping)) {
    if (!(importFields as readonly string[]).includes(key) || !Number.isInteger(index) || index < 0 || index >= 80 || used.has(index)) throw new BadRequestException("Map each field to a distinct valid column.");
    used.add(index);
  }
  for (const key of ["description", "quantity", "unit"]) if (!Object.hasOwn(mapping, key)) throw new BadRequestException("Map description, quantity and unit.");
  return data.map((row, i) => {
    const result: Record<string, string> = {};
    for (const [key, index] of Object.entries(mapping)) {
      if (index >= row.length) throw new BadRequestException("Row " + (i + 1) + " is missing a mapped column.");
      result[key] = row[index] ?? "";
    }
    return result;
  });
}
