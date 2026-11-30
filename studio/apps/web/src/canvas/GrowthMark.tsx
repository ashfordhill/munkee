// Growth marks (`designGrowthMarks`): facts about the design's graph, shown on the tile they are
// about so a reviewer sees them at a glance. A growth ceiling (an arrow up to a bar) is a part
// whose count cannot grow that requests pass through while parts on their paths run more copies; a
// single holder (a 1) is a database with one copy of its data and nothing that takes over. The
// mark is plain ink, not a warning's colour: it says what the design does, not what it should do,
// and has no button to dismiss it. It goes when the design changes. On a plain tile it sits on the
// kind-label line, before the label; on a container, after its title. Its tooltip is what it says,
// and once its question is answered in words the mark is drawn hollow and the tooltip carries the
// answer. The inspector lists them with the same
// words (`GrowthMarkList`), and a diagram export keeps them.
import { type GrowthMark, growthMarkNames } from "@munkee/spec";
import { IconArrowBarToUp, IconNumber1 } from "@tabler/icons-react";

type Shown = Pick<GrowthMark, "mark" | "says" | "explained">;

/** A mark's words: its name, what it says and, once its question is answered, the answer. */
export const growthMarkText = (mark: Shown) =>
  `${growthMarkNames[mark.mark]}: ${mark.says}${mark.explained ? ` Answered in its question: ${mark.explained}` : ""}`;

function Glyph({ mark, size }: { mark: Shown["mark"]; size: number }) {
  return mark === "growth-ceiling" ? (
    <IconArrowBarToUp size={size} stroke={2.4} aria-hidden />
  ) : (
    <IconNumber1 size={size} stroke={2.6} aria-hidden />
  );
}

/**
 * The marks on a tile's face, one glyph each, ceilings first: `inline` on a plain tile's kind-label
 * line, else after a container's title.
 */
export function GrowthMarks({
  marks,
  inline = false,
}: {
  marks?: readonly Shown[];
  inline?: boolean;
}) {
  if (!marks?.length) return null;
  return (
    <span className="lane-growth-marks" data-inline={inline || undefined}>
      {marks.map((mark) => (
        <span
          key={mark.mark}
          className="lane-growth-mark"
          data-mark={mark.mark}
          data-explained={mark.explained ? true : undefined}
          role="img"
          aria-label={growthMarkNames[mark.mark]}
          title={growthMarkText(mark)}
        >
          <Glyph mark={mark.mark} size={13} />
        </span>
      ))}
    </span>
  );
}

/** The inspector's lines for a tile's marks: what is capped or held, and why. */
export function GrowthMarkList({ marks }: { marks: readonly Shown[] }) {
  if (!marks.length) return null;
  return (
    <ul className="lane-growth-list" aria-label="Growth marks">
      {marks.map((mark) => (
        <li key={mark.mark} data-mark={mark.mark}>
          <span className="lane-growth-mark" data-mark={mark.mark} aria-hidden>
            <Glyph mark={mark.mark} size={12} />
          </span>
          <span>
            <strong>{growthMarkNames[mark.mark]}.</strong> {mark.says}
            {mark.explained ? (
              <span className="lane-growth-answer">
                {" "}
                Answered in its question: {mark.explained}
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
