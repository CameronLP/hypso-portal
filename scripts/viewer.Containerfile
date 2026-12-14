# HYPSO Viewer: the view-only copy of the portal (python -m portal.demo OUT --view-only) served by Caddy on port 8080.
# Built by scripts/viewer_container.sh, with the copy's folder as the build context. Static files only: no accounts,
# orders, requests or downloads, nothing written at run time.
FROM docker.io/library/caddy:2-alpine
COPY . /srv/hypso-viewer
RUN printf '%s\n' \
      '{' \
      '  admin off' \
      '}' \
      ':8080 {' \
      '  root * /srv/hypso-viewer' \
      '  encode zstd gzip' \
      '  header {' \
      '    -Server' \
      '    X-Content-Type-Options nosniff' \
      '    Referrer-Policy same-origin' \
      '    X-Robots-Tag "noindex, nofollow"' \
      '  }' \
      '  file_server' \
      '}' > /etc/caddy/Caddyfile \
 && caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
EXPOSE 8080
