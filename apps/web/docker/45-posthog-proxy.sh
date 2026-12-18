#!/bin/sh
# Hosted instance only: with POSTHOG_PROXY=eu (or us), /ingest/* reaches
# PostHog through this container, so ad blockers that refuse PostHog's own
# domains leave analytics alone. Unset, nothing is proxied: a self-hosted
# instance sends nothing to PostHog.
set -eu

[ -n "${POSTHOG_PROXY:-}" ] || exit 0

case "$POSTHOG_PROXY" in
  eu|us) ;;
  *) echo "POSTHOG_PROXY must be eu or us (got '$POSTHOG_PROXY')" >&2; exit 1 ;;
esac

API_HOST="$POSTHOG_PROXY.i.posthog.com"
ASSETS_HOST="$POSTHOG_PROXY-assets.i.posthog.com"

cat > /etc/nginx/server.d/posthog.conf <<EOF
location ^~ /ingest/static/ {
    set \$posthog_assets https://$ASSETS_HOST;
    rewrite ^/ingest/static/(.*)\$ /static/\$1 break;
    proxy_pass \$posthog_assets;
    proxy_ssl_server_name on;
    proxy_set_header Host $ASSETS_HOST;
}

location ^~ /ingest/ {
    set \$posthog_api https://$API_HOST;
    rewrite ^/ingest/(.*)\$ /\$1 break;
    proxy_pass \$posthog_api;
    proxy_ssl_server_name on;
    proxy_set_header Host $API_HOST;
    # The hosted app sits behind Cloudflare: its header carries the
    # visitor's address, which PostHog turns into a country
    proxy_set_header X-Forwarded-For \$http_cf_connecting_ip;
    # Session recordings are sent in batches
    client_max_body_size 20m;
}
EOF
echo "Web app proxying /ingest to PostHog ($POSTHOG_PROXY)"
