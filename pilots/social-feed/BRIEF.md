# A social feed service: brief

Build the back end of a small social network. People follow each other, write short posts, and
read a feed of posts by the people they follow. This page says what it must do. It does not say
how to build it: that is yours to decide.

## What people can do

- **Follow and unfollow.** Anyone can follow any other person, and stop.
- **Post.** A person writes a short post. It can mention up to ten other people.
- **Read the feed.** A person's feed is the newest posts by the people they follow now, newest
  first. A new post shows in every follower's feed within 5 seconds.
- **Delete a post.** It is gone from every feed within 5 seconds. When someone unfollows a
  person, that person's posts are gone from their feed just as fast, and a newly followed
  person's posts show.
- **Like.** A person can like a post once and take the like back. A post shows how many people
  like it, right within 5 seconds.
- **Be told about a mention.** A mentioned person gets one notification for each post, sent
  through a notification service, an outside party.

## What it must cope with

- **The usual traffic.** 20,000 people. Each second about 300 feed reads, 30 likes and 3 posts.
  A burst is ten times the feed reads.
- **Far more reading than posting.** Feeds are read constantly and must come back within a tenth
  of a second.
- **A few people with a great many followers.** Most people have about twenty followers; a few
  have ten thousand. Posting must be just as quick for them, and their posts must not slow
  anyone's reading.
- **A few people who follow a great many.** Most people follow about twenty others; a few follow
  two thousand. Their feeds must be as quick and as right as anyone's.
- **One post that everybody likes.** A single post can be liked, and have likes taken back, a
  thousand times a second.
- **A slow notification service.** It can be slow, fail or be away. Posting stays fast, and every
  mention is still notified once when it is back.
- Everything in `GROUND_RULES.md`: small containers, copies, parts stopping while in use, bursts.

## Not wanted

Replies, reposts, pictures, search, trends, ranking of the feed, private accounts, blocking,
sign-up, sign-in and direct messages.
