#!/usr/bin/env bash
# Mide el peso real (comprimido y no) de una página de anunciante y de una búsqueda
# de la Ad Library leídas por HTTP/2 con la cookie rd_challenge. Solo lecturas.
# Autocontenido: resuelve el challenge acá mismo.
set -u
W=$(mktemp -d)
cd "$W" || exit 1
UA="Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36"
NAV=(-H "accept: text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8" -H "accept-language: es-419,es;q=0.9" -H "sec-fetch-dest: document" -H "sec-fetch-mode: navigate" -H "sec-fetch-site: none" -H "upgrade-insecure-requests: 1")
SU='https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=MX&q=mopa%20giratoria&search_type=keyword_unordered&media_type=all'
curl -s --http2 -o g1.html -m 25 -A "$UA" "${NAV[@]}" -w "challenge: get1 %{http_code}\n" "$SU"
P=$(grep -o "/__rd_verify_[^'\"]*" g1.html | head -1)
CK=$(curl -s --http2 -D - -o /dev/null -m 25 -A "$UA" -X POST -H "content-length: 0" -H "accept: */*" -H "referer: $SU" -H "origin: https://www.facebook.com" -H "sec-fetch-site: same-origin" -H "sec-fetch-mode: cors" -H "sec-fetch-dest: empty" "https://www.facebook.com$P" | grep -i "^set-cookie: rd_challenge" | sed 's/^[Ss]et-[Cc]ookie: //; s/;.*//')
echo "cookie: ${CK:0:22}…"
NAV+=(-H "cookie: $CK")
PU='https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=CO&is_targeted_country=false&media_type=all&search_type=page&sort_data%5Bmode%5D=total_impressions&sort_data%5Bdirection%5D=desc&view_all_page_id=826896670510977'
curl -s --http2 --compressed -o pg.html -m 25 -A "$UA" "${NAV[@]}" -w "anunciante: %{http_code} %{size_download}B por la red en %{time_total}s\n" "$PU"
echo "  sin comprimir: $(wc -c < pg.html)B · ads=$(grep -o '"ad_archive_id"' pg.html | wc -l) · count=$(grep -o '"search_results_connection":{[^{]*"count":[0-9]*' pg.html | grep -o '[0-9]*$' | head -1)"
curl -s --http2 --compressed -o s.html -m 25 -A "$UA" "${NAV[@]}" -w "búsqueda: %{http_code} %{size_download}B por la red en %{time_total}s\n" "$SU"
echo "  sin comprimir: $(wc -c < s.html)B · ads=$(grep -o '"ad_archive_id"' s.html | wc -l) · páginas distintas=$(grep -o '"page_id":"[0-9]*"' s.html | sort -u | wc -l)"
