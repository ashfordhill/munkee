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

## Lines that say more than a call

**A tile both lanes enter.** A tile has at most one entry in each lane, so both actions can reach
the same tile directly (a front door that both reading and writing go through): drag from the
other action onto it in Connect mode, or `linkTiles` from the other lane through chat. The tile
then sits in the band between the two lanes, with a line from each action. A second entry in the
same lane is refused, and so is moving one entry into the lane the other holds ("Gateway already
starts the download lane."). Each entry is its own line, with its own note; the blueprint and the
builders' page list one entry for each action. Designs stored before keep reading as they did.

**A queue kept in a database.** A queue whose messages are rows in a database (a table that the
services publishing to it write inside their own transactions and a worker drains: an outbox) is
drawn as a solid line from the queue to that database, labelled Kept in: in Connect mode, from the
queue's link fan (Database), or by `linkTiles` from the queue. A queue is kept in one database.
The line has no publish or consume role and no read or write access; its inspector says what it
means. With it the questions of both apply to both:

- the queue's `primary-stops` and `ready-made-part` are answered by the line (the queue has the
  database's copies, product and allowance), and a service that writes that database and publishes
  to the queue has its `publish-when-queue-away` answered (the message is written with the change);
- the database's `write-growth` counts the queue's publishers and consumers among its writers, and
  its growth marks count their copies and name them in place of the queue;
- the queue's own questions about its messages (order, pace, failing messages, age) stay as they
  were.

A tile's list of connections says "Transcode jobs is kept in Library DB". The builders' page says
it under the queue ("Kept in Ledger: its messages are rows there, which
Payments writes inside its own transactions and Settler drains."), under the database ("Keeps the
messages of Settlements.") and as the line's own section.

## Growth marks

Two facts about the graph, worked out by `growth-marks.ts` in the spec package from the design's
blueprint, the same every time for the same design. They are shown so that a person reviewing the
diagram sees at a glance where the design cannot grow and what it cannot lose, without reading
notes. A mark says what the design does, never what it should do. It is plain ink, not a warning's
colour, and it has no button to dismiss it.

**Growth ceiling.** A part whose number of copies cannot grow, which requests of some kind pass
through, while parts on those requests' paths run more copies than it does. That work goes to the
part's fixed count however many copies the others run. Whether the count carries the load is not
the mark's to say: its question asks. A part's count cannot grow when it is

- a database that is not split by a key (Split unset or One store) and has a single primary (When
  the primary stops is not "No single primary"). It caps writes; it caps reads too when it has no
  read replica. The parts it is compared with are the tiles that write to it (or read it, when
  reads are capped) and everything in front of them. Which tile writes a store is its Written by
  ([studio-settings.md](studio-settings.md)).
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
held, why (the settings or the count it rests on, set or not: "Split and When the primary stops not
set"), the parts whose copies, however many, do not change it, the tiles that bring it the work
and the kinds of request that pass through it (the lanes' actions, by name). For example: "Library
DB is one store with a single primary (Split and When the primary stops not set), so every read and
write to it goes to one copy, however many copies of Catalog API (2 to 8 copies) and Upload API (2
to 4 copies) run. Reads and writes come from Catalog API and Upload API, for Watch and Upload." It
says what the design does and nothing about what it should do. The mark's tooltip on the canvas
says the same.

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
