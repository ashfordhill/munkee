// A piece with open questions (`openCounts`) carries a small count on the canvas, so a reader
// knows to open it: the questions are read and answered in the inspector. On a tile, an action or
// the user it sits in the top-left corner; on a module's row (Detailed view), a module card and a
// line it is inline, like the note's mark (`NoteMark`).
export const questionMarkLabel = (count: number) =>
  `${count} open question${count === 1 ? "" : "s"}`;

export function QuestionMark({ count, inline = false }: { count?: number; inline?: boolean }) {
  if (!count) return null;
  const label = questionMarkLabel(count);
  return (
    <span
      className="lane-question-mark"
      data-inline={inline || undefined}
      role="img"
      aria-label={label}
      title={`${label}: select it to answer`}
    >
      {count}
    </span>
  );
}
