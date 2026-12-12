/** Letters NFKD does not decompose into an ASCII base letter (the backend's `app/core/text.py` map). */
const SPECIAL: Record<string, string> = { "ø": "o", "Ø": "O", "æ": "ae", "Æ": "AE", "œ": "oe", "Œ": "OE", "ß": "ss", "đ": "d", "Đ": "D", "ł": "l", "Ł": "L", "ı": "i", "þ": "th", "Þ": "Th", "ð": "d", "Ð": "D" };

/** Like the backend's `ascii_fold`: "Göteborg" -> "Goteborg", "Østerby" -> "Osterby"; characters with no ASCII form are dropped. */
export function asciiFold(value: string): string {
  const mapped = Array.from(value, (c) => SPECIAL[c] ?? c).join("");
  // eslint-disable-next-line no-control-regex
  return mapped.normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
}
