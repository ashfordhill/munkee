// The actor tile's face: the user who starts both lanes, drawn with automation-illustrator's human
// figure in dark ink on lilac with a name plate below (ActorColumn's proportions). The board draws
// the frame around it.
import { NoteMark } from "../NoteMark.tsx";
import { QuestionMark } from "../QuestionMark.tsx";
import { HumanFigure } from "./HumanFigure.tsx";

export const ACTOR_SIZE = { w: 128, h: 160 } as const;
export const ACTOR_NAME = "User";

/**
 * `noted`: the design as a whole has a note, which the user's inspector (the system's) holds;
 * `questions`: how many of the design's own questions are open, answered there too.
 */
export function ActorTile({ noted, questions }: { noted?: boolean; questions?: number } = {}) {
  return (
    <div className="lane-actor">
      <NoteMark noted={noted} />
      <QuestionMark count={questions} />
      <div className="lane-actor-figure">
        <HumanFigure size={52} color="var(--user-ink)" />
      </div>
      <span className="lane-actor-name">{ACTOR_NAME}</span>
    </div>
  );
}
