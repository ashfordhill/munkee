/**
 * A designer's note: free text attached to the design as a whole, a tile, a module, a link (a
 * connection or a lane entry) or a lane's action. It says what tiles and settings can't hold:
 * exact numbers, mechanisms, "do it this way". Plain text, kept as written with its line breaks;
 * nothing reads meaning into it. A piece with no note has no `note` field (an empty note is never
 * stored).
 */
import { z } from "zod";

/** The longest note, in characters. */
export const noteLimit = 10_000;

// Tab, line feed and carriage return are text; other control characters are not (and Postgres
// can't store NUL in JSON).
// biome-ignore lint/suspicious/noControlCharactersInRegex: matching control characters is the point
const controlCharacters = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;

/** Note text as a command takes it: up to `noteLimit` characters; blank removes the note. */
export const noteTextSchema = z
  .string()
  .max(noteLimit, `Use ${noteLimit.toLocaleString("en-US")} characters or fewer.`)
  .refine((text) => !controlCharacters.test(text), "A note is plain text: no control characters.");

/** A stored note: never blank. */
export const noteSchema = noteTextSchema.refine(
  (text) => text.trim().length > 0,
  "A stored note has text; remove the note instead of saving it blank.",
);

/** The note to store for typed text: line endings as line feeds, or none when it is blank. */
export function noteFromText(text: string): string | undefined {
  const normalized = text.replace(/\r\n?/g, "\n");
  return normalized.trim() ? normalized : undefined;
}
