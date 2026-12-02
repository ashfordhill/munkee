# Zulip 1.3.0 — architecture review

Reviewed: the tree in `src/` as released (1.3.0, 2015-09-25). All paths below are relative to `src/`; `file:N` is a line number.

**Scope limits.** The tree has no `tools/`, `static/`, `bots/`, `zilencer/` or `analytics/` directories, although scripts and docs refer to them. So I could not judge the browser client (reconnect and back-off behaviour), the release build, or the monitoring scripts. The production model reviewed is the one the installer builds: "Voyager", everything on one server (`zproject/settings.py:180-185`, `puppet/zulip/manifests/voyager.pp:1-5`).

**Marker.** A dagger (†) means the claim also rests on a library or daemon default that the tree neither sets nor shows; treat those as expected, not proven.

---

## 1. The architecture in brief

### 1.1 Shape

One Ubuntu 14.04 host runs everything. `scripts/lib/install` applies the Puppet class `zulip::voyager`, which pulls in nginx, supervisor, RabbitMQ, memcached, PostgreSQL 9.3 and Redis (`puppet/zulip/manifests/voyager.pp:1-5`, `app_frontend.pp:1-4`, `postgres_appdb.pp`, `redis.pp`). The stated minimum is 2 CPUs, 4 GB RAM, 100 GB disk (`README.prod.md:3-8`).

### 1.2 Parts

| Part | What it does | Files |
|---|---|---|
| nginx | TLS; serves `/static/`, `/user_uploads`, `/user_avatars` from disk; sends long-poll and SockJS paths to Tornado on `localhost:9993`; sends everything else to Django over a FastCGI unix socket | `puppet/zulip/files/nginx/nginx.conf`, `sites-available/zulip-enterprise`, `zulip-include-frontend/app`, `zulip-include-frontend/upstreams` |
| Django (`zulip-django`) | All ordinary HTTP: pages, JSON/REST API, webhooks, uploads. `manage.py runfcgi maxchildren=20` | `puppet/zulip/files/supervisor/conf.d/zulip.conf:10-43`, `zproject/urls.py`, `zerver/views/`, `zerver/lib/actions.py` |
| Tornado (`zulip-tornado`) | One process. Holds every client's event queue in memory, serves long-poll `get_events`, and accepts web message sends over SockJS. Runs Django middleware and views inside the Tornado loop | `zerver/management/commands/runtornado.py`, `zerver/tornadoviews.py`, `zerver/lib/event_queue.py`, `zerver/lib/socket.py` |
| Queue workers | 13 single processes plus 5 `message_sender` processes, each `manage.py process_queue <name>` | `zulip.conf:59-267`, `zerver/worker/queue_processors.py`, `zerver/lib/queue.py` |
| `deliver_email` | Polls the `ScheduledJob` table and sends delayed email by SMTP | `zerver/management/commands/deliver_email.py` |
| `process_fts_updates` | Listens for Postgres `NOTIFY` and fills the full-text search column, one message at a time | `puppet/zulip/files/postgresql/process_fts_updates`, `zerver/migrations/0001_initial.py:23-50` |
| cron | Weekly `supervisorctl restart all`; per-minute RabbitMQ checks | `puppet/zulip/files/cron.d/` |
| Optional | Apache mod_wsgi on `127.0.0.1:8888` for `REMOTE_USER` SSO; Postfix piping mail into `manage.py email-mirror`, or IMAP polling by cron; Camo image proxy | `manifests/apache_sso.pp`, `postfix_localmail.pp`, `files/postfix/master.cf:113-114`, `zerver/management/commands/email-mirror.py` |

### 1.3 Stores

- **PostgreSQL 9.3**, local socket (`zproject/settings.py:289-313`). Core tables: `Realm`, `UserProfile`, `Stream`, `Recipient`, `Subscription`, `Message`, and `UserMessage`, which has one row per recipient per message (`zerver/models.py`). Also presence, activity, push tokens, `ScheduledJob`, confirmations, `django_session`, a cache table, and `fts_update_log`. Search is a `tsvector` column with a GIN index.
- **Local disk.** Uploads and avatars under `/home/zulip/uploads` (`zproject/local_settings_template.py:89`, `zerver/lib/upload.py:155-186`); S3 is an alternative. Tornado's event-queue dump at `/home/zulip/tornado/event_queues.json`. Failed queue events under `/var/log/zulip/queue_error/`. Logs, deployment trees, and `/etc/zulip` (`zproject/settings.py:734-747`).
- **Redis**, no persistence (`puppet/zulip/files/redis/redis.conf:86-88, 268`). Holds rate-limit counters (`zerver/lib/rate_limiter.py`), the status of each web message send (`zerver/lib/socket.py:61-62, 193-197`) and reply-by-email tokens (`zerver/lib/email_mirror.py:70-96`).

### 1.4 Queues

RabbitMQ on localhost, durable queues, persistent JSON messages (`zerver/lib/queue.py:39-42, 72-82`).

| Queue | Producer | Consumer |
|---|---|---|
| `notify_tornado` | Django and workers, for every event (`event_queue.py:701-707`) | Tornado (`runtornado.py:85`) |
| `message_sender` | Tornado, for each web send (`socket.py:200-208`) | 5 workers running the Django view (`queue_processors.py:268-313`) |
| `tornado_return` | those workers | Tornado (`runtornado.py:86`) |
| `user_activity` | every authenticated request (`zerver/decorator.py:54-69`) | 1 worker |
| `user_presence`, `user_activity_interval` | presence pings (`actions.py:1879-1897`) | 1 worker each |
| `missedmessage_emails`, `missedmessage_mobile_notifications` | Tornado (`event_queue.py:495-521, 607-616`) | 1 worker each |
| `invites`, `signups`, `digest_emails`, `email_mirror` | Django, commands, the mail pipe | 1 worker each |
| `error_reports`, `feedback_messages`, `slow_queries` | log handler, views, middleware | 1 worker each |

Three other queues exist outside RabbitMQ: the `ScheduledJob` table, the `fts_update_log` table, and the per-client event queues in Tornado's memory (`event_queue.py:275-280`).

### 1.5 Caches

- **memcached**, 512 MB (`puppet/zulip/files/memcached.conf:23`). Holds pickled model objects (users by id and email, streams, recipients, clients, huddles, messages), compressed message dicts, per-realm user, bot and alert-word lists, and sessions (`zerver/lib/cache.py`, `zerver/lib/cache_helpers.py`, `zproject/settings.py:327-346`). Keys carry a prefix stored in each deployment directory (`cache.py:40-70`).
- **Database cache table** `third_party_api_results`, for tweet data, effectively without expiry (`settings.py:335-345`).
- **In-process**: the client-name map (`models.py:563-568`), "per-request" recipient and filter caches (`models.py:37-57, 238-243`), Markdown engines per realm.

### 1.6 Outside services

SMTP relay for all email. Optional IMAP mailbox. APNs and GCM for mobile push (`zerver/lib/push_notifications.py`). Twitter API and Dropbox page fetches during Markdown rendering (`zerver/lib/bugdown/__init__.py:94-145, 152-161`). Gravatar, loaded by browsers (`zerver/lib/avatar.py:39-41`). Google OAuth (`zerver/views/__init__.py:668-720`). LDAP. S3. statsd. `zulip.com` for feedback and error reports (`settings.py:463-466`). At install and upgrade: a Launchpad PPA and `zulip.com/dist` (`scripts/lib/install:6-21`).

### 1.7 How they connect

- **Page load.** Django's `home` view asks Tornado over HTTP to create an event queue, builds the whole initial state, then asks Tornado again for events that arrived meanwhile (`views/__init__.py:884-1070`, `actions.py:2528-2552`, `event_queue.py:447-483`).
- **Send from the web.** Browser → SockJS → Tornado writes status to Redis → RabbitMQ `message_sender` → worker renders Markdown and inserts one `Message` and N `UserMessage` rows → memcached → RabbitMQ `notify_tornado` → Tornado appends to each recipient's queues and answers their long-polls. The result returns by `tornado_return` → Tornado → browser (`socket.py:151-277`, `actions.py:404-550`, `event_queue.py:563-658`).
- **Receive.** Clients long-poll Tornado; a heartbeat ends each poll after 45–55 s (`event_queue.py:46, 153-164`).
- **Offline notification.** Tornado decides at delivery time, from a presence snapshot carried in the event, whether to queue email and push work (`event_queue.py:529-618`).

---

## 2. Weaknesses

### The ten I would fix before wide production use

1. No backup, replication or restore procedure for anything (X1).
2. The installer drops the database if it is run again (X2).
3. Failed queue work is acknowledged and discarded; after a database restart, workers are expected to discard everything until restarted (L1, D6).
4. A broker restart longer than a few seconds is expected to leave all 18 workers dead until someone notices (D6).
5. RabbitMQ, Redis, memcached and Tornado are each a hard dependency of ordinary requests, with no timeouts on several calls (D2–D5, S2).
6. Tornado is one process, cannot be split, and does blocking I/O on its loop (G2, S1).
7. Presence and whole-realm payloads cost O(users) per request and O(users²) overall (G5–G8).
8. Errors, browser errors and slow queries are reported nowhere, and the shipped monitoring hooks point at files that do not exist (P1, P2).
9. Logs, sessions and several tables grow without limit; worst-case logs exceed the recommended disk (M1–M5).
10. Upgrades are a full outage with a whole-OS package upgrade inside, unpinned dependencies and no rollback (U1–U5).

---

### 2.1 Limits on growth

**G1. Single-host topology is fixed in code.**
*Part:* settings and service wiring.
*What goes wrong:* the only way to grow is a bigger machine, and there is no standby. RabbitMQ is `'localhost'` in code. memcached, Redis and Tornado addresses are assigned in `settings.py` after the operator's file is imported, so the operator cannot override them. Only Postgres can move. Uploads sit on local disk behind an nginx alias. `deliver_email` says it must not run on two machines.
*Files:* `zerver/lib/queue.py:40`; `zproject/settings.py:78-83, 282, 309-313, 329-333, 353-354`; `puppet/zulip/files/nginx/zulip-include-frontend/upstreams`; `sites-available/zulip-enterprise:15-25`; `zerver/management/commands/deliver_email.py:7-9, 72-74`.

**G2. All real-time state lives in one Tornado process.**
*Part:* Tornado.
*What goes wrong:* one Python thread on one core delivers every event to every client. Event queues are module-level dicts; queue ids come from a process-local counter; `notify_tornado` and `tornado_return` are plain work queues, so a second Tornado would take half the messages and miss the rest. For each message the loop walks every recipient and every one of their clients. Throughput is capped at (messages per second × recipients) on one core, and nothing in the design lets it be shared.
*Files:* `zerver/lib/event_queue.py:275-318, 563-658`; `zerver/management/commands/runtornado.py:82-114`; `zerver/lib/socket.py:43-57, 253-277`; `zulip.conf:45-46`.

**G3. Every message is fanned out on write, three times.**
*Part:* send path.
*What goes wrong:* a message to a stream with N subscribers inserts N `UserMessage` rows in the request's transaction, builds a JSON event listing N users with flags and presence, sends it through RabbitMQ, and has Tornado loop over N users. Cost and latency of one send grow linearly with stream size; a 10,000-subscriber stream makes every message a 10,000-row insert and a large broker message.
*Files:* `zerver/lib/actions.py:446-460, 466-494, 501-536`.

**G4. 32-bit keys on the fastest-growing tables.**
*Part:* schema.
*What goes wrong:* `Message.id` and `UserMessage.id` are `AutoField` (32-bit). `UserMessage` grows by recipients × messages, so it reaches 2.1 billion rows long before messages do: 1,000 messages a day to a 5,000-member stream uses it up in about 14 months. `UserProfile.pointer` and `fts_update_log.message_id`/`id` are 32-bit too. The model comment already calls schema changes on this table "unpleasant".
*Files:* `zerver/migrations/0001_initial.py:40, 144, 361`; `zerver/models.py:289, 1011-1013`.

**G5. Presence costs O(users) per ping and per send.**
*Part:* presence.
*What goes wrong:* every presence ping returns the whole realm's presence, read from the database with no cache and no age cut-off. The code comment says browsers ping about every 50 seconds. N users therefore read N×(clients) rows N times a minute. The same query runs once per message sent, and again per message inside a batch. Each user coming online also sends an event addressed to every active user.
*Files:* `zerver/views/__init__.py:1874-1901`; `zerver/models.py:1170-1205`; `zerver/lib/actions.py:503, 1815-1820, 1866-1877, 2283-2288`.

**G6. Each page load ships whole-realm state.**
*Part:* `home` and `register`.
*What goes wrong:* initial state includes every active user, all presence, and the full subscriber list of every stream the user is or was subscribed to. With default streams that everyone joins, the payload is streams × users per page load.
*Files:* `zerver/lib/actions.py:2211-2272, 2317-2390`; `zerver/views/__init__.py:962-1028`.

**G7. Small changes are broadcast to the whole realm; subscription changes fan out per subscriber.**
*Part:* event generation.
*What goes wrong:* a name change, a new user, a stream created, a presence change: each builds an event with the list of all active user ids. Subscribing a user sends the new subscriber a list of all subscriber emails, and sends a `peer_add` to every existing subscriber. Unsubscribing publishes one RabbitMQ message per remaining subscriber. Deactivating a stream removes each realm user one at a time, so it is O(users²) publishes inside one request.
*Files:* `zerver/lib/actions.py:89-90, 109-115, 297-300, 1013-1034, 1129-1142, 1183-1211, 1354-1365`.

**G8. Whole-realm lists are single cache values, rebuilt on any profile save.**
*Part:* memcached use.
*What goes wrong:* the active-user list and alert-word map are one cache entry per realm. They are deleted on every full `UserProfile` save, and on any save touching a name, email, active flag or alert words, then rebuilt from the database. Every Markdown render loads the full user list to build name lookups. At several thousand users the pickled list is expected to pass memcached's per-item limit †, after which it cannot be cached at all and every send, page load and realm-wide event re-reads the user table.
*Files:* `zerver/lib/cache.py:264-284`; `zerver/models.py:1070-1082`; `zerver/lib/alert_words.py:7-12`; `zerver/lib/bugdown/__init__.py:1063-1070`; `puppet/zulip/files/memcached.conf` (no `-I`).

**G9. Worker counts are fixed in a Puppet-managed file.**
*Part:* supervisor config.
*What goes wrong:* at most 20 Django requests run at once, for everything including uploads, searches and exports. At most 5 web sends run at once. Every other queue has one consumer. `user_activity` gets one event per authenticated request and its single worker does two or three queries per event, so it is the first queue to fall behind as traffic grows.
*Files:* `puppet/zulip/files/supervisor/conf.d/zulip.conf:11, 59-71, 171-185`; `zerver/decorator.py:54-69`; `zerver/lib/actions.py:1803-1813`.

**G10. Search is one English configuration, indexed by one sequential process.**
*Part:* full-text search.
*What goes wrong:* the dictionary is US English only, so other languages search poorly. The indexer reads the whole pending log, then issues one `UPDATE` per message. Any bulk change (import, topic rename across many messages, re-render) queues behind it and search lags.
*Files:* `zerver/migrations/0001_initial.py:23-50`; `puppet/zulip/files/postgresql/process_fts_updates:8-17`; `zerver/views/messages.py:267-291`.

**G11. History only grows, and indexes do not match the read paths.**
*Part:* schema and queries.
*What goes wrong:* there is no retention or archival (see X8). The only indexes are single-column ones, `(user_profile, message)`, and two `upper()` indexes. Narrowing to a quiet stream, topic, sender or PM thread is a walk back through the user's whole history filtering as it goes, so those views slow down as history grows.
*Files:* `zerver/migrations/0001_initial.py:144-154, 383-412`; `zerver/migrations/0003_custom_indexes.py`; `zerver/views/messages.py:446-463, 514-542`.

**G12. Multi-organisation hosting is not safe to rely on.**
*Part:* realm handling.
*What goes wrong:* behaviour is special-cased on literal domains (`mit.edu`, `zulip.com`, `robinhood.io`). The installer always creates a `zulip.com` realm first. Presence then looks up mobile devices for `realm_id=1` only, so on a normal install the customer's realm never gets correct "pushable" data. The realm export loads rows for all realms and filters in Python.
*Files:* `zerver/models.py:500, 1187-1191`; `zerver/lib/actions.py:391-394`; `zproject/backends.py:15-21`; `zerver/management/commands/initialize_voyager_db.py:39`; `zerver/views/__init__.py:1143-1178`.

---

### 2.2 A part whose stop takes others down

**D1. One machine, one disk.**
*Part:* deployment.
*What goes wrong:* a full disk or memory exhaustion stops Postgres, RabbitMQ, Redis and the application together. Uploads, logs and the database share the disk, and none of the first two is bounded (M1, M2, M10).
*Files:* `puppet/zulip/manifests/voyager.pp:1-5`; `README.prod.md:3-8`.

**D2. RabbitMQ down means every authenticated request fails.**
*Part:* request authentication.
*What goes wrong:* authenticating a request publishes a `user_activity` event, with no error handling. If the broker is down, the publish raises and the request returns 500. That covers the whole JSON and REST API, not just background features. Message sends also fail after their database commit (L4).
*Files:* `zerver/decorator.py:54-69, 125-134, 284-290`; `zerver/lib/queue.py:27-31, 88-95, 256-261`.

**D3. Tornado down or stuck takes Django with it.**
*Part:* Django → Tornado calls.
*What goes wrong:* loading the app and registering an API client both call Tornado over HTTP, twice, with no timeout. If Tornado is down, nobody can load the app. If Tornado is stuck, each such request pins a Django child indefinitely †; with 20 children, the whole web tier is soon exhausted, including endpoints that never needed Tornado.
*Files:* `zerver/lib/event_queue.py:447-483`; `zerver/lib/actions.py:2528-2552`; `zerver/views/__init__.py:909-910`; `zulip.conf:11`.

**D4. Redis is documented as "rate limiting" but is in the send path.**
*Part:* Redis.
*What goes wrong:* every API-key request calls Redis three times with no error handling, so with Redis down all bots, mobile clients and API long-polls fail. Each web send writes to Redis in Tornado before queueing, and the sender worker writes again. The Redis client has no socket timeout, so a hung Redis blocks Tornado's only thread.
*Files:* `README.md:50`; `zerver/decorator.py:512-530`; `zerver/lib/rate_limiter.py:99-205`; `zerver/lib/socket.py:59, 193-197`; `zerver/worker/queue_processors.py:309-311`; `zerver/lib/redis_utils.py:8`.

**D5. memcached down means every request fails; memcached restarted means a stampede.**
*Part:* cache layer.
*What goes wrong:* cache reads and writes have no error handling, and sessions use the cached backend, so losing memcached fails all requests †. After a restart the cache is empty and every process refills it from Postgres at once; nothing prevents many processes computing the same entry.
*Files:* `zerver/lib/cache.py:81-135`; `zproject/settings.py:327-333`.

**D6. A broker or database restart is expected to leave workers dead or discarding.**
*Part:* queue workers.
*What goes wrong (broker):* a worker connects in its constructor and exits if that fails. supervisor's defaults, shown commented in the file, are three start retries; a worker that fails three quick starts is left stopped †. So a RabbitMQ restart of more than a few seconds, or a boot where supervisor wins the race, is expected to leave all 18 workers down. Web sends then queue silently and are delivered whenever someone restarts the workers. No alert exists (P1).
*What goes wrong (database):* workers hold one database connection for life and never run Django's stale-connection clean-up. After a Postgres restart every query is expected to fail †. The worker catches the error, writes the event to a file, acknowledges it and continues (L1). The worker looks healthy while discarding all its work.
*Files:* `zerver/worker/queue_processors.py:55-83`; `zerver/lib/queue.py:20-31`; `zulip.conf:17-21`; `zproject/settings.py:296`; `zerver/lib/db.py:41-43`.

**D7. A slow or broken mail relay reaches into requests.**
*Part:* email.
*What goes wrong:* sign-up confirmation and password-reset mail are sent inside the web request. A Markdown rendering failure mails the admins from inside the send path with `fail_silently=False`, so a mail failure turns a bad message into a 500. The missed-message worker and `deliver_email` crash on SMTP errors (L2, L10).
*Files:* `confirmation/models.py:95`; `zerver/views/__init__.py:820-829`; `zproject/urls.py:34-38`; `zerver/lib/bugdown/__init__.py:1079-1094`.

**D8. The weekly restart is a planned outage.**
*Part:* cron.
*What goes wrong:* every Sunday at 06:00 host time all processes restart, described as a guard against memory leaks. Everyone is disconnected, workers are interrupted mid-task (L3), and the reconnect load follows (O6). The schedule is in a Puppet-managed file, so moving it is undone at the next upgrade (U6).
*Files:* `puppet/zulip/files/cron.d/restart-zulip`; `README.prod.md:89-92`.

**D9. If the search indexer stops, search goes stale without any sign.**
*Part:* `process_fts_updates`.
*What goes wrong:* new and edited messages are simply not found, and the log table grows. It also has no reconnect logic; it relies on supervisor restarting it.
*Files:* `puppet/zulip/files/postgresql/process_fts_updates:30-53`; `supervisor/conf.d/zulip_db.conf`.

**D10. Third parties sit inside sending and login.**
*Part:* Markdown rendering, Google login.
*What goes wrong:* a tweet link waits up to 3 s on Twitter and a Dropbox link up to 1 s per link, inside the send. Google login makes two calls with no timeout.
*Files:* `zerver/lib/bugdown/__init__.py:111-117, 152-161`; `zerver/views/__init__.py:680-702`.

---

### 2.3 Overload

**O1. Most of the surface has no rate limit.**
*Part:* rate limiting.
*What goes wrong:* limits apply only to API-key requests. Browser-session endpoints have none. Unauthenticated endpoints have none: password guessing against `fetch_api_key` and the login form, and unlimited confirmation and reset email to any address. The code carries a TODO for per-IP limits.
*Files:* `zerver/decorator.py:284-309, 512-569` (TODO at 558); `zerver/views/__init__.py:820-855, 1849-1865`.

**O2. Request sizes are unbounded.**
*Part:* views.
*What goes wrong:* `num_before` and `num_after` have no maximum, so one request can load a user's entire history into a Django child. The flag update accepts any number of ids, or `all`. Invite and principal lists are uncapped. The admin `export` loads every `UserMessage`, `Message`, `Subscription` and `Recipient` row in the database, with related objects, into memory before filtering; its size guard counts only the caller's realm.
*Files:* `zerver/views/messages.py:439-441, 610-619`; `zerver/lib/actions.py:1917-1925`; `zerver/views/__init__.py:1122-1187, 524-528`; `zproject/urls.py:174-175`.

**O3. Event queues are unlimited in number and length.**
*Part:* Tornado.
*What goes wrong:* each `register` call and each page load creates a new queue. There is no cap per user. A client may ask for a queue to live a week. Queues have no maximum length. A misbehaving bot registering in a loop, or a reload storm, multiplies queues that each receive a copy of every event until Tornado runs out of memory.
*Files:* `zerver/tornadoviews.py:53-65`; `zerver/lib/event_queue.py:34-39, 71, 192-236, 308-318`.

**O4. Nothing pushes back when work outruns workers.**
*Part:* RabbitMQ use.
*What goes wrong:* queues are declared with no length limit or expiry. A slow or stopped consumer lets its queue grow until the broker's own alarms stop all publishers †, which then stalls every request (D2). Tornado buffers publishes in an unbounded list while disconnected.
*Files:* `zerver/lib/queue.py:72, 203-217`; `puppet/zulip/files/rabbitmq/rabbitmq.config`.

**O5. Five slow messages stop web sending.**
*Part:* Markdown rendering.
*What goes wrong:* a render may take 5 s before it is abandoned. The timeout raises an exception in another thread, and the code's own docstring says the thread may keep running. Each such message holds one of five sender workers, then sends an admin email. Any user can submit such content repeatedly.
*Files:* `zerver/lib/bugdown/__init__.py:1074-1094`; `zerver/lib/timeout.py:15-29, 66-77`; `zulip.conf:185`.

**O6. Every restart invites everyone back at once.**
*Part:* Tornado start-up and `home`.
*What goes wrong:* on start Tornado sends a `restart` event to every client so they reload. Each reload runs the most expensive view (G6) and two calls into Tornado. The same happens if the queue dump is lost and every client gets "Bad event queue id". Whether clients spread out their reloads is in JavaScript that is not in the tree.
*Files:* `zerver/lib/event_queue.py:406-434`; `zerver/tornadoviews.py:71-73`; `zproject/settings.py:52-54`.

**O7. No statement timeout, and several queries scale with history.**
*Part:* database.
*What goes wrong:* a slow query holds a Django child until it finishes. Candidates: quoted-phrase search uses `ILIKE '%…%'`; the unread count joins and counts everything past the pointer; finding the first unread message walks the user's rows when nothing is unread.
*Files:* `puppet/zulip/files/postgresql/postgresql.conf.template:471`; `zerver/views/messages.py:282-288, 497-512`; `zerver/views/__init__.py:857-874`.

**O8. Each inbound email starts a Django process.**
*Part:* email gateway (Postfix mode).
*What goes wrong:* Postfix runs `manage.py email-mirror` per message, and `manage.py` itself spawns a second Python process to log the command. A burst of mail becomes a burst of heavyweight processes. Bodies up to 25 MB are then placed in RabbitMQ as JSON.
*Files:* `puppet/zulip/files/postfix/master.cf:113-114`; `manage.py:12-14`; `zerver/management/commands/email-mirror.py:157-173`.

**O9. Uploads have no quota and are read whole.**
*Part:* uploads.
*What goes wrong:* a 25 MB upload is spooled to disk and then read fully into a Django child. There is no per-user or per-realm limit, so one user can fill the shared disk (D1). Avatar resizing opens any image without a size check.
*Files:* `puppet/zulip/files/nginx/nginx.conf:21`; `zerver/lib/upload.py:44-50, 197-199`.

**O10. Clients choose their own name, and names are stored.**
*Part:* client tracking.
*What goes wrong:* the `client` parameter or User-Agent becomes a `Client` row, a key in a never-cleared dict in every process, and a dimension of `UserActivity` and `UserPresence` rows. A name over 30 characters is a database error.
*Files:* `zerver/decorator.py:98-134`; `zerver/models.py:560-576, 1135-1144`.

**O11. Some single requests do realm-sized work.**
*Part:* admin actions.
*What goes wrong:* announcing a new stream in a realm without a notifications stream sends a PM to every user, each running the presence query. Renaming a stream loads every message id in it and issues three bulk cache deletes. Deactivating a user or realm decodes every session in the table.
*Files:* `zerver/views/__init__.py:1512-1525`; `zerver/lib/actions.py:168-189, 246-263, 1526-1545`.

---

### 2.4 Slowness and timeouts

**S1. Tornado does blocking work on its only thread.**
*Part:* Tornado.
*What goes wrong:* every long-poll runs the Django middleware stack and view synchronously: a session read from memcached or Postgres, a user lookup, and for API clients three Redis calls. Socket authentication does two database queries. A one-second stall in any of those stores freezes event delivery for everyone for that second. After a restart, all clients re-authenticate together.
*Files:* `zerver/management/commands/runtornado.py:145-175, 191-314`; `zerver/lib/socket.py:28-41, 104-149`; `zerver/lib/event_queue.py:523-527`.

**S2. Several calls have no timeout.**
*Part:* inter-process and outbound calls.
*What goes wrong:* Django → Tornado (D3), Google OAuth, the Redis client, and the RabbitMQ connection are all created without timeouts †. Failures show up as hung workers, not errors.
*Files:* `zerver/lib/event_queue.py:460, 473, 695`; `zerver/views/__init__.py:680, 698`; `zerver/lib/redis_utils.py:8`; `zerver/lib/queue.py:39-42`.

**S3. A web send crosses about ten hops and three single-threaded points.**
*Part:* send path.
*What goes wrong:* latency is the sum of Tornado, Redis, RabbitMQ, a worker, Markdown, N inserts, memcached, a presence query, RabbitMQ again, and Tornado twice (see 1.7). Any queue backlog or busy Tornado loop is felt directly as typing-to-delivery delay, and it grows with stream size (G3).
*Files:* `zerver/lib/socket.py:151-277`; `zerver/worker/queue_processors.py:276-313`; `zerver/lib/actions.py:404-550`.

**S4. Restarts get slower as data grows.**
*Part:* `restart-server`.
*What goes wrong:* before restarting, it loads every user, recipient, stream, huddle and session row, plus the last 75,000 messages with related objects, to warm the cache. Sessions are never purged (M5), so this step grows for ever and may itself exhaust memory. Tornado then has 30 s to dump its queues (L7).
*Files:* `scripts/restart-server:25-26`; `zerver/lib/cache_helpers.py:18, 27-33, 54-57, 65-90`.

**S5. Offline notifications are slow and serial.**
*Part:* missed-message email.
*What goes wrong:* one worker wakes every two minutes and sends each email synchronously. A slow relay delays everyone behind it.
*Files:* `zerver/worker/queue_processors.py:163-180`; `zerver/lib/notifications.py:243-246, 305-308`.

---

### 2.5 Duplicate, lost or out-of-order work

**L1. A failed queue event is acknowledged and dropped.**
*Part:* all standard workers.
*What goes wrong:* any exception is logged, the event is appended to `queue_error/<queue>.errors`, and the handler returns normally, so the broker deletes it. A transient failure (mail relay, database, Redis) loses invitations, pushes, presence, and web sends. Nothing retries.
*Files:* `zerver/worker/queue_processors.py:59-73`; `zerver/lib/queue.py:97-109`.

**L2. Two workers acknowledge before they process.**
*Part:* missed-message and slow-query workers.
*What goes wrong:* they drain the queue, acknowledging each item, then work through the batch. A crash, an SMTP error (uncaught, so the process exits) or the weekly restart loses the whole batch for all users.
*Files:* `zerver/lib/queue.py:116-132`; `zerver/worker/queue_processors.py:163-180, 243-266`.

**L3. Stopping a worker mid-task can duplicate its work.**
*Part:* worker shutdown.
*What goes wrong:* the SIGTERM handler exits from wherever the code is. If a sender worker has committed a message but not yet acknowledged, the broker redelivers it and the message is posted twice. The same applies to invitation mail and pushes. This happens at every deploy and every Sunday.
*Files:* `zerver/management/commands/process_queue.py:26-36`; `zerver/lib/queue.py:98-104`; `zerver/worker/queue_processors.py:276-313`.

**L4. The database commit and the event publish are separate.**
*Part:* send path and API client.
*What goes wrong:* a message is committed, then published. If the publish fails, the message exists but no client is told and no notification is queued; the sender gets a 500. The bundled API client retries any 5xx up to ten times, and the server has no idempotency key, so bots post duplicates.
*Files:* `zerver/lib/actions.py:466-536`; `api/zulip/__init__.py:214-231, 255-259`.

**L5. Publishes are unconfirmed, and Tornado never rejects.**
*Part:* queue client.
*What goes wrong:* there are no publisher confirms, so a publish the broker never stored looks successful. If Tornado's handler raises partway through delivering an event, the message is neither acknowledged nor rejected; it is redelivered after the next reconnect, and clients that already got it get it again.
*Files:* `zerver/lib/queue.py:76-86, 219-231`.

**L6. Tornado replays old publishes on every reconnect.**
*Part:* `TornadoQueueClient`.
*What goes wrong:* publishes made while the channel is not ready are stored as callbacks and run when it opens. The list is never cleared. Every later reconnect runs them again. A web send deferred during one broker blip is therefore re-sent as a new chat message at each future reconnect, as are deferred notification events.
*Files:* `zerver/lib/queue.py:159, 177-186, 203-213`; `zerver/lib/socket.py:200-208`.

**L7. Event queues survive only a clean, fast shutdown.**
*Part:* Tornado persistence.
*What goes wrong:* queues are written once, at exit, straight to the final file name. supervisor kills the process after 30 s, so a large dump is cut short; an unparseable file is logged and ignored. A crash writes nothing. On load the file is moved aside, so a second crash loses it. Clients then get "Bad event queue id" and must start over; the bundled client's own comment says missed events cannot be recovered. Non-message events (subscriptions, flags, edits) have no back-fill at all.
*Files:* `zerver/lib/event_queue.py:363-434`; `zulip.conf:50-51`; `api/zulip/__init__.py:346-356`.

**L8. Order is not guaranteed.**
*Part:* send path.
*What goes wrong:* five workers share one queue, so two quick messages from one user can be stored in the opposite order. Events are published after commit by many processes, so clients can receive message ids out of order.
*Files:* `zulip.conf:171-185`; `zerver/lib/actions.py:496-536`.

**L9. Some notifications are never sent.**
*Part:* offline notification.
*What goes wrong:* the decision is made once, at delivery, from a presence snapshot. A PM that arrives within 140 s of the user's last activity gets no email or push; the later clean-up hook covers mentions only. GCM retry is a TODO that logs and drops.
*Files:* `zerver/lib/event_queue.py:495-521, 529-561, 601-618`; `zerver/lib/push_notifications.py:161-163`.

**L10. Email in both directions can duplicate or stall.**
*Part:* email mirror and `deliver_email`.
*What goes wrong (inbound, IMAP mode):* a bad message triggers an error report to a stream named `errors`, which a default install does not have. That raises, the batch is not marked deleted, and the next run re-posts the earlier messages. This repeats every run.
*What goes wrong (outbound):* a job is sent and then deleted, so a crash between repeats it. An SMTP exception kills the process, which restarts and hits the same job, blocking every job behind it.
*Files:* `zerver/lib/email_mirror.py:28-31, 267-285`; `zerver/management/commands/email-mirror.py:86-101`; `zerver/management/commands/initialize_voyager_db.py:56-59`; `zerver/management/commands/deliver_email.py:76-88`.

**L11. The cache can disagree with the database for a week.**
*Part:* cache invalidation.
*What goes wrong:* user objects are loaded from memcached, changed, and saved with one field. The save hook then writes that whole in-memory object back to the cache. Two requests changing different fields overwrite each other's cached copy, and the entry lives seven days. The hook also fires before commit, so a rolled-back change stays cached. Renaming a user does not refresh cached PM recipient names or message dicts. Subscription changes compute "occupied streams" in a transaction the code says should be serialisable and is not.
*Files:* `zerver/lib/cache.py:255-266`; `zerver/models.py:59-80, 419, 1062-1068`; `zerver/lib/actions.py:1079-1085, 1354-1365`; `zerver/views/__init__.py:1318-1333`.

**L12. Sign-up is several unrelated steps.**
*Part:* registration.
*What goes wrong:* creating the user, subscribing, back-filling messages and notifying are not one transaction. A failure partway (for example D2) leaves an account with no subscriptions, and a retry reports that the user already exists.
*Files:* `zerver/views/__init__.py:314-348, 370-435`.

---

### 2.6 Data loss

**X1. Nothing is backed up and nothing is replicated.**
*Part:* whole system.
*What goes wrong:* the tree has no backup script, cron job, WAL archiving, standby or restore instructions. The production README does not mention backups. A disk failure loses all messages, uploads and the secrets needed to read sessions.
*Files:* `README.prod.md`; `puppet/zulip/files/postgresql/postgresql.conf.template:153, 181`; `puppet/zulip/manifests/` (no backup resource).

**X2. Running the installer again destroys the database.**
*Part:* installer.
*What goes wrong:* `install` always calls `postgres-init-db`, which runs `DROP DATABASE IF EXISTS zulip`. It also overwrites the secrets file and `/etc/zulip/settings.py`. An operator re-running install to repair a broken upgrade wipes the server without a prompt.
*Files:* `scripts/lib/install:33-39`; `scripts/setup/postgres-init-db:6-11`; `scripts/setup/generate_secrets.py:33-56`.

**X3. Transaction-ID freezing is deferred to the last moment.**
*Part:* Postgres config.
*What goes wrong:* `autovacuum_freeze_max_age` is set to 2,000,000,000 with matching freeze ages. Forced freezing of the largest tables therefore starts only close to wraparound, leaving little room to finish before Postgres refuses writes to protect itself †. An installation that runs for years on a busy write load is heading for an emergency stop.
*Files:* `puppet/zulip/files/postgresql/postgresql.conf.template:574-576`.

**X4. Upgrades migrate the live database with no copy.**
*Part:* upgrade.
*What goes wrong:* migrations run in place with no snapshot first and no reverse path (U5).
*Files:* `scripts/lib/upgrade-zulip-stage-2:35-36`.

**X5. Redis holds state it will lose.**
*Part:* Redis.
*What goes wrong:* saving is disabled, so a Redis restart forgets which web sends completed and all reply-by-email tokens. A client asking about an in-flight send is told "not received" and may send again.
*Files:* `puppet/zulip/files/redis/redis.conf:86-88, 268`; `zerver/lib/socket.py:135-145`; `zerver/lib/email_mirror.py:89-92`.

**X6. Uploads are untracked files.**
*Part:* uploads.
*What goes wrong:* no table records uploads. They cannot be listed, tied to a message, cleaned up, or backed up consistently with the database.
*Files:* `zerver/lib/upload.py:155-177`; `zerver/models.py` (no model).

**X7. Data cannot be removed on purpose either.**
*Part:* retention.
*What goes wrong:* there is no message deletion. The two retention commands import `zerver.retention_policy`, which is not in the tree, so they fail. An organisation with a retention or erasure duty has no supported way to meet it.
*Files:* `zerver/management/commands/expunge_db.py:4`; `zerver/management/commands/expunge_logs.py:11`; `zerver/lib/actions.py:2064-2066`.

---

### 2.7 Painful upgrades

**U1. An upgrade is a full outage of unpredictable length.**
*Part:* `upgrade-zulip`.
*What goes wrong:* the service is stopped, then Puppet runs, then `apt-get upgrade` downloads and installs packages, then migrations run. The README's "under 30 seconds" holds only if all of that is quick.
*Files:* `scripts/lib/upgrade-zulip-stage-2:27-41`; `README.prod.md:61-66`.

**U2. The application upgrade also upgrades the operating system.**
*Part:* `upgrade-zulip-stage-2`.
*What goes wrong:* it runs `apt-get upgrade` for the whole host, first while Zulip is still serving. That can restart Postgres, RabbitMQ, Redis or memcached under the live application (see D6). It runs without `-y`, so it also waits on prompts.
*Files:* `scripts/lib/upgrade-zulip-stage-2:23-33`.

**U3. Production dependencies are not pinned.**
*Part:* packaging.
*What goes wrong:* Django, Tornado, pika, psycopg2 and the rest are installed as distribution packages at "whatever is current". The pinned list, including a Django fork at a commit, is used only for development. What runs in production changes with every `apt-get upgrade`, including the ones the README tells operators to run themselves, and is not what was tested.
*Files:* `puppet/zulip/manifests/app_frontend.pp:6-71`; `requirements.txt:1-63`; `README.prod.md:75-77`.

**U4. Installs depend on one personal PPA and on zulip.com, and are tied to one OS release.**
*Part:* installer and Puppet.
*What goes wrong:* packages come from `ppa.launchpad.net/tabbott`, a key and a `.deb` from `zulip.com/dist`. `trusty` and PostgreSQL 9.3 paths are hard-coded, so an OS release upgrade is also an unplanned Postgres major upgrade. The README names Precise and Wheezy, which the manifests do not support.
*Files:* `scripts/lib/install:6-21`; `puppet/zulip/manifests/voyager.pp:7-15, 47-54, 85-94`; `postgres_appdb.pp:8, 40-55`; `README.prod.md:5`.

**U5. There is no rollback, and a failed upgrade leaves the service down.**
*Part:* upgrade scripts.
*What goes wrong:* any failed step aborts with Zulip stopped. The lock directory is removed only on success, so the next attempt waits five minutes and refuses. Old code is still on disk, but schema, Puppet and package changes are not undone.
*Files:* `scripts/lib/upgrade-zulip:26-56`; `zulip_tools.py:7-8`.

**U6. Operator tuning is overwritten, and many settings cannot be set at all.**
*Part:* configuration.
*What goes wrong:* each upgrade runs Puppet with `--force`, replacing nginx, supervisor, memcached, Redis, limits and Postgres templates. The knobs that matter for scale (G9, M8) live in those files. Meanwhile `settings.py` assigns databases, caches, logging, rate limits and time zone after importing the operator's file, so those cannot be changed without editing shipped code. `/etc/zulip/settings.py` is copied once at install and never merged with later templates.
*Files:* `scripts/lib/upgrade-zulip-stage-2:31-32`; `scripts/zulip-puppet-apply`; `zproject/settings.py:78-83, 195, 289-358, 770-856`; `scripts/lib/install:34`.

**U7. State crosses versions without a contract.**
*Part:* upgrade sequencing.
*What goes wrong:* the stop step omits the `zulip-senders` group and the search indexer, so old-code senders can process leftover sends against a schema being migrated. Events already in RabbitMQ and the Tornado queue dump are read by the new version; the code asks developers to hand-write migration shims for the dump format.
*Files:* `scripts/lib/upgrade-zulip-stage-2:27-29`; `zulip.conf:262-267`; `zerver/lib/event_queue.py:52-55, 73-76, 398-401`.

**U8. Every upgrade leaves a full copy behind.**
*Part:* deployment directories.
*What goes wrong:* each upgrade unpacks a new tree and copies new static files over the old without removing stale ones. `purge-old-deployments` exists but nothing schedules it.
*Files:* `scripts/lib/unpack-zulip:18-26`; `scripts/lib/upgrade-zulip-stage-2:39-40`; `scripts/purge-old-deployments`.

**U9. Any settings change is a full stop and start.**
*Part:* `restart-server`.
*What goes wrong:* there is no reload. Changing one setting disconnects everyone and triggers L3 and O6.
*Files:* `scripts/restart-server:28-37`; `README.prod.md:71-73`.

---

### 2.8 Memory and disk

**M1. Application logs are never deleted and are rotated unsafely.**
*Part:* Django logging.
*What goes wrong:* the file handlers keep 100,000,000 weekly backups. Dozens of processes write and rotate the same files with a handler that is not safe across processes †. Every record goes to both the file and the console, so it is stored twice. Several further logs (management commands, email mirror, email delivery, digests, LDAP sync, install and upgrade) and the queue-error files have no rotation at all.
*Files:* `zproject/settings.py:734-747, 808-832`; `zerver/management/commands/deliver_email.py:31`; `bin/log-management-command:10`.

**M2. supervisor logs alone can exceed the recommended disk.**
*Part:* supervisor config.
*What goes wrong:* 16 log files are each allowed 1 GB plus 10 backups: 176 GB against a 100 GB recommendation. The five sender processes share one log path.
*Files:* `zulip.conf:28-30, 54-56, 181-183` and each program block; `README.prod.md:8`.

**M3. Routine activity is logged at INFO.**
*Part:* workers and Tornado.
*What goes wrong:* the presence worker logs every ping, about one line per active user per minute, twice (M1). Tornado logs a load line every 5 s and every request.
*Files:* `zerver/worker/queue_processors.py:156, 171`; `zerver/lib/tornado_ioloop_logging.py:65-75`; `zerver/middleware.py:186`.

**M4. Postgres logs are never removed.**
*Part:* Postgres logging.
*What goes wrong:* Puppet diverts the package's logrotate file, and the server writes uniquely named files. Statements over 500 ms are logged, so the busier and slower the system, the faster the disk fills.
*Files:* `puppet/zulip/manifests/postgres_common.pp:22-25`; `postgresql.conf.template:561-567`.

**M5. Several tables only grow.**
*Part:* database housekeeping.
*What goes wrong:* no job purges expired sessions. `cleanupconfirmation` calls a method that does not exist, and each missed-message email creates a new confirmation row. Pre-registration rows, activity intervals, presence rows for departed users and the tweet cache table are never trimmed. `fts_update_log` grows whenever D9 applies.
*Files:* `puppet/zulip/files/cron.d/` (no such job); `confirmation/management/commands/cleanupconfirmation.py:17`; `confirmation/models.py:43-96`; `zerver/lib/notifications.py:18-21, 295`; `zproject/settings.py:335-345`.

**M6. Tornado's memory depends on its slowest clients.**
*Part:* event queues.
*What goes wrong:* beyond O3, queued message events share one dict in memory, but the dump writes a copy per queue, and reload keeps those copies. Memory after a restart can be far higher than before it, and the dump itself builds the whole structure in memory at exit.
*Files:* `zerver/lib/event_queue.py:198-213, 363-404, 632-658`.

**M7. The recommended 4 GB is tight for what is started.**
*Part:* process layout.
*What goes wrong:* Postgres is tuned for half the RAM, memcached is fixed at 512 MB, and up to about 41 Python processes run (20 Django children, Tornado, 18 workers, the indexer), several of which do nothing on this kind of install. Django children are never recycled. The README's weekly restart is the stated answer to leaks.
*Files:* `puppet/zulip/manifests/voyager.pp:56-59, 82-88`; `memcached.conf:23`; `zulip.conf:11`; `README.prod.md:89-92`.

**M8. The cache does not scale with the machine and carries dead entries.**
*Part:* memcached.
*What goes wrong:* 512 MB is fixed in a Puppet-managed file (U6). Each upgrade starts a new key prefix, so the previous version's entries occupy memory until evicted.
*Files:* `memcached.conf:23`; `zerver/lib/cache.py:40-70`.

**M9. Long-lived processes keep "per-request" state.**
*Part:* workers and commands.
*What goes wrong:* the per-request recipient cache is cleared only by web middleware, so in workers it grows and serves stale names. `deliver_email` appends to a per-connection query log on every poll and never resets it.
*Files:* `zerver/models.py:37-57`; `zerver/middleware.py:298-303`; `zerver/lib/db.py:8-17`; `zerver/management/commands/deliver_email.py:75-88`.

**M10. Uploads, deployments and static files grow on the same disk.**
See O9, X6, U8.

---

### 2.9 What an operator cannot see or fix

**P1. The shipped monitoring points at files that are not there.**
*Part:* cron checks.
*What goes wrong:* 13 per-minute cron jobs run `bots/check-rabbitmq-queue` and `bots/check-rabbitmq-consumers` and write into `/var/lib/nagios_state`. Neither script is in the tree and nothing creates the directory or installs Nagios. The jobs fail every minute. There is no health endpoint and no alert for queue depth, dead workers or a stalled Tornado.
*Files:* `puppet/zulip/files/cron.d/rabbitmq-queuesize:25`; `cron.d/rabbitmq-numconsumers`; `bin/write-rabbitmq-consumers-state-file:10-15`; `puppet/zulip/manifests/rabbit.pp:7-22`.

**P2. Errors are reported to no one.**
*Part:* error handling.
*What goes wrong:* server exceptions are put on the `error_reports` queue. On this kind of install the worker has no deployment key and returns without doing anything. Browser error reports take the same route, after forking `git log` per report. Slow-query reports are drained and discarded because `ERROR_BOT` is unset. No handler emails the administrator. The template says error reports "are sent to Zulip"; they go nowhere. The operator learns of failures from users or by reading `errors.log`.
*Files:* `zerver/handlers.py:67-82`; `zerver/worker/queue_processors.py:225-266`; `zerver/views/__init__.py:1962-1995`; `zproject/settings.py:129, 461, 795-856`; `zproject/local_settings_template.py:74-78`.

**P3. Lost queue work leaves only a line in a file.**
*Part:* queue errors.
*What goes wrong:* the Nagios plugin that checks these files is not wired to anything. Replay is a manual command that re-enqueues a whole file, including events from earlier incidents, since the file is never truncated.
*Files:* `zerver/worker/queue_processors.py:64-72`; `puppet/zulip/files/nagios_plugins/check_queue_worker_errors`; `zerver/management/commands/enqueue_file.py`.

**P4. The documented configuration has traps that fail quietly.**
*Part:* settings.
*What goes wrong:*
- The template tells the operator to set `EMAIL_HOST_PASSWORD`; `settings.py` then overwrites it from an undocumented secrets key, leaving it empty.
- With no `EMAIL_HOST`, a dummy backend silently discards all mail, so invitations appear to send.
- The template offers `zproject.backends.GoogleBackend`, a class that does not exist.
- Twitter keys from the template are overwritten with `None`; the "not configured" check compares with `''`, so the server calls Twitter anyway.
- `checkconfig` compares `ALLOWED_HOSTS` with `"*"` while the template ships `['*']`, so the check always passes.
*Files:* `zproject/local_settings_template.py:20-24, 39, 55, 115-118`; `zproject/settings.py:163-174, 426-429, 906-915`; `zproject/backends.py`; `zerver/lib/bugdown/__init__.py:100-104`; `zerver/management/commands/checkconfig.py:14-22`.

**P5. Maintenance commands are broken as shipped.**
*Part:* management commands.
*What goes wrong:* `expunge_db` and `expunge_logs` import a missing module. `cleanupconfirmation` calls a missing method. `check_apns_tokens` filters on fields the model does not have, and references settings defined nowhere. Running the database initialiser twice fails on a duplicate realm.
*Files:* `zerver/management/commands/expunge_db.py:4`; `expunge_logs.py:11`; `confirmation/management/commands/cleanupconfirmation.py:17`; `zerver/lib/push_notifications.py:19, 98, 105`; `zerver/models.py:445-467`; `zerver/management/commands/initialize_voyager_db.py:39`.

**P6. Tornado cannot be inspected or drained.**
*Part:* Tornado.
*What goes wrong:* its state is visible only as a five-minute log line with the queue count. There is no way to list queues per user, find the large ones, or drop one without a restart that affects everyone.
*Files:* `zerver/lib/event_queue.py:343-361`.

**P7. One request cannot be followed through the system.**
*Part:* logging.
*What goes wrong:* a web send touches nginx, Tornado, a worker and Tornado again, logged in different files with no shared request id. statsd is optional and described in the settings as not well supported.
*Files:* `zerver/middleware.py:85-201`; `zerver/lib/socket.py:253-277`; `zproject/settings.py:472-477`.

**P8. Recovery steps are not written down.**
*Part:* documentation.
*What goes wrong:* the only production document is 137 lines of install and upgrade notes. It does not cover a failed upgrade and its lock, stopped workers, a lost queue dump, restore, monitoring, or sizing.
*Files:* `README.prod.md`; `docs/` (developer topics only).

---

### 2.10 Anything else

**E1. Uploaded files are served without a login.**
*Part:* nginx.
*What goes wrong:* `/user_uploads` and `/user_avatars` are plain aliases to the upload directory. Anyone holding a link can fetch the file for ever, including after the user or realm is deactivated. The Django view that checks access is bypassed in this mode.
*Files:* `puppet/zulip/files/nginx/sites-available/zulip-enterprise:15-25`; `zerver/views/__init__.py:1569-1574`.

**E2. Secrets are loosely held.**
*Part:* secrets and keys.
*What goes wrong:* the secrets file is created by root with default permissions and never chowned, yet the `zulip` user reads it, so it is world-readable. API keys are stored in plain text, never expire, and bot keys are sent in realm events and cached. The RabbitMQ user is given the administrator tag.
*Files:* `scripts/setup/generate_secrets.py:54-56`; `scripts/lib/install:33, 48`; `zerver/models.py:292, 1075-1082`; `zerver/lib/actions.py:127-137`; `scripts/setup/configure-rabbitmq:10`.

**E3. Emailed links never expire.**
*Part:* confirmations.
*What goes wrong:* confirmation, invitation and unsubscribe keys are checked for existence only. The "valid for N days" text in emails is not enforced.
*Files:* `confirmation/models.py:45-56`; `zerver/views/__init__.py:2393-2403`.

**E4. Some data leaves the organisation by default.**
*Part:* outside services.
*What goes wrong:* Gravatar is on by default, so browsers send a hash of every user's email to gravatar.com and avatars depend on it. The shipped `puppet.conf` names `puppet.zulip.com` as its server. The referral feature emails `zulip.com`.
*Files:* `zproject/local_settings_template.py:97`; `zerver/lib/avatar.py:39-41`; `puppet/zulip/files/puppet.conf:2`; `zerver/lib/actions.py:2732-2741`.

**E5. Transport settings are dated.**
*Part:* nginx and Postfix.
*What goes wrong:* TLS 1.0, RC4 and 3DES are enabled, per a list dated 2014. The mail gateway listens on all interfaces with the distribution's self-signed certificate.
*Files:* `puppet/zulip/files/nginx/nginx.conf:39-41`; `puppet/zulip/templates/postfix/main.cf.erb:12-14, 28`.

**E6. Realm separation is by convention.**
*Part:* data access.
*What goes wrong:* each query must remember to filter by realm; the code comments describe the risk of "polluting our narrow results with messages from other realms". See also G12.
*Files:* `zerver/views/messages.py:363-387`.

**E7. Time handling is fixed to New York and mixes naive and aware times.**
*Part:* settings and scheduled email.
*What goes wrong:* `TIME_ZONE` is `America/New_York` and cannot be overridden (U6). Scheduled-email code writes and queries naive UTC values in a timezone-aware project, so stored times are offset and behaviour around daylight-saving changes is undefined †. A model method exists only to patch up naive timestamps it finds.
*Files:* `zproject/settings.py:195, 217`; `zerver/lib/notifications.py:247, 309, 432`; `zerver/management/commands/deliver_email.py:76-78`; `zerver/models.py:388-394`.
