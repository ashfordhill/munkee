# Studio guide

What the Studio's canvas shows besides the tiles and lines, and where to read more. The settings a
tile can hold are in [studio-settings.md](studio-settings.md).

## The marks on a tile

| Mark | Where | What it means | How it goes |
| --- | --- | --- | --- |
| A blue count | top-left corner | The piece's open questions (`design-questions.json`); select it to answer them | Answer each, or mark it as not applying |
| A note | top-right corner | The designer wrote a note on it; select it to read it | Delete the note |
| A warning (orange) | top-right corner | A design that looks wrong but is allowed (an unread store) | Change the design |
| A growth ceiling (an arrow up to a bar) | before the kind label; after a container's title | See below | Change the design |
| A single holder (a 1) | beside the growth ceiling | See below | Change the design |

A module's row and a line carry the note and the count inline. A diagram export leaves out the
note and the count (a picture can't be opened to read them) and keeps warnings and growth marks.

## Growth marks

Two facts about the graph, worked out by `growth-marks.ts` in the spec package from the design's
blueprint, the same every time for the same design. They are shown so that a person reviewing the
diagram sees at a glance where the design cannot grow and what it cannot lose, without reading
notes. A mark says what the design does, never what it should do. It is plain ink, not a warning's
colour, and it has no button to dismiss it.

**Growth ceiling.** A part whose number of copies cannot grow, which requests of some kind pass
through, while parts on those requests' paths run more copies than it does. That work is capped by
the part: more copies of the others add nothing to it. A part's count cannot grow when it is

- a database that is not split by a key (Split unset or One store) and has a single primary (When
  the primary stops is not "No single primary"). It caps writes; it caps reads too when it has no
  read replica. The parts it is compared with are the tiles that write to it (or read it, when
  reads are capped) and everything in front of them.
- a cache whose Topology is Standalone: one node.
- any tile whose Maximum replicas is set and no more than its Minimum replicas (1 when unset): a
  gateway or other ready-made part with a fixed count, or anything pinned to one copy. The parts it
  is compared with are everything in front of it and behind it.

"Runs more copies" reads Minimum and Maximum replicas: a part runs more copies than one with a
fixed count of N when its Maximum (or, unset, its Minimum) is above N. Parts whose copies the design
does not state are not counted, so a design that says nothing about copies shows no ceiling.

**Single holder.** A database with one copy of its data (Copies None, or Copies unset and no read
replica) and nothing that takes over when it stops (When the primary stops is unset or "Writes
refused until it is back"). While it is stopped, what it holds is unreachable. A database split by
a key whose stores each have one copy is a single holder of each store's share.

**The inspector** lists a tile's marks under its header, each in a sentence: what is capped or
held, why (the setting or the count that fixes it), the kinds of request that pass through it (the
lanes' actions, by name), the tiles that bring it the work, and the parts whose extra copies add
nothing. The mark's tooltip on the canvas says the same.

**How a mark goes.** Only by changing the design: split the store by a key, give it a copy that
takes over (Copies set, When the primary stops "A copy is promoted" by something named), let the
part's count grow (a Maximum above its Minimum, or a cache cluster), or say that it has no single
primary. Undo brings the mark back with the setting.

**When a ceiling is acceptable.** Each mark has a question whose answer may say why:
`write-growth` (a database's ceiling; "One primary is enough" with the reckoning),
`primary-stops` (a single holder), `front-door-copies` (a gateway), `service-limits` (a service
pinned to its copies) and `ready-made-part` (a cache or an identity provider). Once that question
is answered in words, the mark stays, drawn hollow, and says "Answered in its question" with the
answer. An answer that the settings give, or a question marked as not applying, explains nothing.

**Elsewhere.** The blueprint serves each tile's marks as `marks` (`mark`, `work`, `requests`,
`via`, `copies`, `question`, `explained`, `says`); `pnpm design-notes` lists them at the top of the
builders' page and under their tile; chat's `getDesign` gives each tile its `marks`.

**Left out, for now.** A queue's fixed partitions (more consumers than partitions add nothing), and
queues and object storage as single holders: Munkee has no setting that says how many copies they
keep. See [follow-ups.md](follow-ups.md).
