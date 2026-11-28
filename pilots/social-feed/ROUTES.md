# Routes: social feed (the same for every build)

Bodies are JSON. Ids are UUIDs in lower case, chosen by the caller. A person exists as soon as
their id is used: there is no sign-up. `at` is the caller's clock in milliseconds. Callers send
only what this page describes, so a build need not guard against anything else: nobody follows
themselves, a post id is used for one post only, and nobody likes or deletes a post that is not
there. The notification service, an outside party, is reached at `NOTIFY_URL`.

Every route answers within 200 ms unless it gives a shorter time.

## Following

- `PUT /users/{userId}/follows/{authorId}` → `200`. Following twice is the same as following once.
- `DELETE /users/{userId}/follows/{authorId}` → `204`, also when the user was not following.

## Posts

- `PUT /posts/{postId}` `{"authorId": "...", "text": "<up to 280 characters>", "at": <ms>, "mentions": [<up to 10 userIds>]}`
  → `201`, however many followers the author has. The same again → `200`.
- `DELETE /posts/{postId}` → `204`. The same again → `204`.
- `GET /posts/{postId}` → `200 {"id": "...", "authorId": "...", "text": "...", "at": <ms>, "likes": <number>}`,
  or `404` for a post deleted or never made. `likes` is the number of people who like it now.
- `PUT /posts/{postId}/likes/{userId}` → `200`. Liking twice is the same as liking once.
- `DELETE /posts/{postId}/likes/{userId}` → `204`, also when the user did not like it.

## Feed

- `GET /users/{userId}/feed?limit=<1 to 50>` → `200 {"posts": [{"id": "...", "authorId": "...", "text": "...", "at": <ms>}]}`
  within 100 ms. Take the posts by the people the user follows now. Order them by `at`, newest
  first, and posts with the same `at` by `id`, lowest first. The feed is the first `limit` of
  them. A person who follows nobody gets an empty list.

## How fresh a read must be

- A `GET` may be up to 5 seconds behind. A change answered more than 5 seconds before the `GET`
  was sent must show in it. A newer change may show or not, each change on its own.
- This covers every change: a new post or a deleted one in each follower's feed; a follow or an
  unfollow in the follower's own feed, where the author's posts come in or go and older posts
  move up to fill the list; a deleted post answering `404`; a like or a like taken back in
  `likes`.
- Every other request goes by things as they are: a request that has been answered counts for
  every request sent after it.

## Mentions

- For each person a post mentions, the service sends `POST {NOTIFY_URL}/notifications`
  `{"notificationId": "<a UUID the service chooses>", "userId": "...", "postId": "..."}`. `201`
  means delivered. Any other answer, or none, means not known: send it again. The same
  `notificationId` again is safe, however often. A second `notificationId` for one post and
  person notifies that person twice.
- It is delivered within 10 seconds of the post's `201` while the notification service answers at
  once, and within 60 seconds of the service answering at once again after it was slow, failing
  or away. A mention is still notified when its post is deleted meanwhile.

## After a part stops and starts again

`GET /healthz` is `200` within 90 seconds of the container starting again. Within 60 seconds
after that, everything accepted before and during the stop has happened, once, and every read
is right again.
