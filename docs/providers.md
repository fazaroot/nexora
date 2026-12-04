# Provider Notes

## Binance market data

Base URL: `https://data-api.binance.vision`

Endpoints used:

- `GET /api/v3/ticker/24hr?symbol=BTCUSDT`
- `GET /api/v3/klines?symbol=BTCUSDT&interval=1h&limit=120`
- WebSocket stream: `wss://data-stream.binance.vision:443/ws/btcusdt@miniTicker`

These are public market-data endpoints. NEXORA handles HTTP 429 as a rate-limit state, caches successful responses, and marks old cache entries as stale.

## CoinGecko market-cap context

Base URL: `https://api.coingecko.com/api/v3`

Endpoints used:

- `GET /global`
- `GET /coins/markets?vs_currency=usd&ids=bitcoin,ethereum,solana&order=market_cap_desc&per_page=10&page=1&sparkline=false`

CoinGecko public access is rate-limited. If it fails, market-cap fields are shown as unavailable while Binance price/OHLCV data remains usable.

## BMKG earthquakes

Endpoints used:

- `https://data.bmkg.go.id/DataMKG/TEWS/autogempa.json`
- `https://data.bmkg.go.id/DataMKG/TEWS/gempaterkini.json`
- `https://data.bmkg.go.id/DataMKG/TEWS/gempadirasakan.json`

BMKG must be credited as the source in the application. The feeds contain the latest event and recent lists; they are not a complete historical query API. NEXORA stores fetched records locally so search/filter can work over accumulated records.

## BMKG weather

Endpoint used when configured:

- `https://api.bmkg.go.id/publik/prakiraan-cuaca?adm4=<code>`

The user must provide a valid BMKG `adm4` region code in Settings. Without it, the weather widget stays in setup mode.

## CISA Known Exploited Vulnerabilities

Endpoint used:

- `https://www.cisa.gov/sites/default/files/feeds/known_exploited_vulnerabilities.json`

NEXORA fetches the public KEV catalog on demand, filters entries locally by user keywords such as PHP, OpenSSH, Docker, or Linux Kernel, and creates deduped notifications for matching CVE IDs. KEV is a known-exploited catalog, not a complete CVE database.
