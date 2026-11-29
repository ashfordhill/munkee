// A piece with a designer's note (`notedPieces`) carries a small mark on the canvas, so a reader
// knows to open it: the note itself is read and edited in the inspector. Nothing more than the
// mark is drawn. On a tile, an action or the user it sits in the top-right corner, left of a
// warning mark; on a module's row (Detailed view) and a line it is an inline glyph.
import { IconNote } from "@tabler/icons-react";

export const NOTE_MARK_LABEL = "Has a note";

export function NoteMark({ noted, inline = false }: { noted?: boolean; inline?: boolean }) {
  if (!noted) return null;
  return (
    <span
      className="lane-note-mark"
      data-inline={inline || undefined}
      role="img"
      aria-label={NOTE_MARK_LABEL}
      title={`${NOTE_MARK_LABEL}: select it to read it`}
    >
      <IconNote size={inline ? 13 : 14} stroke={2.2} aria-hidden />
    </span>
  );
}
