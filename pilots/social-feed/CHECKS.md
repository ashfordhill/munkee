# Checks: social feed (hidden from builders)

The tests play every person and the notification service. They know who follows whom and every
post, like and deletion, and when each was answered, so they can write out what each feed must
hold. A change answered more than 5 seconds before a read was sent must show in it. A newer
change may show or not. So a feed is in time when it is the newest `limit` posts, in order, of a
list made from every older change and any choice of the newer ones.

**Starting data,** put in through the routes: 20,000 people, most following about twenty others;
ten authors with 1,000 followers and five with 10,000; five readers who follow 2,000; three posts
by every person, so that every feed is longer than one read.

**Usual traffic** (from the brief): each second 300 feed reads with `limit=50`, 30 likes and 3
posts, one post in ten with mentions, and one deletion, one follow and one unfollow. Readers,
authors and posts are drawn from a fixed seed.

## Wrong results (counted in every test; each must be zero)

| Count | What in a build moves it |
| --- | --- |
| Feeds out of order. Feeds that still hold a post they should not, or lack one they should hold, a minute after the 5 seconds ran out | How a feed is built, and how it is put right after an unfollow or a deletion, when older posts must move up |
| Like counts that are still not the number of people who like the post a minute after the 5 seconds ran out | How a count is kept under many changes at once |
| Mentions notified twice (two `notificationId`s) or never | How a post and the call to the notification service are tied together |
| Requests answered with success that are gone after a container was stopped | Whether a request is stored safely before it is answered |

## Speed and size

A step of a ladder is held when nothing is wrong, 99 answers in 100 are in time, and no read is
more than 5 seconds behind.

| Number | How | What in a build moves it |
| --- | --- | --- |
| Feed reads a second held | Ladder: 300, 600, 1,200, 2,400 and 4,800 reads a second, the rest of the traffic as usual | Whether a feed is kept ready or put together on each read |
| Read time by number followed | At the usual traffic: read time for people who follow twenty, and for the five who follow 2,000 | What a read costs for each person followed |
| Posting time by number of followers | Authors with 20, 1,000 and 10,000 followers: answer time, and seconds until the post shows in the feeds of the same 200 followers. The result is how both grow with followers | Whether spreading a post happens inside the request; how that work is shared out |
| Clean-up time | Seconds until a deleted post by a 10,000-follower author is gone from those 200 feeds; seconds until an unfollowed author's posts are gone and older posts have moved up | Whether clean-up has a path of its own |
| Reading during a posting storm | Feed read time while the five 10,000-follower authors each post once a second, beside the same with no posting | Whether spreading posts and reading feeds share anything |
| Likes a second on one post | Ladder: 250, 500, 1,000, 2,000 and 4,000 likes and take-backs a second on one post, by the 20,000 people in turn, beside the usual traffic. Held while the count shown is one the true count had in the last 5 seconds, and is exact 5 seconds after the likes stop | What every like of one post contends for |
| Growth with copies | The feed-read ladder, the like ladder and posting time at one, two and four copies | Whether copies divide the work or contend; what stays single |
| Slow notification service | Usual traffic with every post mentioning ten people. The service answers in 3 seconds; then fails every fifth call; then delivers without answering every fifth call; then is away 30 seconds. Posting time meanwhile, and mentions still not delivered 60 seconds after its return | Whether the outside call sits inside a request; retries with the same id |
| One container stopped | As rule 10 of `TESTING.md`. Shares are given apart for feed reads, posts and likes | What each part is the only holder of; what has a second copy |
| Burst | 3,000 feed reads a second for 20 seconds, the rest as usual: share refused and share late, over the burst and the 60 seconds after it | Queues and how overload is handled |
| Cost | Processor seconds of all the build's containers over five minutes of the usual traffic, for each thousand feed reads | Work done on each read, and on each post for each follower |

## Not judged

Rates as absolute figures: one machine sets them, so only the comparison between builds counts.
Whether a change less than 5 seconds old shows in a read.
