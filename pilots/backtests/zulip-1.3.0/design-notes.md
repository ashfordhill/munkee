# Design notes for Zulip 1.3.0

From the blueprint at revision 10 (version 2). The design raises 126 questions: 0 still open, 124 answered and 2 marked as not applying. An open question is something nobody has decided yet: decide it, say what you decided, and ask for it to be answered in the design.

## Growth ceilings and single holders

Facts about the design as drawn: work that goes to a part whose count cannot grow, however many copies the parts around it run, and data that one store holds alone. They go only when the design changes; an answer to the question named may say why one is acceptable.

- **Django app server (zulip-django)**: Growth ceiling. Django app server (zulip-django) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from nginx, for Read and Send. (`service-limits@django`, answered)
- **Email gateway: Postfix + email-mirror (optional)**: Growth ceiling. Email gateway: Postfix + email-mirror (optional) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. The requests of Send pass through it. (`service-limits@email-gw`, answered)
- **nginx**: Growth ceiling. nginx is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. The requests of Read and Send pass through it. (`front-door-copies@nginx`, answered)
- **Tornado event server (zulip-tornado)**: Growth ceiling. Tornado event server (zulip-tornado) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from nginx and notify_tornado, tornado_return, for Read and Send. (`service-limits@tornado`, answered)
- **Activity and presence workers (3)**: Growth ceiling. Activity and presence workers (3) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Django work queues (8), for Read and Send.
- **process_fts_updates**: Growth ceiling. process_fts_updates is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from fts_update_log table, for Read and Send.
- **Email mirror worker**: Growth ceiling. Email mirror worker is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from email_mirror, for Send.
- **memcached**: Growth ceiling. memcached is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Message sender workers and Tornado event server (zulip-tornado), for Read and Send. (`ready-made-part@memcached`, answered)
- **PostgreSQL**: Growth ceiling. PostgreSQL is one store with a single primary (Split: One store; When the primary stops: Writes refused until it is back), so every read and write to it goes to one copy, however many copies of Message sender workers (5 copies) run. Reads and writes come from Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Invitation email worker, Message sender workers, Missed-message email worker, Push notification worker, Signup worker, Tornado event server (zulip-tornado), deliver_email and process_fts_updates, for Read and Send. (`write-growth@postgres`, answered)
- **PostgreSQL**: Single holder. PostgreSQL keeps one copy of its data and nothing takes over when it stops (Copies: None; When the primary stops: Writes refused until it is back), so while it is stopped what it holds is unreachable to Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Invitation email worker, Message sender workers, Missed-message email worker, Push notification worker, Signup worker, Tornado event server (zulip-tornado), deliver_email and process_fts_updates, for Read and Send. (`primary-stops@postgres`, answered)
- **Redis**: Growth ceiling. Redis is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Message sender workers and Tornado event server (zulip-tornado), for Read and Send. (`ready-made-part@redis`, answered)

## Open questions

None: every question this design raises is answered or marked as not applying.

## The whole design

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

- **How long may a copy of each part listed take to finish what it has in hand after it is told to stop, and does it stop being sent new work before it stops?** Answered. `stop-time`
  - Answer: 30 seconds for every part supervisor runs: stopwaitsecs=30 in puppet/zulip/files/supervisor/conf.d/zulip.conf and zulip_db.conf, after which supervisor sends SIGKILL. Nothing is told and no part reports that it is not ready. Django's FastCGI server is stopped with SIGHUP (stopsignal=HUP); all others with SIGTERM. A queue worker's handler calls worker.stop() and exits (zerver/management/commands/process_queue.py); a message in hand that was not acknowledged goes back to the queue. Tornado turns SIGTERM into a normal exit so that it writes its event queues to /home/zulip/tornado/event_queues.json (zerver/lib/event_queue.py setup_event_queue). nginx is not told that Django or Tornado is stopping: while either is down it answers 502 with /static/html/5xx.html (puppet/zulip/files/nginx/zulip-include-frontend/app). scripts/restart-server stops the workers first, then the senders, Django and Tornado, and README.prod.md says an upgrade means "brief downtime ... under 30 seconds". The email gateway is a command run once per email by Postfix or cron and is not stopped by supervisor.
  - About: Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Tornado event server (zulip-tornado), Activity and presence workers (3), deliver_email, process_fts_updates, Invitation email worker, Email mirror worker, Missed-message email worker, Push notification worker, Feedback and error report workers (2), Message sender workers, Signup worker, Slow query worker.
- **How soon must requests stop going to a copy that died without warning, and is a request that never reached it sent to another copy or failed back to its caller?** Answered. `dead-copy`
  - Answer: There is one copy of each of these parts, so there is no other copy to send to: a request that cannot reach Django or Tornado is failed back to its caller. nginx answers 502/503/504 with /static/html/5xx.html and never tries another upstream (proxy_next_upstream off in puppet/zulip/files/nginx/zulip-include-common/proxy; fastcgi_next_upstream off in zulip-include-frontend/app). A time is not decided in this version: nginx has no health check; supervisor restarts a dead process (autorestart=true, puppet/zulip/files/supervisor/conf.d/zulip.conf) and no startsecs or restart delay is set. The email gateway is a command per email; Postfix's handling of a failed pipe is not configured in this tree beyond puppet/zulip/files/postfix/master.cf.
  - About: Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Tornado event server (zulip-tornado).
- **What gives a request or a message that changes something its identity, and for how long does a service remember it, so that a repeat gets the first answer instead of making the change again?** Answered. `request-identity-memory`
  - Answer: It differs by way in. (1) Socket sends: a key the caller sends, req_id. Tornado stores "socket_req_status:<req_id>" in Redis for 1 day with status received, and the message sender worker stores status complete with the response (zerver/lib/socket.py, zerver/worker/queue_processors.py); a reconnecting browser sends status_inquiries and gets the first answer back. The server does not itself refuse a second request with the same req_id. (2) HTTPS sends (/json/send_message, /api/v1/send_message, /api/v1/messages): no identity; a repeat makes a second message. local_id and queue_id only let the sender's own browser match its echo (zerver/lib/actions.py do_send_messages). (3) Messages mirrored from Zephyr: worked out from the cause, the same sender, recipient, content and time within a window (10 s for group messages; already_sent_mirrored_message_id in zerver/lib/actions.py). (4) Email replies: the missed-message address is good for one use (uses_left in Redis, 5 days; zerver/lib/email_mirror.py). Queue consumers keep no memory of handled messages.
  - About: Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Tornado event server (zulip-tornado).
- **What does each part count and expose, how is one request followed across parts, and which conditions page a person rather than only fail a health check?** Answered. `watching`
  - Answer: Logs of state changes, and no health endpoint. Each request is one line with total, memcached, Markdown and database times and query counts (zerver/middleware.py write_log_line) in /var/log/zulip/server.log; workers log to workers.log, warnings to errors.log, each supervisor program to its own file under /var/log/zulip (zproject/settings.py ZULIP_PATHS and LOGGING; puppet/zulip/files/supervisor/conf.d/zulip.conf). The same timings go to statsd as counters and timers when STATSD_HOST is set, which it is not by default (zerver/lib/utils.py). Requests over 1.2 s are queued to slow_queries (zerver/middleware.py is_slow_query). Server exceptions are queued as error reports (zerver/handlers.py); Markdown failures are mailed to ADMINS (zerver/lib/bugdown/__init__.py). Failed queue messages are written to /var/log/zulip/queue_error/<queue>.errors, which the Nagios plugin puppet/zulip/files/nagios_plugins/check_queue_worker_errors reports. Cron writes queue sizes and consumer counts to /var/lib/nagios_state every minute (puppet/zulip/files/cron.d/rabbitmq-queuesize, rabbitmq-numconsumers) with bots/ scripts this tree does not contain. No identity follows a request across parts; a socket send's log line joins Tornado's and the worker's timings (zerver/lib/socket.py respond_send_message). Not decided in this version: what pages a person. No Nagios or alerting configuration is in the tree, only the plugin and the state files.
- **Which rules and settings must every copy of every part read alike (a lock key, how data is placed, a limit, a setting that differs from one caller to another), where do they live, and how do they change while old and new builds run at once?** Answered. `shared-rules`
  - Answer: Built into the release and the server's files, changed only with every process restarted. All processes read /etc/zulip/settings.py (linked as zproject/local_settings.py), /etc/zulip/zulip-secrets.conf and /etc/zulip/zulip.conf at start (zproject/settings.py); README.prod.md: edit the file and run scripts/restart-server, which stops and starts everything. Shared this way: SHARED_SECRET (Django to Tornado), the RabbitMQ password, RATE_LIMITING_RULES = [(60, 100)], the memcached key prefix (file memcached_prefix in the deployment directory, zerver/lib/cache.py), and bugdown's version number stored with each rendered message (rendered_content_version in zerver/models.py). Settings that differ by caller are carried in the data: UserProfile.rate_limits overrides the limit for one user (zerver/lib/rate_limiter.py), and realm filters, emoji and domains are rows (zerver/models.py). Old and new builds do not run at once: an upgrade stops Django, Tornado and the workers before it migrates and restarts (scripts/lib/upgrade-zulip-stage-2).
- **Who changes the shape of the tables in the databases listed, with what rights, and how do old and new builds work side by side while a change rolls out?** Answered. `shape-changes`
  - Answer: A separate step run once for each release, with the service stopped. scripts/lib/upgrade-zulip-stage-2 stops the workers, Django and Tornado, applies puppet, runs "./manage.py migrate" as the zulip user, then restarts; first install runs "manage.py migrate --noinput" and "createcachetable third_party_api_results" (scripts/setup/initialize-database). The zulip role owns the database and its schema (scripts/setup/postgres-init-db: CREATE DATABASE zulip OWNER=zulip; CREATE SCHEMA zulip AUTHORIZATION zulip), so the step runs with the same full rights as the application. Old and new builds never run side by side, so changes are not split: README.prod.md accepts downtime "under 30 seconds unless there is an expensive transition". Migrations are Django's, in zerver/migrations and confirmation/migrations, with raw SQL for the search column and triggers (zerver/migrations/0001_initial.py).
  - About: PostgreSQL.
- **Where do the backups of the stores listed go, how is it proven that they can be restored, and can a routine command delete their data?** Answered. `backups`
  - Answer: Not decided in this version: no file in the tree makes, schedules or documents a backup of PostgreSQL, of /home/zulip/uploads or of the S3 buckets, and none says how a restore is tried. puppet/zulip/manifests/postgres_common.pp and voyager.pp install and tune PostgreSQL only; postgresql.conf.template sets no archive_mode or archive_command. README.prod.md's maintenance section covers upgrades, settings and apt, not backups. What can remove data by routine command: scripts/setup/postgres-init-db runs DROP DATABASE IF EXISTS zulip (meant for first install), and manage.py has expunge_db, purge_queue and import_dump among zerver/management/commands. For S3 the code only writes keys and signs URLs (zerver/lib/upload.py); bucket versioning is the bucket owner's and is not mentioned.
  - The design's settings say: Backups of PostgreSQL: None.
  - About: PostgreSQL, Amazon S3 buckets (alternative to the local directory), Local uploads directory.
- **Is each number stored in the databases listed kept with its unit, and when a value depends on an outside fact at that moment (a rate, a score), is that fact stored with it?** Answered. `units-and-facts`
  - Answer: One implied unit, and outside facts kept as they were when used. Numbers are stored bare: times are timestamp columns with USE_TZ = True and the database in UTC (zproject/settings.py; timezone = 'UTC' in puppet/zulip/files/postgresql/postgresql.conf.template), except ScheduledJob.scheduled_timestamp, which holds a naive utcnow() value (zerver/lib/notifications.py, deliver_email.py comment); counts (UserActivity.count), flags as a bit field (UserMessage.flags), ids. UserProfile.rate_limits is text of "seconds:requests" pairs with the unit implied (zerver/lib/rate_limiter.py). The outside fact a stored value depends on is tweet data: a message's rendered_content is stored as rendered, with rendered_content_version, and the tweet JSON it used is kept for good in third_party_api_results (zerver/lib/bugdown/__init__.py fetch_tweet_data; zerver/models.py). Presence and activity times come from the app server's clock.
  - About: PostgreSQL.

## The user's action: Read (download lane)

> Reading: the web app, desktop and mobile apps and API clients load pages and history from Django (/, /json/get_old_messages, /api/v1/messages) and wait for new events on a long poll that nginx sends to Tornado (/json/get_events, /api/v1/events). zproject/urls.py, puppet/zulip/files/nginx/zulip-include-frontend/app.

## The user's action: Send (upload lane)

> Sending: three ways in. (1) HTTPS to Django: /json/send_message, /api/v1/send_message, /api/v1/messages, uploads, and the webhooks under /api/v1/external/. (2) The web app's SockJS socket to Tornado (/sockjs), which queues the send for the message sender workers (zerver/lib/socket.py). (3) Email to a stream address or a missed-message reply address, through the optional email gateway. zproject/urls.py, zerver/views/messages.py.

## Apache SSO login (optional) (identity)

Settings: Identity provider: Apache httpd REMOTE_USER (site's own SSO).

> Optional (README.prod.md "SSO Authentication"; puppet/zulip/manifests/apache_sso.pp, localhost_sso.pp). Apache with mod_wsgi on 127.0.0.1:8888 runs the same Django project (WSGIDaemonProcess zulip threads=5; puppet/zulip/files/apache/sites/zulip-sso.example). nginx proxies only /accounts/login/sso/ to it. Apache's own auth module sets REMOTE_USER; zerver/views/__init__.py remote_user_sso and zproject/backends.py ZulipRemoteUserBackend log that user in.
> Nearest kind: Identity. It is not an identity provider product: the site's own SSO behind Apache is. Not installed unless puppet_classes adds zulip::apache_sso.

- **Which product is Apache SSO login (optional), what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@apache-sso`
  - Answer: Apache 2 with mod_wsgi (packages apache2 and libapache2-mod-wsgi, no version pinned; puppet/zulip/manifests/apache_sso.pp), running the Django project with one daemon process of 5 threads (WSGIDaemonProcess zulip threads=5 in puppet/zulip/files/apache/sites/zulip-sso.example). No processor or memory allowance is set. It carries only sign-ins through /accounts/login/sso/. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of Apache SSO login (optional) is set to Apache httpd REMOTE_USER (site's own SSO).

## Django app server (zulip-django) (service)

**Growth ceiling.** Django app server (zulip-django) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from nginx, for Read and Send.

Answered in its question (`service-limits@django`):

> Not decided in this version: no time limit for a request is set: nothing in the nginx files sets a FastCGI timeout and Django has none; inside a request Markdown rendering stops after 5 s and a tweet lookup after 3 s (zerver/lib/bugdown/__init__.py), and requests over 1.2 s are only reported (zerver/middleware.py). At once: maxchildren=20 FastCGI children, one request each ("manage.py runfcgi daemonize=False maxchildren=20", puppet/zulip/files/supervisor/conf.d/zulip.conf). Copies: one program on one server; no file describes running a second.

> The Django project (zproject, zerver) under FastCGI: supervisor program zulip-django runs "manage.py runfcgi daemonize=False maxchildren=20" on a unix socket (puppet/zulip/files/supervisor/conf.d/zulip.conf). One program; up to 20 child processes, drawn as Concurrency limit 20. Python 2 (Munkee's Language setting cannot say so).
> - Serves pages, /json/* (session cookie + CSRF) and /api/v1/* (HTTP Basic email:API key), webhooks, uploads, sign-in (zproject/urls.py, zerver/decorator.py).
> - Sending a message (zerver/lib/actions.py do_send_messages): renders Markdown (5 s limit, zerver/lib/bugdown), bulk-inserts Message and UserMessage rows in one transaction, caches the message in memcached, then publishes a "message" event to notify_tornado.
> - Middleware (zproject/settings.py MIDDLEWARE_CLASSES): request logging, rate limit headers, sessions (cached_db: memcached then PostgreSQL), CSRF.
> - Queues it publishes to: notify_tornado; user_activity (zerver/decorator.py), user_activity_interval and user_presence (zerver/lib/actions.py), invites, signups (zerver/views/__init__.py), slow_queries (zerver/middleware.py, requests over 1.2 s), error_reports (zerver/handlers.py, zerver/views/__init__.py), feedback_messages (actions.py).
> - Its calls that Munkee's five links leave out are listed in the design's note.
> - Stopped with SIGHUP, 30 s to finish (stopsignal=HUP, stopwaitsecs=30).

- **How long may one request to Django app server (zulip-django) run, how many requests may one copy of it handle at once, and how many copies may run?** Answered. `service-limits@django`
  - Answer: Not decided in this version: no time limit for a request is set: nothing in the nginx files sets a FastCGI timeout and Django has none; inside a request Markdown rendering stops after 5 s and a tweet lookup after 3 s (zerver/lib/bugdown/__init__.py), and requests over 1.2 s are only reported (zerver/middleware.py). At once: maxchildren=20 FastCGI children, one request each ("manage.py runfcgi daemonize=False maxchildren=20", puppet/zulip/files/supervisor/conf.d/zulip.conf). Copies: one program on one server; no file describes running a second.
  - The design's settings say: one copy of Django app server (zulip-django) handles 20 requests at once; up to 1 copies of Django app server (zulip-django) may run.
- **Which steps of Django app server (zulip-django) wait, time out or act later, which records it writes change as time passes with nobody calling, and for each: how long, in which store is it kept, which part makes the change, and which part's clock decides that the time has come?** Answered. `own-logic-waits@django`
  - Answer: Nearly all are checked when next touched; two are acted on later by other parts. (1) Sessions: 2 weeks after the last page load (SESSION_COOKIE_AGE in zproject/local_settings_template.py), kept in django_session and memcached, checked on use against the app server's clock (expire_date__gt=now in zerver/lib/socket.py); expired rows are never swept. (2) Confirmation and invitation links: 7 days (ACCOUNT_ACTIVATION_DAYS, zproject/settings.py), in PostgreSQL, checked when the link is opened. (3) Rate limit: 60 s windows, in Redis, expired by Redis's clock (zerver/lib/rate_limiter.py). (4) Presence: a status is stale after 1 min 10 s and a user counts as idle after 140 s without an active status; stored as timestamps in PostgreSQL from the app server's clock and worked out when read (zerver/lib/actions.py do_update_user_presence; zerver/lib/event_queue.py receiver_is_idle). (5) Rendering: 5 s for Markdown, 3 s for Twitter, 1 s for a linked page (zerver/lib/bugdown/__init__.py). (6) Emails due later: the invitation reminder after 2 days, welcome emails after 1 hour and the next day at 15:00 UTC, as rows in zerver_scheduledjob stamped by the scheduling process's clock and sent by deliver_email's poll, a sweep that takes no locks (zerver/lib/notifications.py; zerver/management/commands/deliver_email.py). (7) Missed-message emails: batched every 2 minutes by the worker's own sleep; the notice waits in RabbitMQ (zerver/worker/queue_processors.py). (8) The search column of a new message is filled later by process_fts_updates. (9) Every Sunday at 06:00 server time cron restarts all supervisor programs (puppet/zulip/files/cron.d/restart-zulip). All clocks are the one server's.
  - About: PostgreSQL.

Also asked about it, under **The whole design**, **PostgreSQL**, **Django app server (zulip-django) → notify_tornado, tornado_return**, **Django app server (zulip-django) → Django work queues (8)**, **nginx → Django app server (zulip-django)**.

## Email gateway: Postfix + email-mirror (optional) (service)

**Growth ceiling.** Email gateway: Postfix + email-mirror (optional) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. The requests of Send pass through it.

Answered in its question (`service-limits@email-gw`):

> Not decided in this version: no time limit, number at once or number of copies is set for the gateway. In local delivery Postfix starts one email-mirror command per message, each reading at most 25 MiB (zerver/management/commands/email-mirror.py; puppet/zulip/files/postfix/master.cf leaves the zulip pipe's process limit at "-", Postfix's default). In polling mode cron starts one run a minute. It exists on the one server only.

> Optional email gateway (zproject/local_settings_template.py "EMAIL GATEWAY INTEGRATION"; zerver/management/commands/email-mirror.py). Not a long-running Zulip process; drawn as a Service, the nearest kind. Two modes:
> 1. Local delivery: Postfix (puppet/zulip/manifests/postfix_localmail.pp, files/postfix/master.cf, virtual, transport) receives mail on port 25 and pipes each message to "manage.py email-mirror <recipient>". The command checks the address (a stream token in PostgreSQL, or a missed-message token in Redis), refuses mail over 25 MiB, and publishes the message to the email_mirror queue.
> 2. Polling: a cron job (puppet/zulip/files/cron.d/email-mirror, every minute; app_frontend.pp marks the file absent, so it is not installed by default) runs "manage.py email-mirror", which logs in to the IMAP mailbox, turns each message into a Zulip message itself (zerver/lib/email_mirror.py process_message) and deletes it from the mailbox. In this mode it writes PostgreSQL, the uploads store and notify_tornado directly; those links are not drawn.

- **Which kinds of request come in through Email gateway: Postfix + email-mirror (optional), how many of each must be carried at the busiest, what is the limit for each and does it count each caller apart, and is the excess refused at Email gateway: Postfix + email-mirror (optional) or further in?** Answered. `way-in-limits@email-gw`
  - Answer: One kind: an email to a stream address or a missed-message reply address. Load: not stated. Limits: a message over 25 MiB is refused by the command with "5.3.4 Message too big for system" (zerver/management/commands/email-mirror.py); a missed-message address works once (zerver/lib/email_mirror.py). There is no rate limit and callers are not told apart: Postfix's own limits are left at its defaults (puppet/zulip/templates/postfix/main.cf.erb sets none), and the message is posted by the gateway bot, which is an API super user. Refusal happens at the way in: a bad address exits with EX_NOUSER and "5.1.1 Bad destination mailbox address".
- **How does Email gateway: Postfix + email-mirror (optional) or the part behind it learn who is calling, and what keeps each caller to the records it may touch?** Answered. `caller-identity@email-gw`
  - Answer: No identity of the sender is checked. What is checked is the address: a stream address must decode to an existing stream's email token (zerver/lib/email_mirror.py extract_and_validate), and a missed-message address must be a token present in Redis with a use left; that token fixes the user the reply is sent as, the recipient and the subject (create_missed_message_address, send_to_missed_message_address). Mail to a stream is posted by EMAIL_GATEWAY_BOT, an API super user (zproject/settings.py), whoever sent it. So anyone who knows a stream's address can post to that stream.
- **How long may one request to Email gateway: Postfix + email-mirror (optional) run, how many requests may one copy of it handle at once, and how many copies may run?** Answered. `service-limits@email-gw`
  - Answer: Not decided in this version: no time limit, number at once or number of copies is set for the gateway. In local delivery Postfix starts one email-mirror command per message, each reading at most 25 MiB (zerver/management/commands/email-mirror.py; puppet/zulip/files/postfix/master.cf leaves the zulip pipe's process limit at "-", Postfix's default). In polling mode cron starts one run a minute. It exists on the one server only.
  - The design's settings say: up to 1 copies of Email gateway: Postfix + email-mirror (optional) may run.

Also asked about it, under **The whole design**, **PostgreSQL**, **Email gateway: Postfix + email-mirror (optional) → IMAP mailbox**, **Email gateway: Postfix + email-mirror (optional) → PostgreSQL**, **Email gateway: Postfix + email-mirror (optional) → email_mirror**.

## nginx (gateway)

Settings: Gateway product: NGINX.

**Growth ceiling.** nginx is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. The requests of Read and Send pass through it.

Answered in its question (`front-door-copies@nginx`):

> One copy with a fixed ceiling: one nginx on the one server (puppet/zulip/manifests/nginx.pp, voyager.pp), with worker_processes auto and worker_connections 40000 (nginx.conf), so it uses the machine's cores but nothing adds a second nginx. While it restarts or stops, every caller is refused: there is nothing in front of it. scripts/lib/install and puppet restart it on configuration changes (notify => Service["nginx"]). Its capacity does not grow with what is behind it, and behind it only the message sender workers run more than one copy (numprocs=5), which nginx never talks to.

> nginx-full, one instance (puppet/zulip/manifests/nginx.pp; nginx.conf: worker_processes auto, worker_connections 40000, client_max_body_size 25m, keepalive_timeout 65).
> - Port 80 answers 301 to https; port 443 terminates TLS with /etc/ssl/certs/zulip-combined-chain.crt (sites-available/zulip-enterprise).
> - Routes (zulip-include-frontend/app): /static/ from /home/zulip/prod-static; /json/get_events, /json/events, /api/v1/events and /sockjs to the tornado upstream (localhost:9993, keepalive 10000); everything else by FastCGI to the django upstream (unix:/home/zulip/deployments/fastcgi-socket); /user_uploads, /user_avatars and /local-static from disk.
> - Waits: proxy_read_timeout 1200 s and proxy_buffering off for Tornado (zulip-include-common/proxy_longpolling). No fastcgi timeout is set for Django. It never resends: proxy_next_upstream off, fastcgi_next_upstream off. Munkee's one Request timeout cannot hold a wait per route, so it is left unset.
> - Errors 502, 503 and 504 show /static/html/5xx.html. Adds Strict-Transport-Security.

- **Which product is nginx, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@nginx`
  - Answer: nginx, Ubuntu's nginx-full package; no version is pinned (puppet/zulip/manifests/nginx.pp). No allowance of its own: worker_processes auto, worker_connections 40000, worker_rlimit_nofile 40000 (puppet/zulip/files/nginx/nginx.conf). Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of nginx is set to NGINX.
- **Which kinds of request come in through nginx, how many of each must be carried at the busiest, what is the limit for each and does it count each caller apart, and is the excess refused at nginx or further in?** Answered. `way-in-limits@nginx`
  - Answer: Kinds, by nginx location (puppet/zulip/files/nginx/zulip-include-frontend/app, sites-available/zulip-enterprise): static files; uploads and avatars from disk; event long-polls and the SockJS socket, sent to Tornado; all other pages, /json and /api calls, sent to Django. Load at the busiest: not stated (README.prod.md gives only 2 CPUs, 4 GB RAM, 100 GB disk). nginx itself sets no request-rate limit: only client_max_body_size 25m and worker_connections 40000 (nginx.conf). The one limit is kept by the service in a store: 100 requests per 60 seconds for each user (RATE_LIMITING_RULES in zproject/settings.py, overridable per user in UserProfile.rate_limits), counted in Redis and applied to API-key calls (authenticated_api_view and authenticated_rest_api_view wrap views in rate_limit(); zerver/decorator.py, zerver/lib/rate_limiter.py). The caller is told apart by the user the API key belongs to. The excess is refused by Django (or by Tornado for /api/v1/events, or by a message sender worker) with 429 and Retry-After (zerver/middleware.py RateLimitMiddleware). Browser session calls under /json and unauthenticated pages have no limit ("TODO ... per-IP non-authed rate limiting").
- **How many copies of nginx run, what happens to traffic while one restarts or stops, and does its capacity grow when copies behind it are added?** Answered. `front-door-copies@nginx`
  - Answer: One copy with a fixed ceiling: one nginx on the one server (puppet/zulip/manifests/nginx.pp, voyager.pp), with worker_processes auto and worker_connections 40000 (nginx.conf), so it uses the machine's cores but nothing adds a second nginx. While it restarts or stops, every caller is refused: there is nothing in front of it. scripts/lib/install and puppet restart it on configuration changes (notify => Service["nginx"]). Its capacity does not grow with what is behind it, and behind it only the message sender workers run more than one copy (numprocs=5), which nginx never talks to.
  - The design's settings say: Minimum replicas of nginx: 1; Maximum replicas of nginx: 1.
- **How does nginx or the part behind it learn who is calling, and what keeps each caller to the records it may touch?** Answered. `caller-identity@nginx`
  - Answer: Keys checked in the service; nginx checks nothing but TLS. Django and Tornado learn the caller three ways (zerver/decorator.py): a session cookie with a CSRF token for /json and pages (authenticated_json_post_view; sessions in memcached and django_session); HTTP Basic with the user's email and API key for /api/v1 (authenticated_rest_api_view, validate_api_key); an api_key parameter for webhooks (api_key_only_webhook_view). The socket checks the session cookie, the CSRF token and that the event queue belongs to the user (zerver/lib/socket.py). Sign-in is by password, Google, LDAP, REMOTE_USER or JWT, as AUTHENTICATION_BACKENDS selects (zproject/backends.py, zproject/local_settings_template.py). Owner checks are in each view: an event queue's user_profile_id must match (zerver/tornadoviews.py), message history is read through the user's own UserMessage rows and subscriptions (zerver/views/messages.py), streams and users are looked up within the user's realm. The exception: with local uploads nginx serves /user_uploads and /user_avatars from disk with no check, protected only by the random path (zerver/lib/upload.py; sites-available/zulip-enterprise); with S3, Django checks the realm before redirecting (get_uploaded_file).

Also asked about it, under **nginx → Django app server (zulip-django)**, **nginx → Tornado event server (zulip-tornado)**.

## Tornado event server (zulip-tornado) (service)

**Growth ceiling.** Tornado event server (zulip-tornado) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from nginx and notify_tornado, tornado_return, for Read and Send.

Answered in its question (`service-limits@tornado`):

> A long poll is ended by a heartbeat after 45 to 55 seconds (HEARTBEAT_MIN_FREQ_SECS in zerver/lib/event_queue.py), the browser gives up after 90 s (POLL_TIMEOUT in zproject/settings.py) and nginx after 1200 s (proxy_read_timeout). A socket must authenticate within 10 s (zerver/lib/socket.py). Requests at once: not a fixed number. It is one single-threaded process that holds every waiting client open; the file limits are the bound (minfds=40000 in puppet/zulip/files/supervisor/supervisord.conf, nofile 40000 in puppet/zulip/files/limits.conf, keepalive 10000 in the nginx upstream). Copies: exactly one. Event queues live in its memory, nginx names one upstream (localhost:9993), and runtornado's help mentions several ports but the supervisor program starts one.

> One single-threaded Tornado process: "manage.py runtornado localhost:9993" (supervisor program zulip-tornado; zerver/management/commands/runtornado.py). It runs Django views inside Tornado for /json/get_events, /json/events, /api/v1/events and /notify_tornado, plus the SockJS router at /sockjs.
> - Holds every client's event queue in memory (zerver/lib/event_queue.py): a queue idle for 10 minutes is collected (IDLE_EVENT_QUEUE_TIMEOUT_SECS, checked every 5 minutes), heartbeats every 45 to 55 s end a long poll, and queues are written to /home/zulip/tornado/event_queues.json at exit and loaded at start (dump_event_queues, load_event_queues).
> - Consumes notify_tornado (process_notification) and tornado_return (respond_send_message) from RabbitMQ.
> - SockJS (zerver/lib/socket.py): authenticates by session cookie and CSRF token within 10 s, records each request in Redis ("socket_req_status:<id>", 1 day), publishes it to message_sender.
> - For a private message or mention to an idle user it publishes to missedmessage_mobile_notifications and missedmessage_emails (process_message_event, missedmessage_hook).
> - Not drawn: Django calls it over HTTP (see the design's note); /notify_tornado accepts only 127.0.0.1 with SHARED_SECRET (zerver/decorator.py authenticate_notify) and is used when RabbitMQ is off.

- **How long may one request to Tornado event server (zulip-tornado) run, how many requests may one copy of it handle at once, and how many copies may run?** Answered. `service-limits@tornado`
  - Answer: A long poll is ended by a heartbeat after 45 to 55 seconds (HEARTBEAT_MIN_FREQ_SECS in zerver/lib/event_queue.py), the browser gives up after 90 s (POLL_TIMEOUT in zproject/settings.py) and nginx after 1200 s (proxy_read_timeout). A socket must authenticate within 10 s (zerver/lib/socket.py). Requests at once: not a fixed number. It is one single-threaded process that holds every waiting client open; the file limits are the bound (minfds=40000 in puppet/zulip/files/supervisor/supervisord.conf, nofile 40000 in puppet/zulip/files/limits.conf, keepalive 10000 in the nginx upstream). Copies: exactly one. Event queues live in its memory, nginx names one upstream (localhost:9993), and runtornado's help mentions several ports but the supervisor program starts one.
  - The design's settings say: up to 1 copies of Tornado event server (zulip-tornado) may run.

Also asked about it, under **The whole design**, **PostgreSQL**, **nginx → Tornado event server (zulip-tornado)**, **notify_tornado, tornado_return → Tornado event server (zulip-tornado)**, **Tornado event server (zulip-tornado) → PostgreSQL**, **Tornado event server (zulip-tornado) → missedmessage_emails, missedmessage_mobile_notifications**, **Tornado event server (zulip-tornado) → message_sender**.

## Activity and presence workers (3) (worker)

**Growth ceiling.** Activity and presence workers (3) is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Django work queues (8), for Read and Send.

> Three programs, one process each, drawn as one tile (Munkee allows five links out of the queue tile): zulip-events-user-activity, zulip-events-user-activity-interval, zulip-events-user-presence (puppet/zulip/files/supervisor/conf.d/zulip.conf). UserActivityWorker, UserActivityIntervalWorker and UserPresenceWorker (zerver/worker/queue_processors.py) write UserActivity counts, UserActivityInterval rows and UserPresence rows; a presence change that brings a user online publishes a presence event to notify_tornado (zerver/lib/actions.py do_update_user_presence, send_presence_changed).
> On Munkee's growth-ceiling mark: true as drawn. Each of the three queues has exactly one consumer process (no numprocs line for these programs in puppet/zulip/files/supervisor/conf.d/zulip.conf), whatever else runs. No file gives a load they must carry.

Also asked about it, under **The whole design**, **PostgreSQL**, **Django work queues (8) → Activity and presence workers (3)**, **Activity and presence workers (3) → PostgreSQL**.

## deliver_email (worker)

> zulip-deliver-enqueued-emails: "manage.py deliver_email" (zerver/management/commands/deliver_email.py). Holds the lock file /tmp/zulip_email_deliver.lockfile and loops: selects ScheduledJob rows of type EMAIL whose scheduled_timestamp has passed, sends each by SMTP, deletes each row that was sent, then sleeps 10 s (2 s when nothing was due). Its own docstring: "Do not run on multiple machines, as you may encounter multiple sends".

Also asked about it, under **The whole design**, **PostgreSQL**, **ScheduledJob table (delayed email) → deliver_email**, **deliver_email → PostgreSQL**, **deliver_email → Outgoing SMTP server**.

## process_fts_updates (worker)

**Growth ceiling.** process_fts_updates is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from fts_update_log table, for Read and Send.

> /usr/local/bin/process_fts_updates (puppet/zulip/files/postgresql/process_fts_updates; supervisor program process-fts-updates in zulip_db.conf), installed with the database. Connects as user zulip, waits while pg_is_in_recovery(), then LISTENs on fts_update_log and, on each notification or every 30 s, sets search_tsvector = to_tsvector('zulip.english_us_search', subject || rendered_content) for each logged message and deletes the log rows. Autocommit, one statement per message.
> On Munkee's growth-ceiling mark: true as drawn. One process-fts-updates program (puppet/zulip/files/supervisor/conf.d/zulip_db.conf) indexes every message for search, however many processes write messages; a backlog only delays search results, since the rows wait in fts_update_log.

Also asked about it, under **The whole design**, **PostgreSQL**, **fts_update_log table → process_fts_updates**, **process_fts_updates → PostgreSQL**.

## Invitation email worker (worker)

> zulip-events-confirmation-emails: "manage.py process_queue invites". ConfirmationEmailWorker sends the invitation email at once by SMTP (do_send_confirmation_email, confirmation/models.py send_confirmation) and schedules a reminder for two days later as a ScheduledJob row (send_local_email_template_with_delay).

Also asked about it, under **The whole design**, **PostgreSQL**, **Django work queues (8) → Invitation email worker**, **Invitation email worker → PostgreSQL**, **Invitation email worker → Outgoing SMTP server**.

## Email mirror worker (worker)

**Growth ceiling.** Email mirror worker is pinned to one copy (Maximum replicas 1), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from email_mirror, for Send.

> zulip-events-email_mirror. MirrorWorker passes each queued email to zerver/lib/email_mirror.py process_message: finds the stream from the address token, or the user, recipient and subject from the missed-message token in Redis; converts the body to Markdown; stores attachments with upload_message_image (the local directory, or S3); and sends the message as the email gateway bot (internal_send_message), which writes PostgreSQL and publishes to notify_tornado.
> On Munkee's growth-ceiling mark: true as drawn. One zulip-events-email_mirror process (puppet/zulip/files/supervisor/conf.d/zulip.conf) turns every received email into a message; emails wait in the email_mirror queue meanwhile.

Also asked about it, under **The whole design**, **PostgreSQL**, **email_mirror → Email mirror worker**, **Email mirror worker → PostgreSQL**.

## Missed-message email worker (worker)

> zulip-events-missedmessage_reminders: "manage.py process_queue missedmessage_emails". MissedMessageWorker (zerver/worker/queue_processors.py) does not consume one message at a time: every 2 minutes it drains the queue (basic_get and ack each), groups notices by user and calls handle_missedmessage_emails (zerver/lib/notifications.py), which skips messages already read, builds one email per user (per topic for zulip.com realms, with a reply address stored in Redis) and sends it with Django's SMTP backend, then saves last_reminder.

Also asked about it, under **The whole design**, **PostgreSQL**, **missedmessage_emails, missedmessage_mobile_notifications → Missed-message email worker**, **Missed-message email worker → PostgreSQL**, **Missed-message email worker → Outgoing SMTP server**.

## Push notification worker (worker)

> zulip-events-missedmessage_mobile_notifications. PushNotificationsWorker calls handle_push_notification (zerver/lib/actions.py): loads the user's UserMessage, stops if it was read, and sends an alert to the user's iOS and Android devices (PushDeviceToken rows). zerver/lib/push_notifications.py removes tokens that APNs or GCM report as invalid. Sends nothing unless APNS_CERT_FILE or ANDROID_GCM_API_KEY is configured (both None by default in zproject/settings.py).

- **When Push notification worker can send the same work to more than one outside party, which store records where each piece of work was sent, before it is sent?** Does not apply. `outside-route@w-push`
  - Does not apply here: The push worker never sends the same work to two outside parties. Each device token is of one kind, APNS or GCM (PushDeviceToken.kind in zerver/models.py), and each kind goes to its own service; a user with both kinds of device gets one push per device (zerver/lib/actions.py handle_push_notification; zerver/lib/push_notifications.py).
  - About: Apple Push Notification service, Google Cloud Messaging.

Also asked about it, under **The whole design**, **PostgreSQL**, **missedmessage_emails, missedmessage_mobile_notifications → Push notification worker**, **Push notification worker → Apple Push Notification service**, **Push notification worker → Google Cloud Messaging**, **Push notification worker → PostgreSQL**.

## Feedback and error report workers (2) (worker)

> Two programs, one process each, drawn as one tile: zulip-events-error_reports (ErrorReporter) and zulip-events-feedback_messages (FeedbackBot) in zerver/worker/queue_processors.py.
> - Error reports (server exceptions from zerver/handlers.py AdminZulipHandler when ERROR_REPORTING is True, and browser errors from json_report_error) are forwarded to zulip.com only when DEPLOYMENT_ROLE_KEY is set; otherwise they are dropped.
> - Feedback sent to the feedback bot goes by email to FEEDBACK_EMAIL (the template sets it to ZULIP_ADMINISTRATOR) or, when that is None, to zulip.com. ENABLE_FEEDBACK is False in the template, and then the worker drops what it receives.

- **When Feedback and error report workers (2) can send the same work to more than one outside party, which store records where each piece of work was sent, before it is sent?** Does not apply. `outside-route@w-reports`
  - Does not apply here: The report workers never send the same work to two outside parties. Error reports go only to zulip.com. Feedback goes to FEEDBACK_EMAIL by SMTP when that setting is not None, otherwise to zulip.com, decided by the setting each time and never both (FeedbackBot.consume in zerver/worker/queue_processors.py).
  - About: Outgoing SMTP server, zulip.com deployments API.

Also asked about it, under **The whole design**, **Django work queues (8) → Feedback and error report workers (2)**, **Feedback and error report workers (2) → Outgoing SMTP server**, **Feedback and error report workers (2) → zulip.com deployments API**.

## Message sender workers (worker)

> Five processes: supervisor program zulip-events-message_sender, numprocs=5, "manage.py process_queue message_sender <n>" (group zulip-senders). MessageSenderWorker (zerver/worker/queue_processors.py) rebuilds a Django request for /json/send_message from the queued socket request and runs it through Django's handler and middleware, so it does what Django does for a send: rate limit in Redis, Markdown rendering (with tweet lookups and one-second fetches of linked pages' og:image for Dropbox links), the insert into PostgreSQL, the memcached write, and the event to notify_tornado. It then sets the request's status to complete in Redis and publishes the reply to tornado_return.
> Not drawn: its publishes to notify_tornado and tornado_return (a loop), and fetches of arbitrary linked web pages (zerver/lib/bugdown/__init__.py fetch_open_graph_image, requests.get(url, timeout=1)).

Also asked about it, under **The whole design**, **PostgreSQL**, **message_sender → Message sender workers**, **Message sender workers → PostgreSQL**, **Message sender workers → Twitter API**.

## Signup worker (worker)

> zulip-events-signups. SignupWorker deletes the address's queued reminder emails (clear_followup_emails_queue) and schedules the welcome and follow-up emails (enqueue_welcome_emails) as ScheduledJob rows. The MailChimp subscription in the same worker runs only with MAILCHIMP_API_KEY and ZULIP_FRIENDS_LIST_ID (zulip.com).

Also asked about it, under **The whole design**, **PostgreSQL**, **Django work queues (8) → Signup worker**, **Signup worker → PostgreSQL**.

## Slow query worker (worker)

> zulip-events-slowqueries. SlowQueryWorker drains slow_queries once a minute and, when ERROR_BOT is set, posts them as one Zulip message to the "logs" stream. ERROR_BOT is None on this install ("only exist in non-VOYAGER installs", zproject/settings.py), so here it empties the queue and does nothing else; that is why it has no link out.

Also asked about it, under **The whole design**, **Django work queues (8) → Slow query worker**.

## memcached (cache)

Settings: Engine: Memcached. Provider: Self-hosted.

**Growth ceiling.** memcached is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Message sender workers and Tornado event server (zulip-tornado), for Read and Send.

Answered in its question (`ready-made-part@memcached`):

> memcached (Ubuntu package, no version pinned; puppet/zulip/manifests/app_frontend.pp) with 512 MB: "-m 512", port 11211, bound to 127.0.0.1 (puppet/zulip/files/memcached.conf). No processor share is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.

> memcached on 127.0.0.1:11211 with 512 MB (puppet/zulip/files/memcached.conf: -m 512, -l 127.0.0.1). Django's default cache (zproject/settings.py CACHES: PyLibMCCache, TIMEOUT 3600) and the first layer of sessions (SESSION_ENGINE cached_db). zerver/lib/cache.py caches users by id and email (7 days), streams, display recipients, rendered messages (1 day), realm user lists and alert words; keys carry a per-deployment prefix (memcached_prefix file); model save hooks flush entries. scripts/restart-server refills it (manage.py fill_memcached_caches).
> Every process that loads Django models reads and writes it. Links are drawn from Django, Tornado, Apache SSO, the message sender workers and the activity workers; the other workers use it the same way.

- **Which product is memcached, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@memcached`
  - Answer: memcached (Ubuntu package, no version pinned; puppet/zulip/manifests/app_frontend.pp) with 512 MB: "-m 512", port 11211, bound to 127.0.0.1 (puppet/zulip/files/memcached.conf). No processor share is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the engine of memcached is set to Memcached; the provider of memcached is set to Self-hosted.
- **How old may an entry in memcached be, is it removed when what it copies changes or left to run out, and how long is memcached waited for before the store behind it is asked instead?** Answered. `cache-contract@memcached`
  - Answer: 3600 seconds unless a call says otherwise (CACHES['default'] TIMEOUT in zproject/settings.py); users by id are kept 7 days and rendered messages 1 day (zerver/lib/cache.py, zerver/lib/event_queue.py). Removed or rewritten by the writer when the record changes: model save and delete hooks flush or refill the keys (flush_user_profile, flush_realm, flush_stream, update_user_profile_caches in zerver/lib/cache.py; hooks registered in zerver/models.py), and every key carries a per-deployment prefix so a new deployment directory starts with fresh keys. The wait for memcached before the database is asked is not decided in this version: PyLibMCCache is configured with a location and nothing else. On a miss the value is read from PostgreSQL and stored (cache_with_key).
  - The design's settings say: entries in memcached live 3600 s.

## PostgreSQL (database)

Settings: Engine: PostgreSQL. Provider: Self-hosted. Split: One store. Read replicas: 0. Copies: None. When the primary stops: Writes refused until it is back. Backups: None.

Keeps the messages of fts_update_log table and ScheduledJob table (delayed email).

**Growth ceiling.** PostgreSQL is one store with a single primary (Split: One store; When the primary stops: Writes refused until it is back), so every read and write to it goes to one copy, however many copies of Message sender workers (5 copies) run. Reads and writes come from Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Invitation email worker, Message sender workers, Missed-message email worker, Push notification worker, Signup worker, Tornado event server (zulip-tornado), deliver_email and process_fts_updates, for Read and Send.

Answered in its question (`write-growth@postgres`):

> Not decided in this version: the tree runs one PostgreSQL primary and says nothing of what carries more writes. No reckoning of writes a second exists (load is not stated anywhere). Each sent message costs one zerver_message row plus one zerver_usermessage row per active recipient in one transaction (zerver/lib/actions.py do_send_messages), a trigger row in fts_update_log, and later the search_tsvector update. More message sender workers or FastCGI children all write to the same primary. zproject/settings.py allows the database on another host (REMOTE_POSTGRES_HOST), still one primary; there is no split key and no second store.

**Single holder.** PostgreSQL keeps one copy of its data and nothing takes over when it stops (Copies: None; When the primary stops: Writes refused until it is back), so while it is stopped what it holds is unreachable to Activity and presence workers (3), Apache SSO login (optional), Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Invitation email worker, Message sender workers, Missed-message email worker, Push notification worker, Signup worker, Tornado event server (zulip-tornado), deliver_email and process_fts_updates, for Read and Send.

Answered in its question (`primary-stops@postgres`):

> One copy: writes and reads wait until it is back. PostgreSQL 9.3 runs on the same server with its data in /var/lib/postgresql/9.3/main (puppet/zulip/files/postgresql/postgresql.conf.template); the tree configures no standby, no replication and no promotion. While it is down every request that needs data fails (Django returns an error page or JSON error; workers log to queue_error or exit and are restarted by supervisor). Nothing acknowledged is lost by a restart of PostgreSQL itself; if the server or its disk is lost, everything is lost, since no backup is configured either. The only trace of a standby is process_fts_updates waiting while pg_is_in_recovery() is true.

> PostgreSQL 9.3 on the same server (puppet/zulip/manifests/postgres_common.pp, postgres_appdb.pp): database "zulip", schema "zulip", user "zulip", reached over the local unix socket (zproject/settings.py DATABASES: HOST '', CONN_MAX_AGE 600; scripts/setup/postgres-init-db). pgtune sizes it to half the machine's memory (voyager.pp). REMOTE_POSTGRES_HOST can point the app at another host with sslmode verify-full; nothing in this tree sets one up.
> - Holds everything durable: realms, users, streams, subscriptions, messages (zerver_message) and one zerver_usermessage row per recipient, presence and activity, push device tokens, sessions (django_session), confirmations, scheduled jobs, and the cache table third_party_api_results (tweet data).
> - Full-text search is in the same database: zerver_message.search_tsvector with a GIN index and the tsearch_extras extension (zerver/migrations/0001_initial.py; default_text_search_config zulip.english_us_search in postgresql.conf.template).
> - No replication, failover or backup is configured anywhere in this tree; process_fts_updates checks pg_is_in_recovery(), the only sign a standby was foreseen.
> - Munkee names one writer (Django). Also writing: message sender, activity, signup, missed-message email, push, email mirror workers, deliver_email, process_fts_updates, Apache SSO, and the management commands.

- **Which product is PostgreSQL, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@postgres`
  - Answer: PostgreSQL 9.3 (package postgresql-9.3 with postgresql-9.3-tsearch-extras; puppet/zulip/manifests/postgres_common.pp, postgres_appdb.pp; the README allows 9.1 or later for development). Allowance: pgtune -T Web is given half the machine's memory, and kernel.shmmax is set to the same half (puppet/zulip/manifests/voyager.pp); no processor share is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the engine of PostgreSQL is set to PostgreSQL; the provider of PostgreSQL is set to Self-hosted.
- **When more copies of the parts that write to PostgreSQL run, what carries the extra writes?** Answered. `write-growth@postgres`
  - Answer: Not decided in this version: the tree runs one PostgreSQL primary and says nothing of what carries more writes. No reckoning of writes a second exists (load is not stated anywhere). Each sent message costs one zerver_message row plus one zerver_usermessage row per active recipient in one transaction (zerver/lib/actions.py do_send_messages), a trigger row in fts_update_log, and later the search_tsvector update. More message sender workers or FastCGI children all write to the same primary. zproject/settings.py allows the database on another host (REMOTE_POSTGRES_HOST), still one primary; there is no split key and no second store.
  - The design's settings say: Split of PostgreSQL: One store; When the primary of PostgreSQL stops: Writes refused until it is back.
  - About: Django app server (zulip-django), Message sender workers, Invitation email worker, Signup worker, process_fts_updates, deliver_email.
- **How many copies of PostgreSQL are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@postgres`
  - Answer: One copy: writes and reads wait until it is back. PostgreSQL 9.3 runs on the same server with its data in /var/lib/postgresql/9.3/main (puppet/zulip/files/postgresql/postgresql.conf.template); the tree configures no standby, no replication and no promotion. While it is down every request that needs data fails (Django returns an error page or JSON error; workers log to queue_error or exit and are restarted by supervisor). Nothing acknowledged is lost by a restart of PostgreSQL itself; if the server or its disk is lost, everything is lost, since no backup is configured either. The only trace of a standby is process_fts_updates waiting while pg_is_in_recovery() is true.
  - The design also answers: One copy: writes and reads wait until PostgreSQL is back (its settings).
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None; When the primary of PostgreSQL stops: Writes refused until it is back.
- **How many round trips to PostgreSQL may one step of handling a request or a message take?** Answered. `round-trips@postgres`
  - Answer: Not decided in this version: no limit is set for any part. Django's ORM issues as many queries as a view needs; the count and time are logged for every request ("db" in zerver/middleware.py write_log_line; counted by TimeTrackingConnection in zerver/lib/db.py). Where the code batches: a send uses bulk_create for messages and for receipts in one transaction (zerver/lib/actions.py), cached lookups avoid trips for users, streams and recipients (zerver/lib/cache.py), and message history is one SQLAlchemy query (zerver/views/messages.py). Where it does not: process_fts_updates runs one UPDATE per logged message; deliver_email one DELETE per sent row; the push and missed-message workers load rows one user at a time.
  - About: Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Tornado event server (zulip-tornado), Activity and presence workers (3), deliver_email, process_fts_updates, Invitation email worker, Email mirror worker, Missed-message email worker, Push notification worker, Message sender workers, Signup worker.
- **Does a record in PostgreSQL keep what happened to it or only what it is now, and can events attach to it after it has reached a final state?** Answered. `record-history@postgres`
  - Answer: Mostly the current state, overwritten. Exceptions that keep history: an edited message keeps its earlier content in edit_history, a JSON text column on the same row, with last_edit_time, written in the same save (zerver/models.py Message; zerver/lib/actions.py do_update_message); UserActivityInterval rows record spans of activity. Users and realms are not deleted but switched off (is_active, deactivated). UserMessage.flags, UserPresence, UserActivity.count and the user's pointer are overwritten. There is no general change log on this install: EVENT_LOG_DIR is None when VOYAGER (zproject/settings.py). Final states: a deactivated user can be reactivated (/api/v1/users/<email>/reactivate in zproject/urls.py), so none is final; messages can be edited after any time and events about them (flag changes, edits) still attach.
  - About: Django app server (zulip-django).
- **How long are rows kept in PostgreSQL, where do old ones go, and how does the cost of each repeated scan of it grow as it fills?** Answered. `row-growth@postgres`
  - Answer: Everything kept in one table, without end: nothing in the tree removes old messages, receipts, activity or sessions (no cron entry runs a cleanup; puppet/zulip/files/cron.d). Rows that do leave: fts_update_log rows once indexed, zerver_scheduledjob rows once sent, push tokens the push services reject. The cache table third_party_api_results is capped at 100,000,000 entries with CULL_FREQUENCY 10 (zproject/settings.py). Repeated scans: deliver_email polls zerver_scheduledjob every 2 to 10 s filtering on type and scheduled_timestamp, a column with no index in zerver/models.py, so its cost follows the backlog of unsent email; process_fts_updates reads all of fts_update_log on each NOTIFY, a table it keeps near empty; changes reach it by LISTEN/NOTIFY, not polling. Message history reads use indexes on zerver_usermessage and the GIN index on search_tsvector (zerver/migrations/0001_initial.py, 0003_custom_indexes.py).

Also asked about it, under **The whole design**, **Django app server (zulip-django)**, **Email gateway: Postfix + email-mirror (optional) → PostgreSQL**, **Tornado event server (zulip-tornado) → PostgreSQL**, **Activity and presence workers (3) → PostgreSQL**, **deliver_email → PostgreSQL**, **process_fts_updates → PostgreSQL**, **Invitation email worker → PostgreSQL**, **Email mirror worker → PostgreSQL**, **Missed-message email worker → PostgreSQL**, **Push notification worker → PostgreSQL**, **Message sender workers → PostgreSQL**, **Signup worker → PostgreSQL**.

## fts_update_log table (queue)

Kept in PostgreSQL: its messages are rows there, which Message sender workers writes inside its own transactions and process_fts_updates drains.

> Not a broker queue: the table fts_update_log in PostgreSQL (zerver/migrations/0001_initial.py). A trigger on zerver_message (zerver_message_update_search_tsvector_async) inserts the message id on insert or update of the message's text, inside the writer's own transaction, and a second trigger issues NOTIFY fts_update_log. Drawn as a queue kept in the database, the nearest kind.
> Every process that writes a message appends to it: Django (not drawn: five links), the message sender workers, the email mirror worker.

- **Which product is fts_update_log table, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-fts`
  - Answer: It is a table in the zulip database, so its product and allowance are PostgreSQL 9.3's (see the Kept in line): fts_update_log, created in zerver/migrations/0001_initial.py. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design also answers: fts_update_log table is kept in PostgreSQL: its product and allowance are those of PostgreSQL, which carries its load (the link between them).
- **Must messages on fts_update_log table about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-fts`
  - Answer: Each message stands alone. A row only names a message id; the worker recomputes the search column from the message as it is when the row is handled, so order and repeats do not matter (puppet/zulip/files/postgresql/process_fts_updates).
- **How many copies of fts_update_log table are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-fts`
  - Answer: It is kept in PostgreSQL, so it has that database's one copy and stops with it: rows waiting in fts_update_log are on the server's disk, nothing takes over, and they are lost only if the database is (see PostgreSQL's own answer).
  - The design also answers: fts_update_log table is kept in PostgreSQL: it has the copies of PostgreSQL and stops when PostgreSQL stops (the link between them).

Also asked about it, under **fts_update_log table → process_fts_updates**.

## email_mirror (queue)

Settings: Provider: RabbitMQ.

> email_mirror. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
> Published by the email-mirror command when Postfix pipes a message to it: {message, rcpt_to} (zerver/management/commands/email-mirror.py). Consumed by MirrorWorker.

- **Which product is email_mirror, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-mirror`
  - Answer: RabbitMQ (package rabbitmq-server, no version pinned; puppet/zulip/manifests/rabbit.pp), one broker for all queues, listening on 127.0.0.1:5672 with its management listener on 127.0.0.1:55672 (puppet/zulip/files/rabbitmq/rabbitmq.config). No processor or memory allowance is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of email_mirror is set to RabbitMQ.
- **Must messages on email_mirror about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-mirror`
  - Answer: Each message stands alone: one email becomes one Zulip message. One consumer process, so emails are posted in the order they were queued (zerver/worker/queue_processors.py MirrorWorker).
- **How many copies of email_mirror are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-mirror`
  - Answer: One copy: a single RabbitMQ broker on the same server, bound to 127.0.0.1:5672 (puppet/zulip/files/rabbitmq/rabbitmq.config, puppet/zulip/manifests/rabbit.pp); no cluster or mirrored queue is configured. Queues are declared durable and messages are published with delivery_mode=2 (zerver/lib/queue.py), so what is waiting is on that server's disk and is meant to outlast a broker restart; nothing is copied elsewhere and nothing takes over. While the broker is down: a publish from a Django process is retried once after a reconnect and then raises (json_publish); a queue worker's blocking connection fails and supervisor restarts the process (autorestart=true, puppet/zulip/files/supervisor/conf.d/zulip.conf); Tornado retries the connection every 2 seconds (TornadoQueueClient._on_connection_closed). If the server's disk is lost, every waiting message is lost. 

Also asked about it, under **Email gateway: Postfix + email-mirror (optional) → email_mirror**, **email_mirror → Email mirror worker**.

## missedmessage_emails, missedmessage_mobile_notifications (queue)

Settings: Provider: RabbitMQ.

> Two queues, drawn as one tile because Tornado publishes both. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
> - missedmessage_emails: drained every 2 minutes by MissedMessageWorker;
> - missedmessage_mobile_notifications: consumed by PushNotificationsWorker.
> A notice is {user_profile_id, message_id, timestamp} (zerver/lib/event_queue.py build_offline_notification), published when a private message or mention reaches a user who is idle or has no open client, and again when a user's last event queue is collected with unread mentions.

- **Which product is missedmessage_emails, missedmessage_mobile_notifications, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-missed`
  - Answer: RabbitMQ (package rabbitmq-server, no version pinned; puppet/zulip/manifests/rabbit.pp), one broker for all queues, listening on 127.0.0.1:5672 with its management listener on 127.0.0.1:55672 (puppet/zulip/files/rabbitmq/rabbitmq.config). No processor or memory allowance is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of missedmessage_emails, missedmessage_mobile_notifications is set to RabbitMQ.
- **Must messages on missedmessage_emails, missedmessage_mobile_notifications about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-missed`
  - Answer: Each message stands alone: a notice names a user and a message id. The email worker batches whatever is waiting and sorts the messages itself when it builds the email (zerver/lib/notifications.py build_message_list); the push worker sends one push per notice.
- **How many copies of missedmessage_emails, missedmessage_mobile_notifications are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-missed`
  - Answer: One copy: a single RabbitMQ broker on the same server, bound to 127.0.0.1:5672 (puppet/zulip/files/rabbitmq/rabbitmq.config, puppet/zulip/manifests/rabbit.pp); no cluster or mirrored queue is configured. Queues are declared durable and messages are published with delivery_mode=2 (zerver/lib/queue.py), so what is waiting is on that server's disk and is meant to outlast a broker restart; nothing is copied elsewhere and nothing takes over. While the broker is down: a publish from a Django process is retried once after a reconnect and then raises (json_publish); a queue worker's blocking connection fails and supervisor restarts the process (autorestart=true, puppet/zulip/files/supervisor/conf.d/zulip.conf); Tornado retries the connection every 2 seconds (TornadoQueueClient._on_connection_closed). If the server's disk is lost, every waiting message is lost. 

Also asked about it, under **missedmessage_emails, missedmessage_mobile_notifications → Missed-message email worker**, **missedmessage_emails, missedmessage_mobile_notifications → Push notification worker**, **Tornado event server (zulip-tornado) → missedmessage_emails, missedmessage_mobile_notifications**.

## ScheduledJob table (delayed email) (queue)

Kept in PostgreSQL: its messages are rows there, which Invitation email worker and Signup worker write inside their own transactions and deliver_email drains.

> Not a broker queue: the table zerver_scheduledjob in PostgreSQL (zerver/models.py ScheduledJob: type EMAIL, data as JSON, scheduled_timestamp, filter_string = recipient). Drawn as a queue kept in the database, the nearest kind.
> Rows are inserted by send_future_email (zerver/lib/notifications.py) whenever Mandrill is not in use, which is always on this install: the invitation reminder (2 days later), the welcome and follow-up emails, and digest emails (the digest worker is not drawn; see the design's note). clear_followup_emails_queue deletes a recipient's rows when they sign up. deliver_email polls for rows that are due.

- **Which product is ScheduledJob table (delayed email), what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-sched`
  - Answer: It is a table in the zulip database, so its product and allowance are PostgreSQL 9.3's (see the Kept in line): zerver_scheduledjob, the ScheduledJob model in zerver/models.py. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design also answers: ScheduledJob table (delayed email) is kept in PostgreSQL: its product and allowance are those of PostgreSQL, which carries its load (the link between them).
- **Must messages on ScheduledJob table (delayed email) about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-sched`
  - Answer: Each message stands alone: a row is one email with its own due time. Rows are picked up without an ORDER BY, so two emails due in the same pass may go out in either order (zerver/management/commands/deliver_email.py).
- **How many copies of ScheduledJob table (delayed email) are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-sched`
  - Answer: It is kept in PostgreSQL, so it has that database's one copy and stops with it: rows waiting in zerver_scheduledjob are on the server's disk, nothing takes over, and they are lost only if the database is (see PostgreSQL's own answer).
  - The design also answers: ScheduledJob table (delayed email) is kept in PostgreSQL: it has the copies of PostgreSQL and stops when PostgreSQL stops (the link between them).

Also asked about it, under **ScheduledJob table (delayed email) → deliver_email**.

## message_sender (queue)

Settings: Provider: RabbitMQ.

> message_sender. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
> Published by Tornado for each send made over the SockJS socket (zerver/lib/socket.py on_message), with the request, its req_id and the name of the return queue (tornado_return). Consumed by five worker processes.

- **Which product is message_sender, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-sender`
  - Answer: RabbitMQ (package rabbitmq-server, no version pinned; puppet/zulip/manifests/rabbit.pp), one broker for all queues, listening on 127.0.0.1:5672 with its management listener on 127.0.0.1:55672 (puppet/zulip/files/rabbitmq/rabbitmq.config). No processor or memory allowance is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of message_sender is set to RabbitMQ.
- **Must messages on message_sender about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-sender`
  - Answer: Not kept. Five workers take requests from the one queue, so two sends from the same browser can be handled in either order; nothing in the request orders them. A message's place is fixed by the id PostgreSQL gives it on insert, and the browser matches its own echo by local_id (zerver/lib/socket.py; zerver/lib/actions.py do_send_messages).
- **How many copies of message_sender are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-sender`
  - Answer: One copy: a single RabbitMQ broker on the same server, bound to 127.0.0.1:5672 (puppet/zulip/files/rabbitmq/rabbitmq.config, puppet/zulip/manifests/rabbit.pp); no cluster or mirrored queue is configured. Queues are declared durable and messages are published with delivery_mode=2 (zerver/lib/queue.py), so what is waiting is on that server's disk and is meant to outlast a broker restart; nothing is copied elsewhere and nothing takes over. While the broker is down: a publish from a Django process is retried once after a reconnect and then raises (json_publish); a queue worker's blocking connection fails and supervisor restarts the process (autorestart=true, puppet/zulip/files/supervisor/conf.d/zulip.conf); Tornado retries the connection every 2 seconds (TornadoQueueClient._on_connection_closed). If the server's disk is lost, every waiting message is lost. A socket send that was waiting is then never answered; its status in Redis stays "received".

Also asked about it, under **message_sender → Message sender workers**, **Tornado event server (zulip-tornado) → message_sender**.

## notify_tornado, tornado_return (queue)

Settings: Provider: RabbitMQ.

> Two queues, drawn as one tile because Tornado consumes both. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
> - notify_tornado: events for clients' event queues (new messages, presence, pointer, subscriptions, ...). Published by every process that runs Django actions (zerver/lib/event_queue.py send_event): Django, the message sender workers, the activity workers, the email mirror worker. If RabbitMQ were off, the same data goes by HTTP POST to /notify_tornado.
> - tornado_return: the reply to a socket send request, published by the message sender workers (zerver/worker/queue_processors.py), consumed by respond_send_message.
> The message sender workers' publishes to both are not drawn: with Tornado's publish to message_sender they close a loop, which Munkee does not draw.

- **Which product is notify_tornado, tornado_return, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-tornado`
  - Answer: RabbitMQ (package rabbitmq-server, no version pinned; puppet/zulip/manifests/rabbit.pp), one broker for all queues, listening on 127.0.0.1:5672 with its management listener on 127.0.0.1:55672 (puppet/zulip/files/rabbitmq/rabbitmq.config). No processor or memory allowance is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of notify_tornado, tornado_return is set to RabbitMQ.
- **Must messages on notify_tornado, tornado_return about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-tornado`
  - Answer: Yes, by arrival: the thing is a client's event queue, and Tornado, the only consumer and single-threaded, appends events in the order the broker delivers them, giving each the next event id of that queue (zerver/lib/event_queue.py EventQueue.push). Events from different publishing processes are ordered only by when they reached the broker. Pointer, restart and flag events are folded into one "virtual" event per type, the latest value winning.
- **How many copies of notify_tornado, tornado_return are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-tornado`
  - Answer: One copy: a single RabbitMQ broker on the same server, bound to 127.0.0.1:5672 (puppet/zulip/files/rabbitmq/rabbitmq.config, puppet/zulip/manifests/rabbit.pp); no cluster or mirrored queue is configured. Queues are declared durable and messages are published with delivery_mode=2 (zerver/lib/queue.py), so what is waiting is on that server's disk and is meant to outlast a broker restart; nothing is copied elsewhere and nothing takes over. While the broker is down: a publish from a Django process is retried once after a reconnect and then raises (json_publish); a queue worker's blocking connection fails and supervisor restarts the process (autorestart=true, puppet/zulip/files/supervisor/conf.d/zulip.conf); Tornado retries the connection every 2 seconds (TornadoQueueClient._on_connection_closed). If the server's disk is lost, every waiting message is lost. For notify_tornado a lost message means clients miss a live event until they reload; the message itself is in PostgreSQL.

Also asked about it, under **Django app server (zulip-django) → notify_tornado, tornado_return**, **notify_tornado, tornado_return → Tornado event server (zulip-tornado)**.

## Django work queues (8) (queue)

Settings: Provider: RabbitMQ.

> Eight queues, drawn as one tile because Munkee allows five links out of Django. RabbitMQ on 127.0.0.1:5672 (puppet/zulip/manifests/rabbit.pp, files/rabbitmq/rabbitmq.config), one broker for every queue, user "zulip" (scripts/setup/configure-rabbitmq). Queues are declared durable and messages published persistent (delivery_mode=2) to the default exchange with the queue's name as routing key (zerver/lib/queue.py). A consumer acks after its callback returns and nacks on an exception.
> Each has one consumer program (puppet/zulip/files/supervisor/conf.d/zulip.conf):
> - user_activity, user_activity_interval, user_presence: the three activity workers;
> - invites: zulip-events-confirmation-emails;
> - signups: zulip-events-signups;
> - error_reports, feedback_messages: the two report workers;
> - slow_queries: zulip-events-slowqueries.
> All are published by Django; the message sender workers publish to user_activity, slow_queries and error_reports too, since they run the same request code.

- **Which product is Django work queues (8), what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@q-work`
  - Answer: RabbitMQ (package rabbitmq-server, no version pinned; puppet/zulip/manifests/rabbit.pp), one broker for all queues, listening on 127.0.0.1:5672 with its management listener on 127.0.0.1:55672 (puppet/zulip/files/rabbitmq/rabbitmq.config). No processor or memory allowance is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the provider of Django work queues (8) is set to RabbitMQ.
- **Must messages on Django work queues (8) about the same thing be applied in the order they were sent, what is that thing, and how is the order kept when several consumers, or several copies of one, take messages?** Answered. `message-order@q-work`
  - Answer: Each message stands alone on seven of the eight queues. For user_presence and the activity queues each queue has one consumer process, so events are applied in queue order, and each carries the time of the request from Django's clock, which is what gets stored (zerver/worker/queue_processors.py; zerver/lib/actions.py do_update_user_presence).
- **How many copies of Django work queues (8) are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@q-work`
  - Answer: One copy: a single RabbitMQ broker on the same server, bound to 127.0.0.1:5672 (puppet/zulip/files/rabbitmq/rabbitmq.config, puppet/zulip/manifests/rabbit.pp); no cluster or mirrored queue is configured. Queues are declared durable and messages are published with delivery_mode=2 (zerver/lib/queue.py), so what is waiting is on that server's disk and is meant to outlast a broker restart; nothing is copied elsewhere and nothing takes over. While the broker is down: a publish from a Django process is retried once after a reconnect and then raises (json_publish); a queue worker's blocking connection fails and supervisor restarts the process (autorestart=true, puppet/zulip/files/supervisor/conf.d/zulip.conf); Tornado retries the connection every 2 seconds (TornadoQueueClient._on_connection_closed). If the server's disk is lost, every waiting message is lost. 

Also asked about it, under **Django app server (zulip-django) → Django work queues (8)**, **Django work queues (8) → Activity and presence workers (3)**, **Django work queues (8) → Invitation email worker**, **Django work queues (8) → Feedback and error report workers (2)**, **Django work queues (8) → Signup worker**, **Django work queues (8) → Slow query worker**.

## Redis (cache)

Settings: Engine: Redis. Provider: Self-hosted.

**Growth ceiling.** Redis is a standalone cache (one node), so every request it handles goes to that one copy, however many copies of Message sender workers (5 copies) run. Requests come from Django app server (zulip-django), Email gateway: Postfix + email-mirror (optional), Email mirror worker, Message sender workers and Tornado event server (zulip-tornado), for Read and Send.

Answered in its question (`ready-made-part@redis`):

> Redis (package redis-server, no version pinned; puppet/zulip/manifests/redis.pp). No memory allowance: redis.conf has no maxmemory line, and appendonly is no (puppet/zulip/files/redis/redis.conf). No processor share is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.

> Redis on 127.0.0.1:6379, db 0 (puppet/zulip/files/redis/redis.conf: appendonly no, no maxmemory, no uncommented save line; zerver/lib/redis_utils.py). Nearest kind: Cache. It is not a cache of data kept elsewhere; it holds three things only it has:
> - API rate-limit history per user, keys "ratelimit:...:list|zset|block" expiring after the rule's window (zerver/lib/rate_limiter.py; RATE_LIMITING_RULES = [(60, 100)] in zproject/settings.py);
> - the status of each socket send request, "socket_req_status:<id>", 1 day (zerver/lib/socket.py, zerver/worker/queue_processors.py MessageSenderWorker);
> - missed-message reply addresses, "missed_message:<token>", 5 days, one use (zerver/lib/email_mirror.py).
> Written by Django, Tornado, the message sender workers, the email gateway, the email mirror worker and (for zulip.com realms) the missed-message email worker; Munkee names one writer.

- **Which product is Redis, what processor and memory allowance does it get, and what load must it carry on that allowance?** Answered. `ready-made-part@redis`
  - Answer: Redis (package redis-server, no version pinned; puppet/zulip/manifests/redis.pp). No memory allowance: redis.conf has no maxmemory line, and appendonly is no (puppet/zulip/files/redis/redis.conf). No processor share is set. Load at the busiest: not stated in any file. The only sizing the docs give is for the whole server: at least 2 CPUs, 4 GB of RAM and 100 GB of disk (README.prod.md), shared by every part.
  - The design's settings say: the engine of Redis is set to Redis; the provider of Redis is set to Self-hosted.
- **How old may an entry in Redis be, is it removed when what it copies changes or left to run out, and how long is Redis waited for before the store behind it is asked instead?** Answered. `cache-contract@redis`
  - Answer: Redis is drawn as a cache (the nearest kind) but copies nothing: no store stands behind it, so there is nothing to fall back to and nothing to invalidate. Its entries are left to run out by their own expiry: rate-limit lists and sets after the rule's window (60 s by default), a manual block after the seconds given, socket request status after 1 day, missed-message addresses after 5 days (zerver/lib/rate_limiter.py, zerver/lib/socket.py, zerver/lib/email_mirror.py). No wait is set on the client (redis.StrictRedis(host, port, db=0) in zerver/lib/redis_utils.py). If Redis is unreachable, rate-limited API calls and socket sends raise errors; there is no fallback path in the code.

## Amazon S3 buckets (alternative to the local directory) (object-store)

Settings: Provider: Amazon S3.

> The alternative to the local directory: when LOCAL_UPLOADS_DIR is None, zerver/lib/upload.py stores files in the S3 bucket S3_AUTH_UPLOADS_BUCKET and avatars in S3_AVATAR_BUCKET with boto, using S3_KEY and S3_SECRET_KEY. Django then answers /user_uploads/<realm>/<file> with a redirect to a URL signed for 15 seconds (get_signed_upload_url; zerver/views/__init__.py get_uploaded_file). The settings template says to contact Zulip Support to use it, so it is off in a default install.
> Django reads and writes it too; only the email mirror worker's link could be drawn.

- **How many copies of Amazon S3 buckets (alternative to the local directory) are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@s3`
  - Answer: Not decided in this version: the copies are Amazon S3's own and the tree says nothing about them. The code names two buckets and one key pair (S3_AUTH_UPLOADS_BUCKET, S3_AVATAR_BUCKET, S3_KEY, S3_SECRET_KEY; zerver/lib/upload.py) and has no retry or fallback: when S3 does not answer, an upload request or an attachment in an email fails with the boto error.

Also asked about it, under **The whole design**.

## Local uploads directory (object-store)

Settings: Provider: Local disk directory /home/zulip/uploads.

> A directory on the server's disk, not an object store (nearest kind): LOCAL_UPLOADS_DIR = "/home/zulip/uploads" (zproject/local_settings_template.py). zerver/lib/upload.py writes files/<realm id>/<0-ff>/<random>/<name> and avatars/<hash>.png and .original (avatars resized to 100x100). nginx serves them straight from disk at /user_uploads and /user_avatars with nosniff and a fixed list of types (sites-available/zulip-enterprise, uploads.types); no login is checked there, the random path is the only protection.
> Written mainly by Django (json_upload_file, json_set_avatar in zerver/views/__init__.py), which Munkee's five links leave no room to draw; the writer drawn is the email mirror worker (attachments).

- **How many copies of Local uploads directory are kept and where, is each copied synchronously or asynchronously, and when the one in charge stops, what happens to writes and reads and which writes may be lost?** Answered. `primary-stops@uploads`
  - Answer: One copy: a directory on the server's own disk, /home/zulip/uploads (LOCAL_UPLOADS_DIR in zproject/local_settings_template.py; written by zerver/lib/upload.py write_local_file). Nothing copies it. While the server is down, files can be neither stored nor served; if the disk is lost, every upload and avatar is lost. Messages keep their links to the missing files.

Also asked about it, under **The whole design**.

## Apple Push Notification service (external API)

Settings: Provider: Apple Push Notification service (APNs).

> Apple's push service, reached with apns-client over a long-lived TLS session using the certificate at APNS_CERT_FILE (zerver/lib/push_notifications.py). A second connection uses DBX_APNS_CERT_FILE for the Dropbox-signed app. APNS_SANDBOX and APNS_FEEDBACK are read from settings but not defined in zproject/settings.py or the template.

Also asked about it, under **Push notification worker**, **Push notification worker → Apple Push Notification service**.

## Google Cloud Messaging (external API)

Settings: Provider: Google Cloud Messaging (GCM).

> Google Cloud Messaging for Android, reached with gcm-client and ANDROID_GCM_API_KEY (zerver/lib/push_notifications.py). The settings comment says GCM tokens are IP-whitelisted.

Also asked about it, under **Push notification worker**, **Push notification worker → Google Cloud Messaging**.

## IMAP mailbox (external API)

Settings: Provider: IMAP server named by EMAIL_GATEWAY_IMAP_SERVER.

> Only in polling mode: the mailbox that receives mail for EMAIL_GATEWAY_PATTERN. email-mirror connects with Twisted IMAP4 over SSL to EMAIL_GATEWAY_IMAP_SERVER:EMAIL_GATEWAY_IMAP_PORT (993), logs in as EMAIL_GATEWAY_LOGIN, reads EMAIL_GATEWAY_IMAP_FOLDER (INBOX), and flags processed messages deleted (zerver/management/commands/email-mirror.py).

Also asked about it, under **Email gateway: Postfix + email-mirror (optional) → IMAP mailbox**.

## Outgoing SMTP server (external API)

Settings: Provider: SMTP server named by EMAIL_HOST.

> The site's own outgoing mail server: EMAIL_HOST (template default smtp.gmail.com), EMAIL_PORT 587, EMAIL_USE_TLS True, EMAIL_HOST_USER, password from the secrets file (zproject/local_settings_template.py, zproject/settings.py). With no EMAIL_HOST Django's dummy backend is used and nothing is sent. Django also sends through it (password reset, registration confirmation, mail to admins); that link is not drawn.

Also asked about it, under **Feedback and error report workers (2)**, **deliver_email → Outgoing SMTP server**, **Invitation email worker → Outgoing SMTP server**, **Missed-message email worker → Outgoing SMTP server**, **Feedback and error report workers (2) → Outgoing SMTP server**.

## Twitter API (external API)

Settings: Provider: Twitter REST API.

> Called while a message containing a tweet link is rendered (zerver/lib/bugdown/__init__.py fetch_tweet_data, python-twitter api.GetStatus) with a 3 s limit; results are cached for good in the database cache table third_party_api_results. Skipped unless the four TWITTER_* keys are set (empty in zproject/local_settings_template.py). Django calls it the same way for sends that arrive by HTTPS; that link is not drawn (five links).

Also asked about it, under **Message sender workers → Twitter API**.

## zulip.com deployments API (external API)

Settings: Provider: zulip.com (FEEDBACK_TARGET https://zulip.com/api).

> The Zulip company's own server: FEEDBACK_TARGET = "https://zulip.com/api" in production (zproject/settings.py). The workers use the bundled Python API client (api/zulip) as DEPLOYMENT_ROLE_NAME with DEPLOYMENT_ROLE_KEY and POST to deployments/report_error and deployments/feedback (zerver/worker/queue_processors.py make_feedback_client). The receiving code (zilencer) is not part of this install.

Also asked about it, under **Feedback and error report workers (2)**, **Feedback and error report workers (2) → zulip.com deployments API**.

## Django app server (zulip-django) → notify_tornado, tornado_return (link: Publishes events to notify_tornado)

- **When notify_tornado, tornado_return cannot take a message from Django app server (zulip-django), is the request refused, accepted with the message kept to be sent later, or accepted with the message possibly lost?** (with notify_tornado, tornado_return) Answered. `publish-when-queue-away@django+q-tornado`
  - Answer: Neither cleanly: the publish to notify_tornado is tried again once after reconnecting and then the exception goes up (zerver/lib/queue.py json_publish: "Failed to send to rabbitmq, trying to reconnect and send again"), so the request fails with a server error. But the change it announces is already saved: do_send_messages commits the message and receipts before send_event (zerver/lib/actions.py), so the message is stored and its live event is lost; clients see it when they next load history. The HTTP fallback to /notify_tornado is used only when USING_RABBITMQ is False (zproject/settings.py sets True). Nothing is kept to send later.

## Django app server (zulip-django) → Django work queues (8) (link: Publishes activity, invites, signups, reports)

- **When Django work queues (8) cannot take a message from Django app server (zulip-django), is the request refused, accepted with the message kept to be sent later, or accepted with the message possibly lost?** (with Django work queues (8)) Answered. `publish-when-queue-away@django+q-work`
  - Answer: Neither cleanly: the publish to the work queues is tried again once after reconnecting and then the exception goes up (zerver/lib/queue.py json_publish: "Failed to send to rabbitmq, trying to reconnect and send again"), so the request fails with a server error. For user_activity that means an API request fails although only its bookkeeping could not be queued (zerver/decorator.py update_user_activity); for invites, the invitation row is saved and its email is never queued (zerver/lib/actions.py do_invite_users). Nothing is kept to send later.

## Email gateway: Postfix + email-mirror (optional) → IMAP mailbox (link: Fetches and deletes mail (polling mode))

- **How long does Email gateway: Postfix + email-mirror (optional) wait for IMAP mailbox, how many calls to it may be waiting at once and how many a second may all copies of Email gateway: Postfix + email-mirror (optional) make together, and what becomes of the work in hand when IMAP mailbox does not answer in time?** (with IMAP mailbox) Answered. `outside-call@email-gw+imap`
  - Answer: Not decided in this version: no wait is set. The command opens one SSL connection with Twisted's IMAP4 client and no timeout (zerver/management/commands/email-mirror.py main). One call at a time; the sample cron line runs it once a minute (puppet/zulip/files/cron.d/email-mirror), and nothing stops two runs overlapping. The mailbox is read before anything is saved. When it does not answer or the login fails, the run ends (login_failed, done) and the mail stays in the mailbox for the next run: it fails in a way that can be tried again.
- **Does IMAP mailbox recognise a repeated call by an identity that Email gateway: Postfix + email-mirror (optional) sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with IMAP mailbox) Answered. `outside-repeat@email-gw+imap`
  - Answer: Neither. The mailbox is only read and then told to delete: each message is posted to Zulip first and the whole batch is flagged \Deleted afterwards (fetch, delete in zerver/management/commands/email-mirror.py). A run that stops between the two posts the same emails again on the next run; nothing in Zulip recognises the repeat. Attempts are not counted and nothing is kept of an answer beyond /var/log/zulip/email-mirror.log.

## Email gateway: Postfix + email-mirror (optional) → PostgreSQL (link: Checks the stream address, read access)

- **How old may what Email gateway: Postfix + email-mirror (optional) reads from PostgreSQL be, does Email gateway: Postfix + email-mirror (optional) keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@email-gw+postgres`
  - Answer: It reads the stream named by the address token (zerver/lib/email_mirror.py extract_and_validate). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: none is singled out in the code.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Email gateway: Postfix + email-mirror (optional) → email_mirror (link: Publishes the received email)

- **When email_mirror cannot take a message from Email gateway: Postfix + email-mirror (optional), is the request refused, accepted with the message kept to be sent later, or accepted with the message possibly lost?** (with email_mirror) Answered. `publish-when-queue-away@email-gw+q-mirror`
  - Answer: Refused. queue_json_publish tries once more after a reconnect and then raises (zerver/lib/queue.py json_publish); the email-mirror command then exits with an error while Postfix still holds the email. What Postfix does with a failed pipe (defer and retry, or bounce) is not configured in this tree (puppet/zulip/files/postfix/master.cf).

## nginx → Apache SSO login (optional) (link: Proxies /accounts/login/sso/)

Time limits: Tries again: never.

No note and no questions.

## nginx → Django app server (zulip-django) (link: FastCGI: pages, /json/*, /api/* (not events))

Time limits: Tries again: never.

> FastCGI over unix:/home/zulip/deployments/fastcgi-socket; fastcgi_buffers 1024 4k, no temp files, fastcgi_next_upstream off (zulip-include-frontend/app, upstreams).

- **How long does nginx wait for Django app server (zulip-django), and does it send a request to Django app server (zulip-django) again when the first attempt fails?** (with Django app server (zulip-django)) Answered. `gateway-wait-and-resend@nginx+django`
  - Answer: Never resent: fastcgi_next_upstream off (puppet/zulip/files/nginx/zulip-include-frontend/app), and there is one upstream anyway (unix:/home/zulip/deployments/fastcgi-socket). The wait is not decided in this version: no fastcgi_read_timeout or fastcgi_send_timeout appears in nginx.conf, fastcgi_params or the zulip-include files, so nginx's built-in default applies, which the tree does not state. A failed or timed-out attempt is answered with /static/html/5xx.html.

## nginx → Tornado event server (zulip-tornado) (link: Proxies event long-polls and /sockjs)

Time limits: Tries again: never.

> HTTP/1.1 to localhost:9993 with keepalive; proxy_buffering off, proxy_read_timeout 1200 s, WebSocket upgrade headers for /sockjs, X-Real-IP, proxy_next_upstream off (zulip-include-common/proxy_longpolling, location-sockjs).

- **How long does nginx wait for Tornado event server (zulip-tornado), and does it send a request to Tornado event server (zulip-tornado) again when the first attempt fails?** (with Tornado event server (zulip-tornado)) Answered. `gateway-wait-and-resend@nginx+tornado`
  - Answer: 1,200,000 ms: proxy_read_timeout 1200 in puppet/zulip/files/nginx/zulip-include-common/proxy_longpolling, far longer than Tornado's own 45 to 55 s heartbeat that ends a poll. Never resent: proxy_next_upstream off (zulip-include-common/proxy). Clients re-poll themselves with the last_event_id they hold, which is how a lost poll is recovered (zerver/tornadoviews.py get_events_backend prunes up to last_event_id).

## fts_update_log table → PostgreSQL (fts_update_log table is kept in PostgreSQL)

> fts_update_log is a table in the zulip database.

## fts_update_log table → process_fts_updates (link: NOTIFY fts_update_log; drains the log)

- **How many messages from fts_update_log table may process_fts_updates work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with fts_update_log table) Answered. `consumer-pace@w-fts+q-fts`
  - Answer: One at once: a single process (puppet/zulip/files/supervisor/conf.d/zulip_db.conf, program process-fts-updates) with one database connection. One pass takes every row then in the table: "SELECT id, message_id FROM fts_update_log" with no ORDER BY and no LIMIT, then one UPDATE per row and one DELETE for the pass (puppet/zulip/files/postgresql/process_fts_updates). Any order. A pass starts on each NOTIFY, or after 30 seconds of silence. There are no groups: every message id is treated alike.
  - The design's settings say: process_fts_updates is set to 1 at once.
- **How many times, and over how long, does process_fts_updates try a message from fts_update_log table, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with fts_update_log table) Answered. `failing-message@w-fts+q-fts`
  - Answer: Not decided in this version: the script has no attempt count and no place for set-aside rows. A row is deleted only after its UPDATE ran; any database error is an uncaught exception that ends the process, supervisor starts it again (autorestart=true in zulip_db.conf) and the same rows are read again, so a row is tried without limit and one that always fails stops all search indexing. No time limit on an attempt. A person would see it only in /var/log/zulip/fts-updates.log (puppet/zulip/files/postgresql/process_fts_updates).
- **How old may a message from fts_update_log table be when process_fts_updates still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with fts_update_log table) Answered. `message-age@w-fts+q-fts`
  - Answer: No limit. Rows carry no time stamp (id, message_id only; zerver/migrations/0001_initial.py); the worker recomputes search_tsvector from the message row as it is now, so an old row does no harm. Nothing remembers handled rows: they are deleted.

## email_mirror → Email mirror worker (link: Consumes received emails)

- **How many messages from email_mirror may Email mirror worker work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with email_mirror) Answered. `consumer-pace@w-mirror+q-mirror`
  - Answer: One at once: one process (program zulip-events-email_mirror in puppet/zulip/files/supervisor/conf.d/zulip.conf) on one blocking connection. No prefetch limit is set (no basic_qos call in zerver/lib/queue.py), so the broker may hand it every waiting message; it handles them one after another in the order the broker delivers, which is the order they were queued. No groups: mail for every stream and user shares the one queue.
  - The design's settings say: Email mirror worker is set to 1 at once.
- **How many times, and over how long, does Email mirror worker try a message from email_mirror, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with email_mirror) Answered. `failing-message@w-mirror+q-mirror`
  - Answer: One attempt. QueueProcessingWorker.consume_wrapper (zerver/worker/queue_processors.py) catches any exception, logs it to /var/log/zulip/workers.log and appends the event as a JSON line to /var/log/zulip/queue_error/email_mirror.errors, then returns, so the message is acknowledged and gone from the queue. No time limit on an attempt. A person sees it through the Nagios plugin puppet/zulip/files/nagios_plugins/check_queue_worker_errors (it warns while any *.errors file exists) and can queue the lines again with "manage.py enqueue_file" (zerver/management/commands/enqueue_file.py); no file records that this was done. Mail that cannot be mapped to a stream or user is also reported to the "errors" stream (zerver/lib/email_mirror.py log_and_report).
- **How old may a message from email_mirror be when Email mirror worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with email_mirror) Answered. `message-age@w-mirror+q-mirror`
  - Answer: No limit: the queued email has no time stamp of Zulip's and the worker checks none (zerver/worker/queue_processors.py MirrorWorker). The one age that matters is kept elsewhere: a missed-message reply address lives 5 days in Redis and is used once (zerver/lib/email_mirror.py), checked by the gateway before queueing. Handled messages are not remembered.

## missedmessage_emails, missedmessage_mobile_notifications → Missed-message email worker (link: Drains missedmessage_emails every 2 min)

- **How many messages from missedmessage_emails, missedmessage_mobile_notifications may Missed-message email worker work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `consumer-pace@w-missed-email+q-missed`
  - Answer: This worker does not take messages one by one. Every 2 minutes it empties missedmessage_emails with basic_get, acknowledging each as it is read (zerver/lib/queue.py drain_queue), groups the notices by user and sends each user one email (zerver/worker/queue_processors.py MissedMessageWorker; zerver/lib/notifications.py handle_missedmessage_emails). One process (zulip-events-missedmessage_reminders in puppet/zulip/files/supervisor/conf.d/zulip.conf), so one pass at once; a pass is the whole queue, in queue order. The group is the receiving user; no user has a capped share.
  - The design's settings say: Missed-message email worker is set to 1 at once.
- **How many times, and over how long, does Missed-message email worker try a message from missedmessage_emails, missedmessage_mobile_notifications, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `failing-message@w-missed-email+q-missed`
  - Answer: One attempt, and a failure loses the whole pass: notices are acknowledged as they are drained, before any email is built, and MissedMessageWorker.start has no try block (zerver/worker/queue_processors.py), so an exception (an SMTP error, say) ends the process, supervisor restarts it, and the notices of that pass are gone. Nothing is written to queue_error for this worker and nothing is set aside.
- **How old may a message from missedmessage_emails, missedmessage_mobile_notifications be when Missed-message email worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `message-age@w-missed-email+q-missed`
  - Answer: No limit is checked. A notice carries a timestamp from Tornado's clock, taken when the notice is built (zerver/lib/event_queue.py build_offline_notification), but nothing reads it. What is checked instead is the message's state when the email is built: messages the user has read meanwhile are left out (zerver/lib/notifications.py handle_missedmessage_emails). Handled notices are not remembered; the user's last_reminder time is saved.

## missedmessage_emails, missedmessage_mobile_notifications → Push notification worker (link: Consumes missedmessage_mobile_notifications)

- **How many messages from missedmessage_emails, missedmessage_mobile_notifications may Push notification worker work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `consumer-pace@w-push+q-missed`
  - Answer: One at once: one process (zulip-events-missedmessage_mobile_notifications in puppet/zulip/files/supervisor/conf.d/zulip.conf), no prefetch limit (zerver/lib/queue.py), messages handled one after another in queue order. No groups.
  - The design's settings say: Push notification worker is set to 1 at once.
- **How many times, and over how long, does Push notification worker try a message from missedmessage_emails, missedmessage_mobile_notifications, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `failing-message@w-push+q-missed`
  - Answer: One attempt at the queue level: consume_wrapper (zerver/worker/queue_processors.py) logs an exception, appends the notice to /var/log/zulip/queue_error/missedmessage_mobile_notifications.errors and acknowledges it. handle_push_notification itself catches UserMessage.DoesNotExist and logs it (zerver/lib/actions.py). Delivery failures reported by APNs or GCM are logged, not retried from the queue. Set-aside notices are seen through check_queue_worker_errors and can be queued again with manage.py enqueue_file.
- **How old may a message from missedmessage_emails, missedmessage_mobile_notifications be when Push notification worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `message-age@w-push+q-missed`
  - Answer: No limit is checked. The notice's timestamp is Tornado's clock at the moment the notice is built (zerver/lib/event_queue.py build_offline_notification) and is not read. The worker does check that the message is still unread before pushing (zerver/lib/actions.py handle_push_notification: "if umessage.flags.read: return"). Handled notices are not remembered.

## ScheduledJob table (delayed email) → PostgreSQL (ScheduledJob table (delayed email) is kept in PostgreSQL)

> zerver_scheduledjob is a table in the zulip database.

## ScheduledJob table (delayed email) → deliver_email (link: Polls for jobs that are due)

- **How many messages from ScheduledJob table (delayed email) may deliver_email work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with ScheduledJob table (delayed email)) Answered. `consumer-pace@w-deliver+q-sched`
  - Answer: One at once: one process holding /tmp/zulip_email_deliver.lockfile (zerver/management/commands/deliver_email.py). One pass takes every row of type EMAIL whose scheduled_timestamp is not after datetime.utcnow(), with no ORDER BY and no LIMIT, sends them one after another, then sleeps 10 seconds (2 seconds when none was due). Any order. No groups.
  - The design's settings say: deliver_email is set to 1 at once.
- **How many times, and over how long, does deliver_email try a message from ScheduledJob table (delayed email), how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with ScheduledJob table (delayed email)) Answered. `failing-message@w-deliver+q-sched`
  - Answer: Not decided in this version: there is no attempt count. A row is deleted only when the send returned success; when send() returns 0 a warning is logged and the row stays, to be tried again on the next pass, without limit. An SMTP exception is not caught: the process ends, supervisor restarts it (puppet/zulip/files/supervisor/conf.d/zulip.conf, zulip-deliver-enqueued-emails) and the same rows are tried again. No time limit on an attempt, no place for rows that can never be sent, no tool to drop one (zerver/management/commands/deliver_email.py; print_email_delivery_backlog.py only lists the backlog).
- **How old may a message from ScheduledJob table (delayed email) be when deliver_email still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with ScheduledJob table (delayed email)) Answered. `message-age@w-deliver+q-sched`
  - Answer: No upper limit: a row is due once scheduled_timestamp has passed and stays due until sent. The stamp is written by the process that schedules the email, from its own clock (datetime.datetime.utcnow() + delay in zerver/lib/notifications.py send_future_email), and compared with deliver_email's clock (utcnow); all run on the one server. Sent rows are deleted, so nothing is remembered.

## message_sender → Message sender workers (link: Consumes socket send requests)

- **How many messages from message_sender may Message sender workers work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with message_sender) Answered. `consumer-pace@w-sender+q-sender`
  - Answer: Five processes (numprocs=5, program zulip-events-message_sender in puppet/zulip/files/supervisor/conf.d/zulip.conf), each handling one request at a time, so five at once. No prefetch limit is set (zerver/lib/queue.py), so the broker shares waiting requests out among the five as it chooses. Requests are taken in queue order but finish in any order across the five. No groups: all users share the queue; the only per-user limit is the API rate limit the worker applies when it runs the send (zerver/decorator.py rate_limit).
  - The design's settings say: Message sender workers is set to 1 at once.
- **How many times, and over how long, does Message sender workers try a message from message_sender, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with message_sender) Answered. `failing-message@w-sender+q-sender`
  - Answer: One attempt. A send the application refuses (bad stream, rate limit) is not a failure: the JSON error is the response, stored in Redis and returned through tornado_return (zerver/worker/queue_processors.py MessageSenderWorker). An exception is caught by consume_wrapper, logged, and the request appended to /var/log/zulip/queue_error/message_sender.errors, then acknowledged; no reply is published, so the browser gets none and its request status in Redis stays "received". No time limit on an attempt except those inside rendering (5 s Markdown, 3 s Twitter; zerver/lib/bugdown/__init__.py).
- **How old may a message from message_sender be when Message sender workers still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with message_sender) Answered. `message-age@w-sender+q-sender`
  - Answer: No limit: a queued request waits as long as it must and is sent whenever a worker takes it. Tornado stamps log_data when the socket frame arrives (zerver/lib/socket.py record_request_start_data) only to log the queue delay. The request's status is remembered in Redis for 1 day under socket_req_status:<req_id>, which a reconnecting browser can ask about (status_inquiries).

## notify_tornado, tornado_return → Tornado event server (zulip-tornado) (link: Consumes events and send replies)

> TornadoQueueClient (zerver/lib/queue.py): asynchronous pika connection on Tornado's loop; reconnects 2 s after losing the broker. It acks after the callback; there is no nack path here.

- **How many messages from notify_tornado, tornado_return may Tornado event server (zulip-tornado) work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with notify_tornado, tornado_return) Answered. `consumer-pace@tornado+q-tornado`
  - Answer: One at once: Tornado is a single-threaded process and each delivery runs to the end on its event loop (zerver/lib/queue.py TornadoQueueClient; zerver/lib/event_queue.py process_notification). No prefetch limit. Broker order, which is the order events were published. No groups; one event may fan out to many clients' in-memory queues in that one step.
- **How many times, and over how long, does Tornado event server (zulip-tornado) try a message from notify_tornado, tornado_return, how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with notify_tornado, tornado_return) Answered. `failing-message@tornado+q-tornado`
  - Answer: One attempt, with no set-aside place. TornadoQueueClient.register_consumer calls the callback and then acks; it has no try block and never nacks (zerver/lib/queue.py), so an exception leaves the message unacknowledged on the channel until the connection closes, when the broker hands it out again. Nothing counts attempts and nothing writes queue_error for Tornado.
- **How old may a message from notify_tornado, tornado_return be when Tornado event server (zulip-tornado) still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with notify_tornado, tornado_return) Answered. `message-age@tornado+q-tornado`
  - Answer: No limit: events are applied whenever they arrive. Presence and restart events carry a server time from the publisher's clock, but Tornado does not compare it. What ages out is the receiving side: a client's event queue is collected after 10 idle minutes (IDLE_EVENT_QUEUE_TIMEOUT_SECS in zerver/lib/event_queue.py) and events for a user with no queue are simply not stored.

## Django work queues (8) → Activity and presence workers (3) (link: Consumes user_activity*, user_presence)

- **How many messages from Django work queues (8) may Activity and presence workers (3) work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with Django work queues (8)) Answered. `consumer-pace@w-activity+q-work`
  - Answer: Three programs, one process each, each on its own queue (user_activity, user_activity_interval, user_presence; puppet/zulip/files/supervisor/conf.d/zulip.conf), so one at once per queue. No prefetch limit; queue order. No groups.
  - The design's settings say: Activity and presence workers (3) is set to 1 at once.
- **How many times, and over how long, does Activity and presence workers (3) try a message from Django work queues (8), how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with Django work queues (8)) Answered. `failing-message@w-activity+q-work`
  - Answer: One attempt: consume_wrapper (zerver/worker/queue_processors.py) logs the exception, appends the event to /var/log/zulip/queue_error/<queue>.errors and acknowledges it. No time limit on an attempt. Seen through check_queue_worker_errors; lines can be queued again with manage.py enqueue_file.
- **How old may a message from Django work queues (8) be when Activity and presence workers (3) still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with Django work queues (8)) Answered. `message-age@w-activity+q-work`
  - Answer: No limit. Each event carries "time" from the Django process's clock at the moment the request was handled (zerver/decorator.py update_user_activity; zerver/lib/actions.py update_user_presence), and the worker stores that time, not its own, so a late event still records when it happened. For presence, a status older than 1 minute 10 seconds is treated as stale when the next one arrives (do_update_user_presence).

## Django work queues (8) → Invitation email worker (link: Consumes invites)

- **How many messages from Django work queues (8) may Invitation email worker work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with Django work queues (8)) Answered. `consumer-pace@w-invites+q-work`
  - Answer: One at once: one process on the invites queue (program zulip-events-confirmation-emails in puppet/zulip/files/supervisor/conf.d/zulip.conf). No prefetch limit; queue order. No groups.
  - The design's settings say: Invitation email worker is set to 1 at once.
- **How many times, and over how long, does Invitation email worker try a message from Django work queues (8), how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with Django work queues (8)) Answered. `failing-message@w-invites+q-work`
  - Answer: One attempt: an exception (the SMTP send, a missing invitee) is caught by consume_wrapper (zerver/worker/queue_processors.py), logged, appended to /var/log/zulip/queue_error/invites.errors and the message acknowledged, so that invitation email is not sent unless a person queues the line again with manage.py enqueue_file.
- **How old may a message from Django work queues (8) be when Invitation email worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with Django work queues (8)) Answered. `message-age@w-invites+q-work`
  - Answer: No limit: an invitation is sent whenever the worker reaches it. The reminder it schedules is stamped by the worker's own clock (utcnow + 2 days, zerver/lib/notifications.py send_future_email). The confirmation link itself is valid for ACCOUNT_ACTIVATION_DAYS = 7 (zproject/settings.py).

## Django work queues (8) → Feedback and error report workers (2) (link: Consumes error_reports, feedback_messages)

- **How many messages from Django work queues (8) may Feedback and error report workers (2) work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with Django work queues (8)) Answered. `consumer-pace@w-reports+q-work`
  - Answer: Two programs, one process each: zulip-events-error_reports on error_reports and zulip-events-feedback_messages on feedback_messages (puppet/zulip/files/supervisor/conf.d/zulip.conf). One at once per queue, queue order, no prefetch limit, no groups.
  - The design's settings say: Feedback and error report workers (2) is set to 1 at once.
- **How many times, and over how long, does Feedback and error report workers (2) try a message from Django work queues (8), how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with Django work queues (8)) Answered. `failing-message@w-reports+q-work`
  - Answer: One attempt: consume_wrapper (zerver/worker/queue_processors.py) logs, appends to /var/log/zulip/queue_error/error_reports.errors or feedback_messages.errors and acknowledges. Underneath, the API client used for zulip.com makes up to 10 tries of its own on connection errors and 5xx answers before giving up (api/zulip/__init__.py do_api_query).
- **How old may a message from Django work queues (8) be when Feedback and error report workers (2) still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with Django work queues (8)) Answered. `message-age@w-reports+q-work`
  - Answer: No limit, and no time stamp is checked. Reports and feedback are forwarded whenever the worker reaches them; with the template's settings (no DEPLOYMENT_ROLE_KEY, ENABLE_FEEDBACK False) they are taken off the queue and dropped (zerver/worker/queue_processors.py ErrorReporter, FeedbackBot).

## Django work queues (8) → Signup worker (link: Consumes signups)

- **How many messages from Django work queues (8) may Signup worker work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with Django work queues (8)) Answered. `consumer-pace@w-signups+q-work`
  - Answer: One at once: one process on the signups queue (program zulip-events-signups in puppet/zulip/files/supervisor/conf.d/zulip.conf). No prefetch limit; queue order. No groups.
  - The design's settings say: Signup worker is set to 1 at once.
- **How many times, and over how long, does Signup worker try a message from Django work queues (8), how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with Django work queues (8)) Answered. `failing-message@w-signups+q-work`
  - Answer: One attempt: consume_wrapper (zerver/worker/queue_processors.py) logs, appends the event to /var/log/zulip/queue_error/signups.errors and acknowledges. The MailChimp call inside it, used on zulip.com only, treats code 214 (already subscribed) as success and has a 10 s timeout.
- **How old may a message from Django work queues (8) be when Signup worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with Django work queues (8)) Answered. `message-age@w-signups+q-work`
  - Answer: No limit. The event carries OPTIN_TIME from Django's clock (zerver/views/__init__.py) for the mailing list only. The welcome emails are scheduled from the worker's clock: one hour later and the next day at 15:00 UTC (zerver/lib/notifications.py enqueue_welcome_emails).

## Django work queues (8) → Slow query worker (link: Drains slow_queries every minute)

- **How many messages from Django work queues (8) may Slow query worker work on at once, how many does it take in one pass, is the oldest waiting message served first, and what is the most that one group (a tenant, a zone, a key) may have of a pass?** (with Django work queues (8)) Answered. `consumer-pace@w-slow+q-work`
  - Answer: Not one by one: once a minute the worker empties slow_queries with basic_get, acknowledging each line as it is read (zerver/worker/queue_processors.py SlowQueryWorker.process_one_batch; zerver/lib/queue.py drain_queue). One process (zulip-events-slowqueries), one pass is the whole queue, in queue order. No groups.
  - The design's settings say: Slow query worker is set to 1 at once.
- **How many times, and over how long, does Slow query worker try a message from Django work queues (8), how long may one attempt hold it and where are attempts counted, and where does a message go that can never succeed?** (with Django work queues (8)) Answered. `failing-message@w-slow+q-work`
  - Answer: No retry: lines are acknowledged when drained. On this install ERROR_BOT is None (zproject/settings.py), so the batch is then dropped. Where ERROR_BOT is set, an exception while posting the summary ends the process (no try block in start) and that batch is lost.
- **How old may a message from Django work queues (8) be when Slow query worker still acts on it, which part's clock stamps it and at what moment, and what happens to one that is older?** (with Django work queues (8)) Answered. `message-age@w-slow+q-work`
  - Answer: No limit and no stamp is checked; each line is a log string with its own timing text (zerver/middleware.py write_log_line). Nothing is remembered.

## Tornado event server (zulip-tornado) → PostgreSQL (link: Reads sessions, users, messages (fallback), read access)

- **How old may what Tornado event server (zulip-tornado) reads from PostgreSQL be, does Tornado event server (zulip-tornado) keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@tornado+postgres`
  - Answer: It reads the session and user when a socket authenticates (zerver/lib/socket.py get_user_profile), the user behind an API key, and a message when it is not in the event it received (zerver/lib/event_queue.py get_message_by_id_dbwarn). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: the session at socket sign-in, read from django_session directly.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Tornado event server (zulip-tornado) → missedmessage_emails, missedmessage_mobile_notifications (link: Publishes missed-message notices)

- **When missedmessage_emails, missedmessage_mobile_notifications cannot take a message from Tornado event server (zulip-tornado), is the request refused, accepted with the message kept to be sent later, or accepted with the message possibly lost?** (with missedmessage_emails, missedmessage_mobile_notifications) Answered. `publish-when-queue-away@tornado+q-missed`
  - Answer: Accepted, with the message kept and sent later, in Tornado's memory. If the channel is not open, TornadoQueueClient.ensure_queue stores the publish as a callback and runs it when the connection is open again, retrying the connection every 2 seconds (zerver/lib/queue.py). There is no bound on how many may wait, and they are lost if Tornado stops first. The notice is for a private message or mention to an idle user (zerver/lib/event_queue.py).

## Tornado event server (zulip-tornado) → message_sender (link: Publishes socket send requests)

> Publishing from Tornado before the broker connection is open is deferred until it opens (TornadoQueueClient.ensure_queue).

- **When message_sender cannot take a message from Tornado event server (zulip-tornado), is the request refused, accepted with the message kept to be sent later, or accepted with the message possibly lost?** (with message_sender) Answered. `publish-when-queue-away@tornado+q-sender`
  - Answer: Accepted, with the message kept and sent later, in Tornado's memory. If the channel is not open, TornadoQueueClient.ensure_queue stores the publish as a callback and runs it when the connection is open again, retrying the connection every 2 seconds (zerver/lib/queue.py). There is no bound on how many may wait, and they are lost if Tornado stops first. The socket frame was already acknowledged to the browser and marked "received" in Redis (zerver/lib/socket.py).

## Activity and presence workers (3) → PostgreSQL (link: Writes activity, intervals and presence, read access)

- **How old may what Activity and presence workers (3) reads from PostgreSQL be, does Activity and presence workers (3) keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-activity+postgres`
  - Answer: It reads the user and client rows for each event (zerver/worker/queue_processors.py). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: none is singled out in the code.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## deliver_email → PostgreSQL (link: Reads due jobs, deletes sent ones, read access)

- **How old may what deliver_email reads from PostgreSQL be, does deliver_email keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-deliver+postgres`
  - Answer: No copy: every read goes to PostgreSQL, the one primary, so what it reads is current. It reads ScheduledJob rows that are due (zerver/management/commands/deliver_email.py). No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Reads that must show its own latest change: none; it works from whatever rows exist at each pass.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## deliver_email → Outgoing SMTP server (link: Sends the queued emails)

- **How long does deliver_email wait for Outgoing SMTP server, how many calls to it may be waiting at once and how many a second may all copies of deliver_email make together, and what becomes of the work in hand when Outgoing SMTP server does not answer in time?** (with Outgoing SMTP server) Answered. `outside-call@w-deliver+smtp`
  - Answer: Not decided in this version: no wait is set (no EMAIL_TIMEOUT in zproject/settings.py or zproject/local_settings_template.py; Django's SMTP backend is used as it comes). One call at a time from the one process, no rate limit. The send is made before the row is deleted: the job row stays in PostgreSQL until the server accepted the email (zerver/management/commands/deliver_email.py), so work in hand fails in a way that is tried again on the next pass.
- **Does Outgoing SMTP server recognise a repeated call by an identity that deliver_email sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Outgoing SMTP server) Answered. `outside-repeat@w-deliver+smtp`
  - Answer: Neither: nothing identifying the job is sent with the email and the server cannot be asked. A crash after the server accepted an email and before the row was deleted sends it twice; the command's docstring warns of multiple sends if it runs on more than one machine. Further attempts are unlimited (the row stays until sent); no answer means never; only success is kept, by deleting the row (zerver/management/commands/deliver_email.py).

## process_fts_updates → PostgreSQL (link: Updates search_tsvector, deletes log rows, read access)

- **How old may what process_fts_updates reads from PostgreSQL be, does process_fts_updates keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-fts+postgres`
  - Answer: No copy: every read goes to PostgreSQL, the one primary, so what it reads is current. It reads fts_update_log and the message rows it names (puppet/zulip/files/postgresql/process_fts_updates). No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Reads that must show its own latest change: none; it works from whatever rows exist at each pass.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Invitation email worker → PostgreSQL (link: Reads invitee, referrer, confirmation, read access)

- **How old may what Invitation email worker reads from PostgreSQL be, does Invitation email worker keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-invites+postgres`
  - Answer: It reads the PreregistrationUser, the referrer and the confirmation link (zerver/worker/queue_processors.py ConfirmationEmailWorker). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: none is singled out in the code.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Invitation email worker → Outgoing SMTP server (link: Sends the invitation email)

- **How long does Invitation email worker wait for Outgoing SMTP server, how many calls to it may be waiting at once and how many a second may all copies of Invitation email worker make together, and what becomes of the work in hand when Outgoing SMTP server does not answer in time?** (with Outgoing SMTP server) Answered. `outside-call@w-invites+smtp`
  - Answer: Not decided in this version: no wait is set (no EMAIL_TIMEOUT; Django's SMTP backend, confirmation/models.py send_confirmation). One call at a time. The email is sent inside the handling of the queued invite, after the PreregistrationUser row was saved by Django. When the server does not answer, the exception is caught by the worker's wrapper, logged and written to /var/log/zulip/queue_error/invites.errors, and the invite is acknowledged: it goes on without that email (zerver/worker/queue_processors.py).
- **Does Outgoing SMTP server recognise a repeated call by an identity that Invitation email worker sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Outgoing SMTP server) Answered. `outside-repeat@w-invites+smtp`
  - Answer: Neither. One attempt per queued invite; nothing is resent unless a person queues the saved line again (manage.py enqueue_file). Nothing of the server's answer is kept; the Confirmation row records that a link was issued (confirmation/models.py), not that mail was accepted.

## Email mirror worker → PostgreSQL (link: Writes the message built from the email, read access)

- **How old may what Email mirror worker reads from PostgreSQL be, does Email mirror worker keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-mirror+postgres`
  - Answer: It reads the stream or the user and recipient the email is for (zerver/lib/email_mirror.py). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: none is singled out in the code.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Missed-message email worker → PostgreSQL (link: Reads messages, writes last_reminder, read access)

- **How old may what Missed-message email worker reads from PostgreSQL be, does Missed-message email worker keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-missed-email+postgres`
  - Answer: It reads the missed messages, their senders and recipients, and whether each was read (zerver/lib/notifications.py handle_missedmessage_emails). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: whether the message has been read since the notice was queued, which is read from PostgreSQL at that moment.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Missed-message email worker → Outgoing SMTP server (link: Sends missed-message emails)

- **How long does Missed-message email worker wait for Outgoing SMTP server, how many calls to it may be waiting at once and how many a second may all copies of Missed-message email worker make together, and what becomes of the work in hand when Outgoing SMTP server does not answer in time?** (with Outgoing SMTP server) Answered. `outside-call@w-missed-email+smtp`
  - Answer: Not decided in this version: no wait is set (no EMAIL_TIMEOUT; msg.send() in zerver/lib/notifications.py do_send_missedmessage_events). One call at a time, one email per user per 2-minute pass. The call is made after the notices were taken off the queue and before last_reminder is saved. When the server does not answer the exception ends the worker and the pass's remaining notices are lost: it goes on without that part.
- **Does Outgoing SMTP server recognise a repeated call by an identity that Missed-message email worker sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Outgoing SMTP server) Answered. `outside-repeat@w-missed-email+smtp`
  - Answer: Neither. No attempt is repeated (the notices are already acknowledged), and nothing of the answer is kept except user_profile.last_reminder after a send (zerver/lib/notifications.py).

## Push notification worker → Apple Push Notification service (link: Sends iOS push notifications)

Time limits: Tries again: up to 1 more time.

- **How long does Push notification worker wait for Apple Push Notification service, how many calls to it may be waiting at once and how many a second may all copies of Push notification worker make together, and what becomes of the work in hand when Apple Push Notification service does not answer in time?** (with Apple Push Notification service) Answered. `outside-call@w-push+apns`
  - Answer: Not decided in this version: no wait is set on a send; a long-lived apns-client Session keeps one connection per certificate (zerver/lib/push_notifications.py). One call at a time from the one worker, no rate limit. The push is made after the message was saved, from the queued notice. When APNs does not take it the worker logs "Failed to send push notification" and returns: it goes on without that part.
- **Does Apple Push Notification service recognise a repeated call by an identity that Push notification worker sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Apple Push Notification service) Answered. `outside-repeat@w-push+apns`
  - Answer: Neither: the notification carries no identity of its own beyond the device token and message id in its payload. One further attempt is made when the client library says a retry is needed (ret.needs_retry(), ret.retry()). An answer with code 8 (invalid token) means never: the PushDeviceToken row is deleted. Other failures are only logged. check_apns_feedback (manage.py check_apns_tokens, not scheduled by any file here) removes tokens Apple reports as gone.
  - The design's settings say: further attempts allowed from Push notification worker to Apple Push Notification service: 1.

## Push notification worker → Google Cloud Messaging (link: Sends Android push notifications)

Time limits: Tries again: never.

- **How long does Push notification worker wait for Google Cloud Messaging, how many calls to it may be waiting at once and how many a second may all copies of Push notification worker make together, and what becomes of the work in hand when Google Cloud Messaging does not answer in time?** (with Google Cloud Messaging) Answered. `outside-call@w-push+gcm`
  - Answer: Not decided in this version: no wait is set (gcmclient.GCM(...).send in zerver/lib/push_notifications.py). One call at a time for all of a user's Android devices together, no rate limit. Made after the message was saved. A failure is logged and the worker moves on: it goes on without that part.
- **Does Google Cloud Messaging recognise a repeated call by an identity that Push notification worker sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Google Cloud Messaging) Answered. `outside-repeat@w-push+gcm`
  - Answer: Neither on Zulip's side. No further attempt: "GCM: delivery needs a retry but ignoring" (a TODO in send_android_push_notification). Answers that mean never: not_registered deletes the PushDeviceToken; a canonical id replaces or drops the old token. Successes and failures are logged only.

## Push notification worker → PostgreSQL (link: Reads message and device tokens, read access)

- **How old may what Push notification worker reads from PostgreSQL be, does Push notification worker keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-push+postgres`
  - Answer: It reads the UserMessage row, the message and the user's device tokens (zerver/lib/actions.py handle_push_notification). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: whether the message has been read since the notice was queued, which is read from PostgreSQL at that moment.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Feedback and error report workers (2) → Outgoing SMTP server (link: Feedback by email (FEEDBACK_EMAIL))

- **How long does Feedback and error report workers (2) wait for Outgoing SMTP server, how many calls to it may be waiting at once and how many a second may all copies of Feedback and error report workers (2) make together, and what becomes of the work in hand when Outgoing SMTP server does not answer in time?** (with Outgoing SMTP server) Answered. `outside-call@w-reports+smtp`
  - Answer: Not decided in this version: no wait is set (EmailMessage.send() in zerver/worker/queue_processors.py FeedbackBot.consume). One call at a time. Used only when ENABLE_FEEDBACK is on and FEEDBACK_EMAIL is set. On failure the wrapper logs it, saves the event to /var/log/zulip/queue_error/feedback_messages.errors and acknowledges: it goes on without that part.
- **Does Outgoing SMTP server recognise a repeated call by an identity that Feedback and error report workers (2) sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Outgoing SMTP server) Answered. `outside-repeat@w-reports+smtp`
  - Answer: Neither. One attempt; nothing is kept of the answer.

## Feedback and error report workers (2) → zulip.com deployments API (link: Forwards error reports and feedback)

- **How long does Feedback and error report workers (2) wait for zulip.com deployments API, how many calls to it may be waiting at once and how many a second may all copies of Feedback and error report workers (2) make together, and what becomes of the work in hand when zulip.com deployments API does not answer in time?** (with zulip.com deployments API) Answered. `outside-call@w-reports+zulip-com`
  - Answer: The bundled API client waits up to 90 seconds for each HTTPS request (timeout=90 in api/zulip/__init__.py do_api_query). One call at a time from each of the two workers; no rate is set. The call is made from the queue, after whatever caused the report. When zulip.com does not answer, the client tries again up to 10 times, then the wrapper logs the failure, saves the event to queue_error and acknowledges it: it goes on without that part.
- **Does zulip.com deployments API recognise a repeated call by an identity that Feedback and error report workers (2) sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with zulip.com deployments API) Answered. `outside-repeat@w-reports+zulip-com`
  - Answer: Neither: the report carries no identity and cannot be asked about. Up to 10 attempts by the client on connection errors and 5xx answers, about a second or more apart (api/zulip/__init__.py RandomExponentialBackoff, retry_on_errors); a 4xx answer is returned as the result and not retried. Nothing of the answer is kept.

## Message sender workers → PostgreSQL (link: Writes messages and receipts, read access)

- **How old may what Message sender workers reads from PostgreSQL be, does Message sender workers keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-sender+postgres`
  - Answer: It reads the sender, stream, subscribers and realm for each send (zerver/lib/actions.py check_message, do_send_messages). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: none is singled out in the code.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Message sender workers → fts_update_log table (link: Message rows logged by trigger)

> Not a publish call: the insert into zerver_message fires the trigger that adds the fts_update_log row in the same transaction (zerver/migrations/0001_initial.py).

## Message sender workers → Twitter API (link: Fetches tweets for inline previews)

Time limits: Timeout: 3000 ms. Tries again: never.

- **How long does Message sender workers wait for Twitter API, how many calls to it may be waiting at once and how many a second may all copies of Message sender workers make together, and what becomes of the work in hand when Twitter API does not answer in time?** (with Twitter API) Answered. `outside-call@w-sender+twitter`
  - Answer: 3 seconds: timeout(3, api.GetStatus, tweet_id) in zerver/lib/bugdown/__init__.py, inside the 5-second limit on rendering one message. One call at a time per worker process, so at most five at once from these workers; no rate is set, and Twitter's own rate limit (error code 88) is handled as a failure. The call is made before the message is saved, while its Markdown is rendered. When Twitter does not answer in time the tweet link is left as a plain link: it goes on without that part.
  - The design's settings say: Message sender workers waits 3000 ms for Twitter API.
- **Does Twitter API recognise a repeated call by an identity that Message sender workers sends with it, can it be asked what became of an earlier call, and which of its answers mean that a call can never succeed?** (with Twitter API) Answered. `outside-repeat@w-sender+twitter`
  - Answer: The call only reads, so a repeat changes nothing. A fetched tweet is cached without expiry in the database cache table third_party_api_results (cache_with_key(..., cache_name="database"); zproject/settings.py CACHES['database']). No further attempt for the same message. Code 34 (no such tweet) means never and is cached as None; codes 88 and 130 and a timeout are not cached, so the next message with that link asks again.

## Signup worker → PostgreSQL (link: Deletes queued reminders for the address, read access)

- **How old may what Signup worker reads from PostgreSQL be, does Signup worker keep a copy of its own and how does that copy follow changes, how long may a read take while writes are at their heaviest, and which reads must show the caller's own latest change?** (with PostgreSQL) Answered. `read-promise@w-signups+postgres`
  - Answer: It reads the user profile for the welcome email (zerver/lib/notifications.py enqueue_welcome_emails). Reads go to the one primary (there is no replica), so a database read is current; but Django's model lookups first try memcached, a copy of what was read lately, filled on a miss: users by id or email for up to 7 days, streams, recipients, and rendered messages for 1 day (zerver/lib/cache.py). Those entries follow changes because the process that saves a row flushes or rewrites its key in the same code path (flush_user_profile and the other hooks), not by expiry alone; nothing tracks a position in a change log. No time limit is set on a read: there is no statement_timeout in puppet/zulip/files/postgresql/postgresql.conf.template and none in zproject/settings.py DATABASES (statements over 500 ms are only logged, log_min_duration_statement = 500). Must be up to date: none is singled out in the code.
  - The design's settings say: Read replicas of PostgreSQL: 0; Copies of PostgreSQL: None.

## Read → nginx (lane entry)

> HTTPS on 443 (TLS 1.0 to 1.2); port 80 redirects. Browsers, the desktop and mobile apps and API clients.

## Send → Email gateway: Postfix + email-mirror (optional) (lane entry)

> SMTP to Postfix on port 25, or mail left in the IMAP mailbox. Only when the email gateway is set up (EMAIL_GATEWAY_PATTERN).

## Send → nginx (lane entry)

> HTTPS on 443. Also webhooks from outside services and bots using the API bindings in api/.
