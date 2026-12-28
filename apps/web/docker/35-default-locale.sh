#!/bin/sh
# Resolve the instance fallback in HTML; immutable JS bundles stay unchanged.
set -eu

LOCALE="${APP_DEFAULT_LOCALE:-en}"
case "$LOCALE" in
  en|fr|it|es|pt-BR|de|pl|nl|ja|zh-Hant|zh-Hans) ;;
  *) echo "APP_DEFAULT_LOCALE must be en, fr, it, es, pt-BR, de, pl, nl, ja, zh-Hant or zh-Hans" >&2; exit 1 ;;
esac

INDEX=/usr/share/nginx/html/index.html
PLACEHOLDER=__OPENATHLETE_DEFAULT_LOCALE__
if grep -qF "$PLACEHOLDER" "$INDEX"; then
  sed -i "s|$PLACEHOLDER|$LOCALE|g" "$INDEX"
fi
