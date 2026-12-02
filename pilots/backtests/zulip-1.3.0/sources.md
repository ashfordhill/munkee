# Sources

For each tile and link of the Munkee drawing of Zulip 1.3.0, the files in the Zulip source tree (`backtest/zulip/src`) that show it. Paths are relative to that tree.

## Tiles

### nginx (`nginx`, Gateway)

- `puppet/zulip/manifests/nginx.pp`
- `puppet/zulip/manifests/app_frontend.pp`
- `puppet/zulip/manifests/voyager.pp`
- `puppet/zulip/files/nginx/nginx.conf`
- `puppet/zulip/files/nginx/sites-available/zulip-enterprise`
- `puppet/zulip/files/nginx/zulip-include-frontend/app`
- `puppet/zulip/files/nginx/zulip-include-frontend/upstreams`
- `puppet/zulip/files/nginx/zulip-include-common/proxy`
- `puppet/zulip/files/nginx/zulip-include-common/proxy_longpolling`
- `puppet/zulip/files/nginx/zulip-include-common/location-sockjs`
- `puppet/zulip/files/nginx/fastcgi_params`
- `README.prod.md`

### Django app server (zulip-django) (`django`, Service)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `manage.py`
- `zproject/urls.py`
- `zproject/settings.py`
- `zproject/wsgi.py`
- `zerver/views/__init__.py`
- `zerver/views/messages.py`
- `zerver/views/webhooks.py`
- `zerver/decorator.py`
- `zerver/middleware.py`
- `zerver/lib/actions.py`
- `zerver/lib/bugdown/__init__.py`
- `zerver/handlers.py`
- `zproject/backends.py`
- `scripts/restart-server`

### Tornado event server (zulip-tornado) (`tornado`, Service)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/management/commands/runtornado.py`
- `zerver/tornadoviews.py`
- `zerver/lib/event_queue.py`
- `zerver/lib/socket.py`
- `zerver/lib/tornado_ioloop_logging.py`
- `zproject/settings.py`
- `puppet/zulip/manifests/app_frontend.pp`

### Apache SSO login (optional) (`apache-sso`, Identity)

- `README.prod.md`
- `puppet/zulip/manifests/apache_sso.pp`
- `puppet/zulip/manifests/localhost_sso.pp`
- `puppet/zulip/files/apache/sites/zulip-sso.example`
- `puppet/zulip/files/apache/ports.conf`
- `puppet/zulip/files/nginx/zulip-include-app.d/external-sso.conf`
- `zerver/views/__init__.py`
- `zproject/backends.py`
- `scripts/restart-server`

### Local uploads directory (`uploads`, Object storage)

- `zproject/local_settings_template.py`
- `zerver/lib/upload.py`
- `puppet/zulip/files/nginx/sites-available/zulip-enterprise`
- `puppet/zulip/files/nginx/zulip-include-frontend/uploads.types`
- `zerver/views/__init__.py`

### PostgreSQL (`postgres`, Database)

- `puppet/zulip/manifests/postgres_common.pp`
- `puppet/zulip/manifests/postgres_appdb.pp`
- `puppet/zulip/manifests/voyager.pp`
- `puppet/zulip/files/postgresql/postgresql.conf.template`
- `scripts/setup/postgres-init-db`
- `scripts/setup/initialize-database`
- `zproject/settings.py`
- `zerver/models.py`
- `zerver/migrations/0001_initial.py`
- `zerver/migrations/0003_custom_indexes.py`
- `zerver/lib/db.py`
- `README.md`

### memcached (`memcached`, Cache)

- `puppet/zulip/manifests/app_frontend.pp`
- `puppet/zulip/files/memcached.conf`
- `zproject/settings.py`
- `zerver/lib/cache.py`
- `zerver/lib/cache_helpers.py`
- `zerver/management/commands/fill_memcached_caches.py`
- `scripts/restart-server`

### Redis (`redis`, Cache)

- `puppet/zulip/manifests/redis.pp`
- `puppet/zulip/files/redis/redis.conf`
- `zproject/settings.py`
- `zerver/lib/redis_utils.py`
- `zerver/lib/rate_limiter.py`
- `zerver/lib/socket.py`
- `zerver/lib/email_mirror.py`

### notify_tornado, tornado_return (`q-tornado`, Queue)

- `puppet/zulip/manifests/rabbit.pp`
- `puppet/zulip/files/rabbitmq/rabbitmq.config`
- `puppet/zulip/files/rabbitmq/rabbitmq-server`
- `scripts/setup/configure-rabbitmq`
- `zerver/lib/queue.py`
- `zerver/lib/event_queue.py`
- `zerver/management/commands/runtornado.py`
- `zerver/worker/queue_processors.py`
- `puppet/zulip/files/cron.d/rabbitmq-numconsumers`

### Django work queues (8) (`q-work`, Queue)

- `puppet/zulip/manifests/rabbit.pp`
- `puppet/zulip/files/rabbitmq/rabbitmq.config`
- `zerver/lib/queue.py`
- `zerver/worker/queue_processors.py`
- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/decorator.py`
- `zerver/lib/actions.py`
- `zerver/views/__init__.py`
- `zerver/middleware.py`
- `zerver/handlers.py`
- `puppet/zulip/files/cron.d/rabbitmq-numconsumers`

### message_sender (`q-sender`, Queue)

- `puppet/zulip/manifests/rabbit.pp`
- `zerver/lib/queue.py`
- `zerver/lib/socket.py`
- `zerver/worker/queue_processors.py`
- `puppet/zulip/files/supervisor/conf.d/zulip.conf`

### missedmessage_emails, missedmessage_mobile_notifications (`q-missed`, Queue)

- `puppet/zulip/manifests/rabbit.pp`
- `zerver/lib/queue.py`
- `zerver/lib/event_queue.py`
- `zerver/worker/queue_processors.py`
- `puppet/zulip/files/supervisor/conf.d/zulip.conf`

### Activity and presence workers (3) (`w-activity`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/lib/actions.py`

### Invitation email worker (`w-invites`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/lib/actions.py`
- `confirmation/models.py`
- `zerver/lib/notifications.py`

### Signup worker (`w-signups`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/lib/notifications.py`
- `zerver/views/__init__.py`

### Feedback and error report workers (2) (`w-reports`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/handlers.py`
- `zerver/views/__init__.py`
- `zerver/lib/actions.py`
- `zproject/settings.py`
- `zproject/local_settings_template.py`

### Slow query worker (`w-slow`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/middleware.py`
- `zproject/settings.py`

### Message sender workers (`w-sender`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/management/commands/process_queue.py`
- `zerver/lib/socket.py`
- `zerver/views/messages.py`
- `zerver/lib/actions.py`
- `zerver/lib/bugdown/__init__.py`

### Missed-message email worker (`w-missed-email`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/lib/notifications.py`
- `zerver/lib/email_mirror.py`

### Push notification worker (`w-push`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/lib/actions.py`
- `zerver/lib/push_notifications.py`

### Outgoing SMTP server (`smtp`, External API)

- `zproject/local_settings_template.py`
- `zproject/settings.py`
- `confirmation/models.py`
- `zerver/lib/notifications.py`
- `zerver/management/commands/deliver_email.py`
- `README.prod.md`

### ScheduledJob table (delayed email) (`q-sched`, Queue)

- `zerver/models.py`
- `zerver/lib/notifications.py`
- `zerver/management/commands/deliver_email.py`
- `zerver/management/commands/print_email_delivery_backlog.py`

### zulip.com deployments API (`zulip-com`, External API)

- `zproject/settings.py`
- `zerver/worker/queue_processors.py`
- `api/zulip/__init__.py`
- `zproject/local_settings_template.py`

### Twitter API (`twitter`, External API)

- `zerver/lib/bugdown/__init__.py`
- `zerver/lib/timeout.py`
- `zproject/settings.py`
- `zproject/local_settings_template.py`
- `puppet/zulip/manifests/app_frontend.pp`

### fts_update_log table (`q-fts`, Queue)

- `zerver/migrations/0001_initial.py`
- `puppet/zulip/files/postgresql/process_fts_updates`

### Apple Push Notification service (`apns`, External API)

- `zerver/lib/push_notifications.py`
- `zproject/settings.py`
- `zerver/management/commands/check_apns_tokens.py`
- `puppet/zulip/manifests/app_frontend.pp`

### Google Cloud Messaging (`gcm`, External API)

- `zerver/lib/push_notifications.py`
- `zproject/settings.py`
- `puppet/zulip/manifests/app_frontend.pp`

### deliver_email (`w-deliver`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/management/commands/deliver_email.py`
- `zerver/models.py`

### process_fts_updates (`w-fts`, Worker)

- `puppet/zulip/files/postgresql/process_fts_updates`
- `puppet/zulip/files/supervisor/conf.d/zulip_db.conf`
- `puppet/zulip/manifests/postgres_appdb.pp`

### Email gateway: Postfix + email-mirror (optional) (`email-gw`, Service)

- `zproject/local_settings_template.py`
- `zerver/management/commands/email-mirror.py`
- `zerver/lib/email_mirror.py`
- `puppet/zulip/manifests/postfix_localmail.pp`
- `puppet/zulip/files/postfix/master.cf`
- `puppet/zulip/files/postfix/virtual`
- `puppet/zulip/files/postfix/transport`
- `puppet/zulip/templates/postfix/main.cf.erb`
- `puppet/zulip/files/cron.d/email-mirror`
- `puppet/zulip/manifests/app_frontend.pp`

### email_mirror (`q-mirror`, Queue)

- `puppet/zulip/manifests/rabbit.pp`
- `zerver/lib/queue.py`
- `zerver/management/commands/email-mirror.py`
- `zerver/worker/queue_processors.py`
- `puppet/zulip/files/supervisor/conf.d/zulip.conf`

### IMAP mailbox (`imap`, External API)

- `zproject/local_settings_template.py`
- `zerver/management/commands/email-mirror.py`
- `puppet/zulip/files/cron.d/email-mirror`

### Email mirror worker (`w-mirror`, Worker)

- `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- `zerver/worker/queue_processors.py`
- `zerver/lib/email_mirror.py`
- `zerver/lib/upload.py`
- `zerver/lib/actions.py`

### Amazon S3 buckets (alternative to the local directory) (`s3`, Object storage)

- `zerver/lib/upload.py`
- `zerver/views/__init__.py`
- `zproject/settings.py`
- `zproject/local_settings_template.py`
- `puppet/zulip/manifests/app_frontend.pp`

## Entries

- **Read → nginx** (`read-nginx`): `puppet/zulip/files/nginx/sites-available/zulip-enterprise`, `README.prod.md`, `zproject/urls.py`
- **Send → nginx** (`send-nginx`): `puppet/zulip/files/nginx/sites-available/zulip-enterprise`, `zproject/urls.py`, `zerver/views/webhooks.py`, `api/zulip/__init__.py`
- **Send → Email gateway: Postfix + email-mirror (optional)** (`send-email-gw`): `zproject/local_settings_template.py`, `puppet/zulip/manifests/postfix_localmail.pp`, `puppet/zulip/files/postfix/virtual`, `zerver/management/commands/email-mirror.py`

## Links

- **nginx → Django app server (zulip-django)** (`nginx-django`, FastCGI: pages, /json/*, /api/* (not events)): `puppet/zulip/files/nginx/zulip-include-frontend/app`, `puppet/zulip/files/nginx/zulip-include-frontend/upstreams`, `puppet/zulip/files/nginx/fastcgi_params`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **nginx → Tornado event server (zulip-tornado)** (`nginx-tornado`, Proxies event long-polls and /sockjs): `puppet/zulip/files/nginx/zulip-include-frontend/app`, `puppet/zulip/files/nginx/zulip-include-frontend/upstreams`, `puppet/zulip/files/nginx/zulip-include-common/proxy_longpolling`, `puppet/zulip/files/nginx/zulip-include-common/location-sockjs`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **nginx → Apache SSO login (optional)** (`nginx-apache-sso`, Proxies /accounts/login/sso/): `puppet/zulip/files/nginx/zulip-include-app.d/external-sso.conf`, `puppet/zulip/files/nginx/zulip-include-frontend/upstreams`, `puppet/zulip/files/apache/sites/zulip-sso.example`, `README.prod.md`
- **nginx → Local uploads directory** (`nginx-uploads`, Serves /user_uploads and /user_avatars): `puppet/zulip/files/nginx/sites-available/zulip-enterprise`, `puppet/zulip/files/nginx/zulip-include-frontend/uploads.types`
- **Django app server (zulip-django) → PostgreSQL** (`django-postgres`, All application data, sessions, tweet cache): `zproject/settings.py`, `zerver/models.py`, `zerver/lib/actions.py`, `zerver/views/messages.py`
- **Django app server (zulip-django) → memcached** (`django-memcached`, Cached users, streams, messages, sessions): `zproject/settings.py`, `zerver/lib/cache.py`, `zerver/models.py`
- **Django app server (zulip-django) → Redis** (`django-redis`, API rate-limit counters): `zerver/lib/rate_limiter.py`, `zerver/decorator.py`, `zerver/lib/redis_utils.py`, `zproject/settings.py`
- **Django app server (zulip-django) → notify_tornado, tornado_return** (`django-q-tornado`, Publishes events to notify_tornado): `zerver/lib/event_queue.py`, `zerver/lib/actions.py`, `zerver/lib/queue.py`
- **Django app server (zulip-django) → Django work queues (8)** (`django-q-work`, Publishes activity, invites, signups, reports): `zerver/decorator.py`, `zerver/lib/actions.py`, `zerver/views/__init__.py`, `zerver/middleware.py`, `zerver/handlers.py`, `zerver/lib/queue.py`
- **Tornado event server (zulip-tornado) → PostgreSQL** (`tornado-postgres`, Reads sessions, users, messages (fallback)): `zerver/lib/socket.py`, `zerver/lib/event_queue.py`, `zerver/decorator.py`
- **Tornado event server (zulip-tornado) → memcached** (`tornado-memcached`, Reads cached users and messages): `zerver/lib/event_queue.py`, `zerver/lib/cache.py`, `zerver/models.py`
- **Tornado event server (zulip-tornado) → Redis** (`tornado-redis`, Socket request status, kept 1 day): `zerver/lib/socket.py`, `zerver/lib/redis_utils.py`
- **Tornado event server (zulip-tornado) → message_sender** (`tornado-q-sender`, Publishes socket send requests): `zerver/lib/socket.py`, `zerver/lib/queue.py`
- **Tornado event server (zulip-tornado) → missedmessage_emails, missedmessage_mobile_notifications** (`tornado-q-missed`, Publishes missed-message notices): `zerver/lib/event_queue.py`, `zerver/lib/queue.py`
- **Apache SSO login (optional) → PostgreSQL** (`apache-sso-postgres`, Reads the user, writes the session): `puppet/zulip/files/apache/sites/zulip-sso.example`, `zerver/views/__init__.py`, `zproject/backends.py`, `zproject/settings.py`
- **Apache SSO login (optional) → memcached** (`apache-sso-memcached`, Session and user cache): `zproject/settings.py`, `zerver/lib/cache.py`, `zproject/backends.py`
- **notify_tornado, tornado_return → Tornado event server (zulip-tornado)** (`q-tornado-tornado`, Consumes events and send replies): `zerver/management/commands/runtornado.py`, `zerver/lib/queue.py`, `zerver/lib/event_queue.py`, `zerver/lib/socket.py`
- **Django work queues (8) → Activity and presence workers (3)** (`q-work-w-activity`, Consumes user_activity*, user_presence): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **Django work queues (8) → Invitation email worker** (`q-work-w-invites`, Consumes invites): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **Django work queues (8) → Signup worker** (`q-work-w-signups`, Consumes signups): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`, `zerver/views/__init__.py`
- **Django work queues (8) → Feedback and error report workers (2)** (`q-work-w-reports`, Consumes error_reports, feedback_messages): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **Django work queues (8) → Slow query worker** (`q-work-w-slow`, Drains slow_queries every minute): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`, `zerver/lib/queue.py`
- **message_sender → Message sender workers** (`q-sender-w-sender`, Consumes socket send requests): `puppet/zulip/files/supervisor/conf.d/zulip.conf`, `zerver/worker/queue_processors.py`, `zerver/management/commands/process_queue.py`
- **missedmessage_emails, missedmessage_mobile_notifications → Missed-message email worker** (`q-missed-w-missed-email`, Drains missedmessage_emails every 2 min): `zerver/worker/queue_processors.py`, `zerver/lib/queue.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **missedmessage_emails, missedmessage_mobile_notifications → Push notification worker** (`q-missed-w-push`, Consumes missedmessage_mobile_notifications): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **Activity and presence workers (3) → PostgreSQL** (`w-activity-postgres`, Writes activity, intervals and presence): `zerver/worker/queue_processors.py`, `zerver/lib/actions.py`, `zerver/models.py`
- **Activity and presence workers (3) → memcached** (`w-activity-memcached`, Cached users, clients, presence): `zerver/models.py`, `zerver/lib/cache.py`
- **Activity and presence workers (3) → notify_tornado, tornado_return** (`w-activity-q-tornado`, Publishes presence events): `zerver/lib/actions.py`, `zerver/lib/event_queue.py`
- **Invitation email worker → PostgreSQL** (`w-invites-postgres`, Reads invitee, referrer, confirmation): `zerver/worker/queue_processors.py`, `confirmation/models.py`, `zerver/models.py`
- **Invitation email worker → Outgoing SMTP server** (`w-invites-smtp`, Sends the invitation email): `zerver/lib/actions.py`, `confirmation/models.py`
- **Invitation email worker → ScheduledJob table (delayed email)** (`w-invites-q-sched`, Reminder email due in 2 days): `zerver/worker/queue_processors.py`, `zerver/lib/notifications.py`
- **Signup worker → PostgreSQL** (`w-signups-postgres`, Deletes queued reminders for the address): `zerver/worker/queue_processors.py`, `zerver/lib/notifications.py`
- **Signup worker → ScheduledJob table (delayed email)** (`w-signups-q-sched`, Welcome and follow-up emails): `zerver/worker/queue_processors.py`, `zerver/lib/notifications.py`
- **Feedback and error report workers (2) → zulip.com deployments API** (`w-reports-zulip-com`, Forwards error reports and feedback): `zerver/worker/queue_processors.py`, `zproject/settings.py`, `api/zulip/__init__.py`
- **Feedback and error report workers (2) → Outgoing SMTP server** (`w-reports-smtp`, Feedback by email (FEEDBACK_EMAIL)): `zerver/worker/queue_processors.py`, `zproject/local_settings_template.py`
- **Message sender workers → PostgreSQL** (`w-sender-postgres`, Writes messages and receipts): `zerver/worker/queue_processors.py`, `zerver/lib/actions.py`
- **Message sender workers → memcached** (`w-sender-memcached`, Caches rendered messages): `zerver/lib/actions.py`, `zerver/lib/cache.py`
- **Message sender workers → Redis** (`w-sender-redis`, Rate limit; marks request complete): `zerver/worker/queue_processors.py`, `zerver/lib/socket.py`, `zerver/lib/rate_limiter.py`
- **Message sender workers → Twitter API** (`w-sender-twitter`, Fetches tweets for inline previews): `zerver/lib/bugdown/__init__.py`, `zerver/lib/timeout.py`
- **Message sender workers → fts_update_log table** (`w-sender-q-fts`, Message rows logged by trigger): `zerver/migrations/0001_initial.py`, `zerver/lib/actions.py`
- **Missed-message email worker → PostgreSQL** (`w-missed-email-postgres`, Reads messages, writes last_reminder): `zerver/lib/notifications.py`
- **Missed-message email worker → Outgoing SMTP server** (`w-missed-email-smtp`, Sends missed-message emails): `zerver/lib/notifications.py`, `zproject/settings.py`
- **Push notification worker → PostgreSQL** (`w-push-postgres`, Reads message and device tokens): `zerver/lib/actions.py`, `zerver/lib/push_notifications.py`, `zerver/models.py`
- **Push notification worker → Apple Push Notification service** (`w-push-apns`, Sends iOS push notifications): `zerver/lib/push_notifications.py`
- **Push notification worker → Google Cloud Messaging** (`w-push-gcm`, Sends Android push notifications): `zerver/lib/push_notifications.py`
- **ScheduledJob table (delayed email) → PostgreSQL** (`q-sched-postgres`, Kept in): `zerver/models.py`
- **ScheduledJob table (delayed email) → deliver_email** (`q-sched-w-deliver`, Polls for jobs that are due): `zerver/management/commands/deliver_email.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **fts_update_log table → PostgreSQL** (`q-fts-postgres`, Kept in): `zerver/migrations/0001_initial.py`
- **fts_update_log table → process_fts_updates** (`q-fts-w-fts`, NOTIFY fts_update_log; drains the log): `puppet/zulip/files/postgresql/process_fts_updates`, `zerver/migrations/0001_initial.py`
- **deliver_email → PostgreSQL** (`w-deliver-postgres`, Reads due jobs, deletes sent ones): `zerver/management/commands/deliver_email.py`
- **deliver_email → Outgoing SMTP server** (`w-deliver-smtp`, Sends the queued emails): `zerver/management/commands/deliver_email.py`, `zproject/settings.py`
- **process_fts_updates → PostgreSQL** (`w-fts-postgres`, Updates search_tsvector, deletes log rows): `puppet/zulip/files/postgresql/process_fts_updates`
- **Email gateway: Postfix + email-mirror (optional) → PostgreSQL** (`email-gw-postgres`, Checks the stream address): `zerver/management/commands/email-mirror.py`, `zerver/lib/email_mirror.py`
- **Email gateway: Postfix + email-mirror (optional) → Redis** (`email-gw-redis`, Marks a missed-message address used): `zerver/management/commands/email-mirror.py`, `zerver/lib/email_mirror.py`
- **Email gateway: Postfix + email-mirror (optional) → email_mirror** (`email-gw-q-mirror`, Publishes the received email): `zerver/management/commands/email-mirror.py`, `zerver/lib/queue.py`
- **Email gateway: Postfix + email-mirror (optional) → IMAP mailbox** (`email-gw-imap`, Fetches and deletes mail (polling mode)): `zerver/management/commands/email-mirror.py`, `zproject/local_settings_template.py`, `puppet/zulip/files/cron.d/email-mirror`
- **email_mirror → Email mirror worker** (`q-mirror-w-mirror`, Consumes received emails): `zerver/worker/queue_processors.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- **Email mirror worker → PostgreSQL** (`w-mirror-postgres`, Writes the message built from the email): `zerver/lib/email_mirror.py`, `zerver/lib/actions.py`
- **Email mirror worker → Redis** (`w-mirror-redis`, Reads the missed-message address): `zerver/lib/email_mirror.py`
- **Email mirror worker → Local uploads directory** (`w-mirror-uploads`, Writes email attachments): `zerver/lib/email_mirror.py`, `zerver/lib/upload.py`
- **Email mirror worker → notify_tornado, tornado_return** (`w-mirror-q-tornado`, Publishes the new-message event): `zerver/lib/email_mirror.py`, `zerver/lib/actions.py`, `zerver/lib/event_queue.py`
- **Email mirror worker → Amazon S3 buckets (alternative to the local directory)** (`w-mirror-s3`, Writes attachments when S3 is configured): `zerver/lib/email_mirror.py`, `zerver/lib/upload.py`

## Parts named in notes but not drawn

- Django's calls to Tornado over HTTP: `zerver/lib/event_queue.py`, `zerver/lib/actions.py`
- Django's writes of uploads and avatars: `zerver/views/__init__.py`, `zerver/lib/upload.py`
- Google sign-in: `zerver/views/__init__.py`, `zproject/backends.py`, `zproject/urls.py`
- LDAP: `zproject/backends.py`, `zproject/local_settings_template.py`, `zerver/management/commands/sync_ldap_user_data.py`
- The digest_emails queue and worker: `zerver/worker/queue_processors.py`, `zerver/management/commands/enqueue_digest_emails.py`, `zerver/lib/digest.py`, `puppet/zulip/files/supervisor/conf.d/zulip.conf`
- statsd: `zerver/lib/utils.py`, `zproject/settings.py`
- Camo: `puppet/zulip/manifests/camo.pp`, `scripts/setup/generate_secrets.py`, `zerver/lib/bugdown/__init__.py`
- Gravatar: `zerver/lib/avatar.py`
- Mandrill and MailChimp: `zerver/lib/mandrill_client.py`, `zerver/worker/queue_processors.py`
- Cron jobs: `puppet/zulip/files/cron.d/restart-zulip`, `puppet/zulip/files/cron.d/rabbitmq-queuesize`, `puppet/zulip/files/cron.d/rabbitmq-numconsumers`, `bin/write-rabbitmq-consumers-state-file`
- supervisord: `puppet/zulip/manifests/supervisor.pp`, `puppet/zulip/files/supervisor/supervisord.conf`
- Install and upgrade: `scripts/lib/install`, `scripts/setup/initialize-database`, `scripts/lib/upgrade-zulip-stage-2`, `scripts/restart-server`
