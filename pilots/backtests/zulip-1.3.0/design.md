# Zulip 1.3.0, as built

The system in words, part by part and link by link, as it is drawn in the Munkee project "Zulip 1.3.0" (revision 10). Every statement comes from the Zulip 1.3.0 source tree; the files are in `../sources.md`. The same text is in the tiles' and links' notes in `blueprint.json`, and Munkee's questions with their answers are in `design-notes.md`.

34 tiles, 62 links between tiles and 3 entries from the user's two actions.

## The whole system

> A record of Zulip 1.3.0 as built, read from its source. Nothing here is a recommendation.
>
> DEPLOYMENT. One server runs everything: scripts/lib/install writes "puppet_classes = zulip::voyager" to /etc/zulip/zulip.conf, and puppet/zulip/manifests/voyager.pp includes base, app_frontend (nginx, RabbitMQ, memcached, supervisor), postgres_appdb (PostgreSQL 9.3) and redis. zproject/settings.py calls this "the standalone all-on-one-server production deployment" (VOYAGER). README.prod.md asks for Ubuntu Precise or Debian Wheezy, 2 CPUs, 4 GB RAM and 100 GB disk. Every service listens on 127.0.0.1 or a unix socket except nginx (80, 443). The docs give no expected number of users or messages: load is not stated.
>
> HOW THE PROCESSES RUN. supervisord (puppet/zulip/files/supervisor/conf.d/zulip.conf, zulip_db.conf) starts and restarts zulip-django, zulip-tornado, the queue workers, deliver_email and process-fts-updates. nginx, PostgreSQL, memcached, Redis and RabbitMQ are Ubuntu services. Nothing runs in containers: Munkee's Execution setting (containers or a managed host) and Language setting (TypeScript or Go) have no value that fits Python 2 / Django processes on a bare server, so they are left at their defaults and mean nothing here.
>
> COPIES. One of each, except zulip-events-message_sender (numprocs=5) and Django's FastCGI children (maxchildren=20).
>
> NOT DRAWN, because Munkee allows five links out of a tile, no loops, and every tile must be reached from the user:
> - Django's other calls (its five links are PostgreSQL, memcached, Redis and two queue tiles): HTTP to Tornado on localhost:9993 to register an event queue and fetch its first events (zerver/lib/event_queue.py request_event_queue, get_user_events); writing uploaded files and avatars to /home/zulip/uploads or S3 (zerver/lib/upload.py, zerver/views/__init__.py json_upload_file); SMTP for password reset, confirmation and admin mail (confirmation/models.py, django.core.mail); Google OAuth2 sign-in at accounts.google.com and www.googleapis.com (zerver/views/__init__.py start_google_oauth2, finish_google_oauth2; zproject/backends.py GoogleMobileOauth2Backend); an LDAP server when AUTH_LDAP_SERVER_URI is set (zproject/backends.py ZulipLDAPAuthBackend, zproject/local_settings_template.py); Twitter and linked web pages while rendering a message (zerver/lib/bugdown/__init__.py), drawn from the message sender workers, which run the same code.
> - The loop of the socket send path: Tornado publishes to message_sender; the message sender workers publish their reply to tornado_return and the new-message event to notify_tornado, which Tornado consumes. The workers' two publishes are not drawn.
> - The digest_emails queue and its worker (zulip-events-digest_emails, DigestWorker): its only publisher is the management command enqueue_digest_emails, which no file in this tree schedules.
> - The "test" queue (TestWorker in zerver/worker/queue_processors.py): no supervisor program runs it.
> - statsd: every process sends counters when STATSD_HOST is set (zerver/lib/utils.py; default ''), so off by default.
> - Camo image proxy: puppet/zulip/manifests/camo.pp installs it but zulip::voyager does not include it and CAMO_URI is '' (zproject/local_settings_template.py). When set, the server only signs image URLs (bugdown); browsers call Camo.
> - Gravatar: the server only builds the URL (zerver/lib/avatar.py); browsers fetch it.
> - Mandrill and MailChimp: used only on zulip.com (zerver/lib/mandrill_client.py returns None when VOYAGER; SignupWorker needs MAILCHIMP_API_KEY and ZULIP_FRIENDS_LIST_ID, which settings.py does not define).
> - Cron: /etc/cron.d/restart-zulip runs "supervisorctl restart all" on Sundays at 06:00; rabbitmq-queuesize and rabbitmq-numconsumers write Nagios state files every minute using bots/ scripts that this tree does not contain (puppet/zulip/files/cron.d/).
> - Incoming webhooks (GitHub, Jira, Pivotal, New Relic, Bitbucket, Desk.com, Stash, Freshdesk, Zendesk, PagerDuty, Beanstalk) and API clients and bots (api/) enter through nginx like any sender (zproject/urls.py /api/v1/external/*, zerver/views/webhooks.py).

## What users do

### Read (the reading lane)

Reading: the web app, desktop and mobile apps and API clients load pages and history from Django (/, /json/get_old_messages, /api/v1/messages) and wait for new events on a long poll that nginx sends to Tornado (/json/get_events, /api/v1/events). zproject/urls.py, puppet/zulip/files/nginx/zulip-include-frontend/app.

- Enters at **nginx**. HTTPS on 443 (TLS 1.0 to 1.2); port 80 redirects. Browsers, the desktop and mobile apps and API clients.

### Send (the sending lane)

Sending: three ways in. (1) HTTPS to Django: /json/send_message, /api/v1/send_message, /api/v1/messages, uploads, and the webhooks under /api/v1/external/. (2) The web app's SockJS socket to Tornado (/sockjs), which queues the send for the message sender workers (zerver/lib/socket.py). (3) Email to a stream address or a missed-message reply address, through the optional email gateway. zproject/urls.py, zerver/views/messages.py.

- Enters at **nginx**. HTTPS on 443. Also webhooks from outside services and bots using the API bindings in api/.
- Enters at **Email gateway: Postfix + email-mirror (optional)**. SMTP to Postfix on port 25, or mail left in the IMAP mailbox. Only when the email gateway is set up (EMAIL_GATEWAY_PATTERN).

## Munkee's marks

Munkee marks 11 facts on 10 tiles. They follow from the copies drawn: only the message sender workers run more than one copy (5), and every part they pass through or write to runs one.

- **nginx**: growth ceiling. nginx is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. The requests of Read and Send pass through it. Explained in the answer to `front-door-copies@nginx`.
- **Django app server (zulip-django)**: growth ceiling. Django app server (zulip-django) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from nginx, for Read and Send. Explained in the answer to `service-limits@django`.
- **Tornado event server (zulip-tornado)**: growth ceiling. Tornado event server (zulip-tornado) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from nginx and notify_tornado, tornado_return, for Read and Send. Explained in the answer to `service-limits@tornado`.
- **PostgreSQL**: growth ceiling. PostgreSQL is one store with a single primary (Split: One store; When the primary stops: Writes refused until it is back), so every read and write to it goes to one copy, however many copies of Message sender workers (5 copies) run. Reads and writes come from Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Invitation email worker, Message sender workers, Missed-message email worker, Push notification worker, Signup worker, Tornado event server (zulip-tornado), deliver_email and process_fts_updates, for Read and Send. Explained in the answer to `write-growth@postgres`.
- **PostgreSQL**: single holder. PostgreSQL keeps one copy of its data and nothing takes over when it stops (Copies: None; When the primary stops: Writes refused until it is back), so while it is stopped what it holds is unreachable to Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Invitation email worker, Message sender workers, Missed-message email worker, Push notification worker, Signup worker, Tornado event server (zulip-tornado), deliver_email and process_fts_updates, for Read and Send. Explained in the answer to `primary-stops@postgres`.
- **memcached**: growth ceiling. memcached is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Message sender workers and Tornado event server (zulip-tornado), for Read and Send. Explained in the answer to `ready-made-part@memcached`.
- **Redis**: growth ceiling. Redis is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Message sender workers and Tornado event server (zulip-tornado), for Read and Send. Explained in the answer to `ready-made-part@redis`.
- **Activity and presence workers (3)**: growth ceiling. Activity and presence workers (3) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Django work queues (8), for Read and Send. No question of Munkee's explains this mark; the tile's note says what this version does.
- **process_fts_updates**: growth ceiling. process_fts_updates is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from fts_update_log table, for Read and Send. No question of Munkee's explains this mark; the tile's note says what this version does.
- **Email gateway: Postfix + email-mirror (optional)**: growth ceiling. Email gateway: Postfix + email-mirror (optional) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. The requests of Send pass through it. Explained in the answer to `service-limits@email-gw`.
- **Email mirror worker**: growth ceiling. Email mirror worker is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from email_mirror, for Send. No question of Munkee's explains this mark; the tile's note says what this version does.

## Parts

### Processes that answer requests

#### nginx

Drawn as: Gateway (product nginx; 1 copy).

nginx-full, one instance (puppet/zulip/manifests/nginx.pp; nginx.conf: worker_processes auto, worker_connections 40000, client_max_body_size 25m, keepalive_timeout 65).
- Port 80 answers 301 to https; port 443 terminates TLS with /etc/ssl/certs/zulip-combined-chain.crt (sites-available/zulip-enterprise).
- Routes (zulip-include-frontend/app): /static/ from /home/zulip/prod-static; /json/get_events, /json/events, /api/v1/events and /sockjs to the tornado upstream (localhost:9993, keepalive 10000); everything else by FastCGI to the django upstream (unix:/home/zulip/deployments/fastcgi-socket); /user_uploads, /user_avatars and /local-static from disk.
- Waits: proxy_read_timeout 1200 s and proxy_buffering off for Tornado (zulip-include-common/proxy_longpolling). No fastcgi timeout is set for Django. It never resends: proxy_next_upstream off, fastcgi_next_upstream off. Munkee's one Request timeout cannot hold a wait per route, so it is left unset.
- Errors 502, 503 and 504 show /static/html/5xx.html. Adds Strict-Transport-Security.

Links out: Django app server (zulip-django) (FastCGI: pages, /json/*, /api/* (not events)); Tornado event server (zulip-tornado) (Proxies event long-polls and /sockjs); Apache SSO login (optional) (Proxies /accounts/login/sso/); Local uploads directory (Serves /user_uploads and /user_avatars).

#### Django app server (zulip-django)

Drawn as: Service (1 copy; 20 requests at once).

The Django project (zproject, zerver) under FastCGI: supervisor program zulip-django runs "manage.py runfcgi daemonize=False maxchildren=20" on a unix socket (puppet/zulip/files/supervisor/conf.d/zulip.conf). One program; up to 20 child processes, drawn as Concurrency limit 20. Python 2 (Munkee's Language setting cannot say so).
- Serves pages, /json/* (session cookie + CSRF) and /api/v1/* (HTTP Basic email:API key), webhooks, uploads, sign-in (zproject/urls.py, zerver/decorator.py).
- Sending a message (zerver/lib/actions.py do_send_messages): renders Markdown (5 s limit, zerver/lib/bugdown), bulk-inserts Message and UserMessage rows in one transaction, caches the message in memcached, then publishes a "message" event to notify_tornado.
- Middleware (zproject/settings.py MIDDLEWARE_CLASSES): request logging, rate limit headers, sessions (cached_db: memcached then PostgreSQL), CSRF.
- Queues it publishes to: notify_tornado; user_activity (zerver/decorator.py), user_activity_interval and user_presence (zerver/lib/actions.py), invites, signups (zerver/views/__init__.py), slow_queries (zerver/middleware.py, requests over 1.2 s), error_reports (zerver/handlers.py, zerver/views/__init__.py), feedback_messages (actions.py).
- Its calls that Munkee's five links leave out are listed in the design's note.
- Stopped with SIGHUP, 30 s to finish (stopsignal=HUP, stopwaitsecs=30).

Links in: nginx (FastCGI: pages, /json/*, /api/* (not events)).

Links out: PostgreSQL (All application data, sessions, tweet cache); memcached (Cached users, streams, messages, sessions); Redis (API rate-limit counters); notify_tornado, tornado_return (Publishes events to notify_tornado); Django work queues (8) (Publishes activity, invites, signups, reports).

#### Tornado event server (zulip-tornado)

Drawn as: Service (1 copy).

One single-threaded Tornado process: "manage.py runtornado localhost:9993" (supervisor program zulip-tornado; zerver/management/commands/runtornado.py). It runs Django views inside Tornado for /json/get_events, /json/events, /api/v1/events and /notify_tornado, plus the SockJS router at /sockjs.
- Holds every client's event queue in memory (zerver/lib/event_queue.py): a queue idle for 10 minutes is collected (IDLE_EVENT_QUEUE_TIMEOUT_SECS, checked every 5 minutes), heartbeats every 45 to 55 s end a long poll, and queues are written to /home/zulip/tornado/event_queues.json at exit and loaded at start (dump_event_queues, load_event_queues).
- Consumes notify_tornado (process_notification) and tornado_return (respond_send_message) from RabbitMQ.
- SockJS (zerver/lib/socket.py): authenticates by session cookie and CSRF token within 10 s, records each request in Redis ("socket_req_status:<id>", 1 day), publishes it to message_sender.
- For a private message or mention to an idle user it publishes to missedmessage_mobile_notifications and missedmessage_emails (process_message_event, missedmessage_hook).
- Not drawn: Django calls it over HTTP (see the design's note); /notify_tornado accepts only 127.0.0.1 with SHARED_SECRET (zerver/decorator.py authenticate_notify) and is used when RabbitMQ is off.

Links in: nginx (Proxies event long-polls and /sockjs); notify_tornado, tornado_return (Consumes events and send replies).

Links out: PostgreSQL (Reads sessions, users, messages (fallback)); memcached (Reads cached users and messages); Redis (Socket request status, kept 1 day); message_sender (Publishes socket send requests); missedmessage_emails, missedmessage_mobile_notifications (Publishes missed-message notices).

#### Apache SSO login (optional)

Drawn as: Identity (product Apache httpd REMOTE_USER (site's own SSO); 1 copy; 5 requests at once).

Optional (README.prod.md "SSO Authentication"; puppet/zulip/manifests/apache_sso.pp, localhost_sso.pp). Apache with mod_wsgi on 127.0.0.1:8888 runs the same Django project (WSGIDaemonProcess zulip threads=5; puppet/zulip/files/apache/sites/zulip-sso.example). nginx proxies only /accounts/login/sso/ to it. Apache's own auth module sets REMOTE_USER; zerver/views/__init__.py remote_user_sso and zproject/backends.py ZulipRemoteUserBackend log that user in.
Nearest kind: Identity. It is not an identity provider product: the site's own SSO behind Apache is. Not installed unless puppet_classes adds zulip::apache_sso.

Links in: nginx (Proxies /accounts/login/sso/).

Links out: PostgreSQL (Reads the user, writes the session); memcached (Session and user cache).

#### Email gateway: Postfix + email-mirror (optional)

Drawn as: Service (1 copy).

Optional email gateway (zproject/local_settings_template.py "EMAIL GATEWAY INTEGRATION"; zerver/management/commands/email-mirror.py). Not a long-running Zulip process; drawn as a Service, the nearest kind. Two modes:
1. Local delivery: Postfix (puppet/zulip/manifests/postfix_localmail.pp, files/postfix/master.cf, virtual, transport) receives mail on port 25 and pipes each message to "manage.py email-mirror <recipient>". The command checks the address (a stream token in PostgreSQL, or a missed-message token in Redis), refuses mail over 25 MiB, and publishes the message to the email_mirror queue.
2. Polling: a cron job (puppet/zulip/files/cron.d/email-mirror, every minute; app_frontend.pp marks the file absent, so it is not installed by default) runs "manage.py email-mirror", which logs in to the IMAP mailbox, turns each message into a Zulip message itself (zerver/lib/email_mirror.py process_message) and deletes it from the mailbox. In this mode it writes PostgreSQL, the uploads store and notify_tornado directly; those links are not drawn.

Links out: PostgreSQL (Checks the stream address); Redis (Marks a missed-message address used); email_mirror (Publishes the received email); IMAP mailbox (Fetches and deletes mail (polling mode)).

### Stores and caches

#### Local uploads directory

Drawn as: Object storage (product Local disk directory /home/zulip/uploads). Written by (as Munkee names one writer): Email mirror worker.

A directory on the server's disk, not an object store (nearest kind): LOCAL_UPLOADS_DIR = "/home/zulip/uploads" (zproject/local_settings_template.py). zerver/lib/upload.py writes files/<realm id>/<0-ff>/<random>/<name> and avatars/<hash>.png and .original (avatars resized to 100x100). nginx serves them straight from disk at /user_uploads and /user_avatars with nosniff and a fixed list of types (sites-available/zulip-enterprise, uploads.types); no login is checked there, the random path is the only protection.
Written mainly by Django (json_upload_file, json_set_avatar in zerver/views/__init__.py), which Munkee's five links leave no room to draw; the writer drawn is the email mirror worker (attachments).

Links in: nginx (Serves /user_uploads and /user_avatars); Email mirror worker (Writes email attachments).

#### PostgreSQL

Drawn as: Database (product self-hosted; engine postgresql; split one-store; copies none; readReplicas 0; primaryStops writes-refused; backups none). Written by (as Munkee names one writer): Django app server (zulip-django).

PostgreSQL 9.3 on the same server (puppet/zulip/manifests/postgres_common.pp, postgres_appdb.pp): database "zulip", schema "zulip", user "zulip", reached over the local unix socket (zproject/settings.py DATABASES: HOST '', CONN_MAX_AGE 600; scripts/setup/postgres-init-db). pgtune sizes it to half the machine's memory (voyager.pp). REMOTE_POSTGRES_HOST can point the app at another host with sslmode verify-full; nothing in this tree sets one up.
- Holds everything durable: realms, users, streams, subscriptions, messages (zerver_message) and one zerver_usermessage row per recipient, presence and activity, push device tokens, sessions (django_session), confirmations, scheduled jobs, and the cache table third_party_api_results (tweet data).
- Full-text search is in the same database: zerver_message.search_tsvector with a GIN index and the tsearch_extras extension (zerver/migrations/0001_initial.py; default_text_search_config zulip.english_us_search in postgresql.conf.template).
- No replication, failover or backup is configured anywhere in this tree; process_fts_updates checks pg_is_in_recovery(), the only sign a standby was foreseen.
- Munkee names one writer (Django). Also writing: message sender, activity, signup, missed-message email, push, email mirror workers, deliver_email, process_fts_updates, Apache SSO, and the management commands.

Links in: Django app server (zulip-django) (All application data, sessions, tweet cache); Tornado event server (zulip-tornado) (Reads sessions, users, messages (fallback)); Apache SSO login (optional) (Reads the user, writes the session); Activity and presence workers (3) (Writes activity, intervals and presence); Invitation email worker (Reads invitee, referrer, confirmation); Signup worker (Deletes queued reminders for the address); Message sender workers (Writes messages and receipts); Missed-message email worker (Reads messages, writes last_reminder); Push notification worker (Reads message and device tokens); ScheduledJob table (delayed email) (Kept in); fts_update_log table (Kept in); deliver_email (Reads due jobs, deletes sent ones); process_fts_updates (Updates search_tsvector, deletes log rows); Email gateway: Postfix + email-mirror (optional) (Checks the stream address); Email mirror worker (Writes the message built from the email).

#### memcached

Drawn as: Cache (product self-hosted; engine memcached; ttlSeconds 3600; topology standalone). Written by (as Munkee names one writer): Django app server (zulip-django).

memcached on 127.0.0.1:11211 with 512 MB (puppet/zulip/files/memcached.conf: -m 512, -l 127.0.0.1). Django's default cache (zproject/settings.py CACHES: PyLibMCCache, TIMEOUT 3600) and the first layer of sessions (SESSION_ENGINE cached_db). zerver/lib/cache.py caches users by id and email (7 days), streams, display recipients, rendered messages (1 day), realm user lists and alert words; keys carry a per-deployment prefix (memcached_prefix file); model save hooks flush entries. scripts/restart-server refills it (manage.py fill_memcached_caches).
Every process that loads Django models reads and writes it. Links are drawn from Django, Tornado, Apache SSO, the message sender workers and the activity workers; the other workers use it the same way.

Links in: Django app server (zulip-django) (Cached users, streams, messages, sessions); Tornado event server (zulip-tornado) (Reads cached users and messages); Apache SSO login (optional) (Session and user cache); Activity and presence workers (3) (Cached users, clients, presence); Message sender workers (Caches rendered messages).

#### Redis

Drawn as: Cache (product self-hosted; engine redis; topology standalone; eviction none). Written by (as Munkee names one writer): Django app server (zulip-django).

Redis on 127.0.0.1:6379, db 0 (puppet/zulip/files/redis/redis.conf: appendonly no, no maxmemory, no uncommented save line; zerver/lib/redis_utils.py). Nearest kind: Cache. It is not a cache of data kept elsewhere; it holds three things only it has:
- API rate-limit history per user, keys "ratelimit:...:list|zset|block" expiring after the rule's window (zerver/lib/rate_limiter.py; RATE_LIMITING_RULES = [(60, 100)] in zproject/settings.py);
- the status of each socket send request, "socket_req_status:<id>", 1 day (zerver/lib/socket.py, zerver/worker/queue_processors.py MessageSenderWorker);
- missed-message reply addresses, "missed_message:<token>", 5 days, one use (zerver/lib/email_mirror.py).
Written by Django, Tornado, the message sender workers, the email gateway, the email mirror worker and (for zulip.com realms) the missed-message email worker; Munkee names one writer.

Links in: Django app server (zulip-django) (API rate-limit counters); Tornado event server (zulip-tornado) (Socket request status, kept 1 day); Message sender workers (Rate limit; marks request complete); Email gateway: Postfix + email-mirror (optional) (Marks a missed-message address used); Email mirror worker (Reads the missed-message address).

#### Amazon S3 buckets (alternative to the local directory)

Drawn as: Object storage (product aws-s3). Written by (as Munkee names one writer): Email mirror worker.

The alternative to the local directory: when LOCAL_UPLOADS_DIR is None, zerver/lib/upload.py stores files in the S3 bucket S3_AUTH_UPLOADS_BUCKET and avatars in S3_AVATAR_BUCKET with boto, using S3_KEY and S3_SECRET_KEY. Django then answers /user_uploads/<realm>/<file> with a redirect to a URL signed for 15 seconds (get_signed_upload_url; zerver/views/__init__.py get_uploaded_file). The settings template says to contact Zulip Support to use it, so it is off in a default install.
Django reads and writes it too; only the email mirror worker's link could be drawn.

Links in: Email mirror worker (Writes attachments when S3 is configured).

### Queues

#### notify_tornado, tornado_return

Drawn as: Queue (product rabbitmq).

Two queues, drawn as one tile because Tornado consumes both. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
- notify_tornado: events for clients' event queues (new messages, presence, pointer, subscriptions, ...). Published by every process that runs Django actions (zerver/lib/event_queue.py send_event): Django, the message sender workers, the activity workers, the email mirror worker. If RabbitMQ were off, the same data goes by HTTP POST to /notify_tornado.
- tornado_return: the reply to a socket send request, published by the message sender workers (zerver/worker/queue_processors.py), consumed by respond_send_message.
The message sender workers' publishes to both are not drawn: with Tornado's publish to message_sender they close a loop, which Munkee does not draw.

Links in: Django app server (zulip-django) (Publishes events to notify_tornado); Activity and presence workers (3) (Publishes presence events); Email mirror worker (Publishes the new-message event).

Links out: Tornado event server (zulip-tornado) (Consumes events and send replies).

#### Django work queues (8)

Drawn as: Queue (product rabbitmq).

Eight queues, drawn as one tile because Munkee allows five links out of Django. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
Each has one consumer program (puppet/zulip/files/supervisor/conf.d/zulip.conf):
- user_activity, user_activity_interval, user_presence: the three activity workers;
- invites: zulip-events-confirmation-emails;
- signups: zulip-events-signups;
- error_reports, feedback_messages: the two report workers;
- slow_queries: zulip-events-slowqueries.
All are published by Django; the message sender workers publish to user_activity, slow_queries and error_reports too, since they run the same request code.

Links in: Django app server (zulip-django) (Publishes activity, invites, signups, reports).

Links out: Activity and presence workers (3) (Consumes user_activity*, user_presence); Invitation email worker (Consumes invites); Signup worker (Consumes signups); Feedback and error report workers (2) (Consumes error_reports, feedback_messages); Slow query worker (Drains slow_queries every minute).

#### message_sender

Drawn as: Queue (product rabbitmq).

message_sender. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
Published by Tornado for each send made over the SockJS socket (zerver/lib/socket.py on_message), with the request, its req_id and the name of the return queue (tornado_return). Consumed by five worker processes.

Links in: Tornado event server (zulip-tornado) (Publishes socket send requests).

Links out: Message sender workers (Consumes socket send requests).

#### missedmessage_emails, missedmessage_mobile_notifications

Drawn as: Queue (product rabbitmq).

Two queues, drawn as one tile because Tornado publishes both. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
- missedmessage_emails: drained every 2 minutes by MissedMessageWorker;
- missedmessage_mobile_notifications: consumed by PushNotificationsWorker.
A notice is {user_profile_id, message_id, timestamp} (zerver/lib/event_queue.py build_offline_notification), published when a private message or mention reaches a user who is idle or has no open client, and again when a user's last event queue is collected with unread mentions.

Links in: Tornado event server (zulip-tornado) (Publishes missed-message notices).

Links out: Missed-message email worker (Drains missedmessage_emails every 2 min); Push notification worker (Consumes missedmessage_mobile_notifications).

#### ScheduledJob table (delayed email)

Drawn as: Queue.

Not a broker queue: the table zerver_scheduledjob in PostgreSQL (zerver/models.py ScheduledJob: type EMAIL, data as JSON, scheduled_timestamp, filter_string = recipient). Drawn as a queue kept in the database, the nearest kind.
Rows are inserted by send_future_email (zerver/lib/notifications.py) whenever Mandrill is not in use, which is always on this install: the invitation reminder (2 days later), the welcome and follow-up emails, and digest emails (the digest worker is not drawn; see the design's note). clear_followup_emails_queue deletes a recipient's rows when they sign up. deliver_email polls for rows that are due.

Links in: Invitation email worker (Reminder email due in 2 days); Signup worker (Welcome and follow-up emails).

Links out: PostgreSQL (Kept in); deliver_email (Polls for jobs that are due).

#### fts_update_log table

Drawn as: Queue.

Not a broker queue: the table fts_update_log in PostgreSQL (zerver/migrations/0001_initial.py). A trigger on zerver_message (zerver_message_update_search_tsvector_async) inserts the message id on insert or update of the message's text, inside the writer's own transaction, and a second trigger issues NOTIFY fts_update_log. Drawn as a queue kept in the database, the nearest kind.
Every process that writes a message appends to it: Django (not drawn: five links), the message sender workers, the email mirror worker.

Links in: Message sender workers (Message rows logged by trigger).

Links out: PostgreSQL (Kept in); process_fts_updates (NOTIFY fts_update_log; drains the log).

#### email_mirror

Drawn as: Queue (product rabbitmq).

email_mirror. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
Published by the email-mirror command when Postfix pipes a message to it: {message, rcpt_to} (zerver/management/commands/email-mirror.py). Consumed by MirrorWorker.

Links in: Email gateway: Postfix + email-mirror (optional) (Publishes the received email).

Links out: Email mirror worker (Consumes received emails).

### Workers

#### Activity and presence workers (3)

Drawn as: Worker (1 copy; 1 message at once per copy).

Three programs, one process each, drawn as one tile (Munkee allows five links out of the queue tile): zulip-events-user-activity, zulip-events-user-activity-interval, zulip-events-user-presence (puppet/zulip/files/supervisor/conf.d/zulip.conf). UserActivityWorker, UserActivityIntervalWorker and UserPresenceWorker (zerver/worker/queue_processors.py) write UserActivity counts, UserActivityInterval rows and UserPresence rows; a presence change that brings a user online publishes a presence event to notify_tornado (zerver/lib/actions.py do_update_user_presence, send_presence_changed).
On Munkee's growth-ceiling mark: true as drawn. Each of the three queues has exactly one consumer process (no numprocs line for these programs in puppet/zulip/files/supervisor/conf.d/zulip.conf), whatever else runs. No file gives a load they must carry.

Links in: Django work queues (8) (Consumes user_activity*, user_presence).

Links out: PostgreSQL (Writes activity, intervals and presence); memcached (Cached users, clients, presence); notify_tornado, tornado_return (Publishes presence events).

#### Invitation email worker

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-events-confirmation-emails: "manage.py process_queue invites". ConfirmationEmailWorker sends the invitation email at once by SMTP (do_send_confirmation_email, confirmation/models.py send_confirmation) and schedules a reminder for two days later as a ScheduledJob row (send_local_email_template_with_delay).

Links in: Django work queues (8) (Consumes invites).

Links out: PostgreSQL (Reads invitee, referrer, confirmation); Outgoing SMTP server (Sends the invitation email); ScheduledJob table (delayed email) (Reminder email due in 2 days).

#### Signup worker

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-events-signups. SignupWorker deletes the address's queued reminder emails (clear_followup_emails_queue) and schedules the welcome and follow-up emails (enqueue_welcome_emails) as ScheduledJob rows. The MailChimp subscription in the same worker runs only with MAILCHIMP_API_KEY and ZULIP_FRIENDS_LIST_ID (zulip.com).

Links in: Django work queues (8) (Consumes signups).

Links out: PostgreSQL (Deletes queued reminders for the address); ScheduledJob table (delayed email) (Welcome and follow-up emails).

#### Feedback and error report workers (2)

Drawn as: Worker (1 copy; 1 message at once per copy).

Two programs, one process each, drawn as one tile: zulip-events-error_reports (ErrorReporter) and zulip-events-feedback_messages (FeedbackBot) in zerver/worker/queue_processors.py.
- Error reports (server exceptions from zerver/handlers.py AdminZulipHandler when ERROR_REPORTING is True, and browser errors from json_report_error) are forwarded to zulip.com only when DEPLOYMENT_ROLE_KEY is set; otherwise they are dropped.
- Feedback sent to the feedback bot goes by email to FEEDBACK_EMAIL (the template sets it to ZULIP_ADMINISTRATOR) or, when that is None, to zulip.com. ENABLE_FEEDBACK is False in the template, and then the worker drops what it receives.

Links in: Django work queues (8) (Consumes error_reports, feedback_messages).

Links out: zulip.com deployments API (Forwards error reports and feedback); Outgoing SMTP server (Feedback by email (FEEDBACK_EMAIL)).

#### Slow query worker

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-events-slowqueries. SlowQueryWorker drains slow_queries once a minute and, when ERROR_BOT is set, posts them as one Zulip message to the "logs" stream. ERROR_BOT is None on this install ("only exist in non-VOYAGER installs", zproject/settings.py), so here it empties the queue and does nothing else; that is why it has no link out.

Links in: Django work queues (8) (Drains slow_queries every minute).

#### Message sender workers

Drawn as: Worker (5 copies; 1 message at once per copy).

Five processes: supervisor program zulip-events-message_sender, numprocs=5, "manage.py process_queue message_sender <n>" (group zulip-senders). MessageSenderWorker (zerver/worker/queue_processors.py) rebuilds a Django request for /json/send_message from the queued socket request and runs it through Django's handler and middleware, so it does what Django does for a send: rate limit in Redis, Markdown rendering (with tweet lookups and one-second fetches of linked pages' og:image for Dropbox links), the insert into PostgreSQL, the memcached write, and the event to notify_tornado. It then sets the request's status to complete in Redis and publishes the reply to tornado_return.
Not drawn: its publishes to notify_tornado and tornado_return (a loop), and fetches of arbitrary linked web pages (zerver/lib/bugdown/__init__.py fetch_open_graph_image, requests.get(url, timeout=1)).

Links in: message_sender (Consumes socket send requests).

Links out: PostgreSQL (Writes messages and receipts); memcached (Caches rendered messages); Redis (Rate limit; marks request complete); Twitter API (Fetches tweets for inline previews); fts_update_log table (Message rows logged by trigger).

#### Missed-message email worker

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-events-missedmessage_reminders: "manage.py process_queue missedmessage_emails". MissedMessageWorker (zerver/worker/queue_processors.py) does not consume one message at a time: every 2 minutes it drains the queue (basic_get and ack each), groups notices by user and calls handle_missedmessage_emails (zerver/lib/notifications.py), which skips messages already read, builds one email per user (per topic for zulip.com realms, with a reply address stored in Redis) and sends it with Django's SMTP backend, then saves last_reminder.

Links in: missedmessage_emails, missedmessage_mobile_notifications (Drains missedmessage_emails every 2 min).

Links out: PostgreSQL (Reads messages, writes last_reminder); Outgoing SMTP server (Sends missed-message emails).

#### Push notification worker

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-events-missedmessage_mobile_notifications. PushNotificationsWorker calls handle_push_notification (zerver/lib/actions.py): loads the user's UserMessage, stops if it was read, and sends an alert to the user's iOS and Android devices (PushDeviceToken rows). zerver/lib/push_notifications.py removes tokens that APNs or GCM report as invalid. Sends nothing unless APNS_CERT_FILE or ANDROID_GCM_API_KEY is configured (both None by default in zproject/settings.py).

Links in: missedmessage_emails, missedmessage_mobile_notifications (Consumes missedmessage_mobile_notifications).

Links out: PostgreSQL (Reads message and device tokens); Apple Push Notification service (Sends iOS push notifications); Google Cloud Messaging (Sends Android push notifications).

#### deliver_email

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-deliver-enqueued-emails: "manage.py deliver_email" (zerver/management/commands/deliver_email.py). Holds the lock file /tmp/zulip_email_deliver.lockfile and loops: selects ScheduledJob rows of type EMAIL whose scheduled_timestamp has passed, sends each by SMTP, deletes each row that was sent, then sleeps 10 s (2 s when nothing was due). Its own docstring: "Do not run on multiple machines, as you may encounter multiple sends".

Links in: ScheduledJob table (delayed email) (Polls for jobs that are due).

Links out: PostgreSQL (Reads due jobs, deletes sent ones); Outgoing SMTP server (Sends the queued emails).

#### process_fts_updates

Drawn as: Worker (1 copy; 1 message at once per copy).

/usr/local/bin/process_fts_updates (puppet/zulip/files/postgresql/process_fts_updates; supervisor program process-fts-updates in zulip_db.conf), installed with the database. Connects as user zulip, waits while pg_is_in_recovery(), then LISTENs on fts_update_log and, on each notification or every 30 s, sets search_tsvector = to_tsvector('zulip.english_us_search', subject || rendered_content) for each logged message and deletes the log rows. Autocommit, one statement per message.
On Munkee's growth-ceiling mark: true as drawn. One process-fts-updates program (puppet/zulip/files/supervisor/conf.d/zulip_db.conf) indexes every message for search, however many processes write messages; a backlog only delays search results, since the rows wait in fts_update_log.

Links in: fts_update_log table (NOTIFY fts_update_log; drains the log).

Links out: PostgreSQL (Updates search_tsvector, deletes log rows).

#### Email mirror worker

Drawn as: Worker (1 copy; 1 message at once per copy).

zulip-events-email_mirror. MirrorWorker passes each queued email to zerver/lib/email_mirror.py process_message: finds the stream from the address token, or the user, recipient and subject from the missed-message token in Redis; converts the body to Markdown; stores attachments with upload_message_image (the local directory, or S3); and sends the message as the email gateway bot (internal_send_message), which writes PostgreSQL and publishes to notify_tornado.
On Munkee's growth-ceiling mark: true as drawn. One zulip-events-email_mirror process (puppet/zulip/files/supervisor/conf.d/zulip.conf) turns every received email into a message; emails wait in the email_mirror queue meanwhile.

Links in: email_mirror (Consumes received emails).

Links out: PostgreSQL (Writes the message built from the email); Redis (Reads the missed-message address); Local uploads directory (Writes email attachments); notify_tornado, tornado_return (Publishes the new-message event); Amazon S3 buckets (alternative to the local directory) (Writes attachments when S3 is configured).

### Outside services

#### Outgoing SMTP server

Drawn as: External API (product SMTP server named by EMAIL_HOST).

The site's own outgoing mail server: EMAIL_HOST (template default smtp.gmail.com), EMAIL_PORT 587, EMAIL_USE_TLS True, EMAIL_HOST_USER, password from the secrets file (zproject/local_settings_template.py, zproject/settings.py). With no EMAIL_HOST Django's dummy backend is used and nothing is sent. Django also sends through it (password reset, registration confirmation, mail to admins); that link is not drawn.

Links in: Invitation email worker (Sends the invitation email); Feedback and error report workers (2) (Feedback by email (FEEDBACK_EMAIL)); Missed-message email worker (Sends missed-message emails); deliver_email (Sends the queued emails).

#### zulip.com deployments API

Drawn as: External API (product zulip.com (FEEDBACK_TARGET https://zulip.com/api)).

The Zulip company's own server: FEEDBACK_TARGET = "https://zulip.com/api" in production (zproject/settings.py). The workers use the bundled Python API client (api/zulip) as DEPLOYMENT_ROLE_NAME with DEPLOYMENT_ROLE_KEY and POST to deployments/report_error and deployments/feedback (zerver/worker/queue_processors.py make_feedback_client). The receiving code (zilencer) is not part of this install.

Links in: Feedback and error report workers (2) (Forwards error reports and feedback).

#### Twitter API

Drawn as: External API (product Twitter REST API).

Called while a message containing a tweet link is rendered (zerver/lib/bugdown/__init__.py fetch_tweet_data, python-twitter api.GetStatus) with a 3 s limit; results are cached for good in the database cache table third_party_api_results. Skipped unless the four TWITTER_* keys are set (empty in zproject/local_settings_template.py). Django calls it the same way for sends that arrive by HTTPS; that link is not drawn (five links).

Links in: Message sender workers (Fetches tweets for inline previews).

#### Apple Push Notification service

Drawn as: External API (product Apple Push Notification service (APNs)).

Apple's push service, reached with apns-client over a long-lived TLS session using the certificate at APNS_CERT_FILE (zerver/lib/push_notifications.py). A second connection uses DBX_APNS_CERT_FILE for the Dropbox-signed app. APNS_SANDBOX and APNS_FEEDBACK are read from settings but not defined in zproject/settings.py or the template.

Links in: Push notification worker (Sends iOS push notifications).

#### Google Cloud Messaging

Drawn as: External API (product Google Cloud Messaging (GCM)).

Google Cloud Messaging for Android, reached with gcm-client and ANDROID_GCM_API_KEY (zerver/lib/push_notifications.py). The settings comment says GCM tokens are IP-whitelisted.

Links in: Push notification worker (Sends Android push notifications).

#### IMAP mailbox

Drawn as: External API (product IMAP server named by EMAIL_GATEWAY_IMAP_SERVER).

Only in polling mode: the mailbox that receives mail for EMAIL_GATEWAY_PATTERN. email-mirror connects with Twisted IMAP4 over SSL to EMAIL_GATEWAY_IMAP_SERVER:EMAIL_GATEWAY_IMAP_PORT (993), logs in as EMAIL_GATEWAY_LOGIN, reads EMAIL_GATEWAY_IMAP_FOLDER (INBOX), and flags processed messages deleted (zerver/management/commands/email-mirror.py).

Links in: Email gateway: Postfix + email-mirror (optional) (Fetches and deletes mail (polling mode)).

## Links

Each line: from, to, what passes, and how (a request the caller waits for, an asynchronous publish or consume, or a queue kept in a database).

- **Read → nginx** (entry, request). HTTPS on 443 (TLS 1.0 to 1.2); port 80 redirects. Browsers, the desktop and mobile apps and API clients.
- **Send → nginx** (entry, request). HTTPS on 443. Also webhooks from outside services and bots using the API bindings in api/.
- **Send → Email gateway: Postfix + email-mirror (optional)** (entry, request). SMTP to Postfix on port 25, or mail left in the IMAP mailbox. Only when the email gateway is set up (EMAIL_GATEWAY_PATTERN).
- **nginx → Django app server (zulip-django)**: FastCGI: pages, /json/*, /api/* (not events) (request). Time limits: it never tries again. FastCGI over unix:/home/zulip/deployments/fastcgi-socket; fastcgi_buffers 1024 4k, no temp files, fastcgi_next_upstream off (zulip-include-frontend/app, upstreams).
- **nginx → Tornado event server (zulip-tornado)**: Proxies event long-polls and /sockjs (request). Time limits: it never tries again. HTTP/1.1 to localhost:9993 with keepalive; proxy_buffering off, proxy_read_timeout 1200 s, WebSocket upgrade headers for /sockjs, X-Real-IP, proxy_next_upstream off (zulip-include-common/proxy_longpolling, location-sockjs).
- **nginx → Apache SSO login (optional)**: Proxies /accounts/login/sso/ (request). Time limits: it never tries again.
- **nginx → Local uploads directory**: Serves /user_uploads and /user_avatars (request).
- **Django app server (zulip-django) → PostgreSQL**: All application data, sessions, tweet cache (request).
- **Django app server (zulip-django) → memcached**: Cached users, streams, messages, sessions (request).
- **Django app server (zulip-django) → Redis**: API rate-limit counters (request).
- **Django app server (zulip-django) → notify_tornado, tornado_return**: Publishes events to notify_tornado (asynchronous).
- **Django app server (zulip-django) → Django work queues (8)**: Publishes activity, invites, signups, reports (asynchronous).
- **Tornado event server (zulip-tornado) → PostgreSQL**: Reads sessions, users, messages (fallback) (request).
- **Tornado event server (zulip-tornado) → memcached**: Reads cached users and messages (request).
- **Tornado event server (zulip-tornado) → Redis**: Socket request status, kept 1 day (request).
- **Tornado event server (zulip-tornado) → message_sender**: Publishes socket send requests (asynchronous). Publishing from Tornado before the broker connection is open is deferred until it opens (TornadoQueueClient.ensure_queue).
- **Tornado event server (zulip-tornado) → missedmessage_emails, missedmessage_mobile_notifications**: Publishes missed-message notices (asynchronous).
- **Apache SSO login (optional) → PostgreSQL**: Reads the user, writes the session (request).
- **Apache SSO login (optional) → memcached**: Session and user cache (request).
- **notify_tornado, tornado_return → Tornado event server (zulip-tornado)**: Consumes events and send replies (asynchronous). TornadoQueueClient (zerver/lib/queue.py): asynchronous pika connection on Tornado's loop; reconnects 2 s after losing the broker. It acks after the callback; there is no nack path here.
- **Django work queues (8) → Activity and presence workers (3)**: Consumes user_activity*, user_presence (asynchronous).
- **Django work queues (8) → Invitation email worker**: Consumes invites (asynchronous).
- **Django work queues (8) → Signup worker**: Consumes signups (asynchronous).
- **Django work queues (8) → Feedback and error report workers (2)**: Consumes error_reports, feedback_messages (asynchronous).
- **Django work queues (8) → Slow query worker**: Drains slow_queries every minute (asynchronous).
- **message_sender → Message sender workers**: Consumes socket send requests (asynchronous).
- **missedmessage_emails, missedmessage_mobile_notifications → Missed-message email worker**: Drains missedmessage_emails every 2 min (asynchronous).
- **missedmessage_emails, missedmessage_mobile_notifications → Push notification worker**: Consumes missedmessage_mobile_notifications (asynchronous).
- **Activity and presence workers (3) → PostgreSQL**: Writes activity, intervals and presence (request).
- **Activity and presence workers (3) → memcached**: Cached users, clients, presence (request).
- **Activity and presence workers (3) → notify_tornado, tornado_return**: Publishes presence events (asynchronous).
- **Invitation email worker → PostgreSQL**: Reads invitee, referrer, confirmation (request).
- **Invitation email worker → Outgoing SMTP server**: Sends the invitation email (request).
- **Invitation email worker → ScheduledJob table (delayed email)**: Reminder email due in 2 days (asynchronous).
- **Signup worker → PostgreSQL**: Deletes queued reminders for the address (request).
- **Signup worker → ScheduledJob table (delayed email)**: Welcome and follow-up emails (asynchronous).
- **Feedback and error report workers (2) → zulip.com deployments API**: Forwards error reports and feedback (request).
- **Feedback and error report workers (2) → Outgoing SMTP server**: Feedback by email (FEEDBACK_EMAIL) (request).
- **Message sender workers → PostgreSQL**: Writes messages and receipts (request).
- **Message sender workers → memcached**: Caches rendered messages (request).
- **Message sender workers → Redis**: Rate limit; marks request complete (request).
- **Message sender workers → Twitter API**: Fetches tweets for inline previews (request). Time limits: the caller waits 3000 ms; it never tries again.
- **Message sender workers → fts_update_log table**: Message rows logged by trigger (asynchronous). Not a publish call: the insert into zerver_message fires the trigger that adds the fts_update_log row in the same transaction (zerver/migrations/0001_initial.py).
- **Missed-message email worker → PostgreSQL**: Reads messages, writes last_reminder (request).
- **Missed-message email worker → Outgoing SMTP server**: Sends missed-message emails (request).
- **Push notification worker → PostgreSQL**: Reads message and device tokens (request).
- **Push notification worker → Apple Push Notification service**: Sends iOS push notifications (request). Time limits: it tries again once.
- **Push notification worker → Google Cloud Messaging**: Sends Android push notifications (request). Time limits: it never tries again.
- **ScheduledJob table (delayed email) → PostgreSQL**: Kept in (kept in (the queue is a table there)). zerver_scheduledjob is a table in the zulip database.
- **ScheduledJob table (delayed email) → deliver_email**: Polls for jobs that are due (asynchronous).
- **fts_update_log table → PostgreSQL**: Kept in (kept in (the queue is a table there)). fts_update_log is a table in the zulip database.
- **fts_update_log table → process_fts_updates**: NOTIFY fts_update_log; drains the log (asynchronous).
- **deliver_email → PostgreSQL**: Reads due jobs, deletes sent ones (request).
- **deliver_email → Outgoing SMTP server**: Sends the queued emails (request).
- **process_fts_updates → PostgreSQL**: Updates search_tsvector, deletes log rows (request).
- **Email gateway: Postfix + email-mirror (optional) → PostgreSQL**: Checks the stream address (request).
- **Email gateway: Postfix + email-mirror (optional) → Redis**: Marks a missed-message address used (request).
- **Email gateway: Postfix + email-mirror (optional) → email_mirror**: Publishes the received email (asynchronous).
- **Email gateway: Postfix + email-mirror (optional) → IMAP mailbox**: Fetches and deletes mail (polling mode) (request).
- **email_mirror → Email mirror worker**: Consumes received emails (asynchronous).
- **Email mirror worker → PostgreSQL**: Writes the message built from the email (request).
- **Email mirror worker → Redis**: Reads the missed-message address (request).
- **Email mirror worker → Local uploads directory**: Writes email attachments (request).
- **Email mirror worker → notify_tornado, tornado_return**: Publishes the new-message event (asynchronous).
- **Email mirror worker → Amazon S3 buckets (alternative to the local directory)**: Writes attachments when S3 is configured (request).

## What Munkee could not hold

- Five links out of a tile: Django's other calls, and several workers' use of memcached, are in notes, not lines.
- No loops: the message sender workers' publishes to notify_tornado and tornado_return are in notes.
- One writer per store: PostgreSQL, Redis and the uploads directory each have several; the notes list them.
- Kinds: Redis and the uploads directory are drawn as the nearest kinds (Cache, Object storage); the two database tables that work as queues are drawn as queues kept in the database; the Apache SSO site is drawn as Identity; the email gateway (Postfix and a command) as a Service.
- Execution and Language settings have no value for Python processes on a bare server and are left at Munkee's defaults.
- Several queues share a tile where one process publishes or consumes them; each tile's note names every queue.
