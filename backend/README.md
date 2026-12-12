# MovieBox Web API — Rust backend

This is a standalone HTTP adapter around the **actual** [MovieBox-TUI](https://github.com/mesamirh/MovieBox-Tui) Rust library, not a replacement/mock provider. It is independent of the Cloudflare Pages frontend.

## Implemented endpoints

| Route | Behavior |
| --- | --- |
| `GET /api/health` | Server health; does **not** claim provider connectivity |
| `GET /api/providers` | Registered upstream provider capabilities |
| `GET /api/search?provider=moviebox&query=example&page=1` | Calls upstream `MovieBoxService::search_typed` |
| `GET /api/details?provider=moviebox&id=...` | Calls upstream `MovieBoxService::details_typed` |
| `GET /api/streams?provider=moviebox&id=...&season=1&episode=1` | Calls upstream `ReleaseProvider::episode_streams`; **disabled until configured** |

The response shapes preserve upstream `CatalogItem`, `MediaDetails`, `ProviderCapabilities` and `Release` types. The backend does not transcode videos, proxy media, handle DRM, or guarantee browser playback. The streaming endpoint can return sensitive signed links and must be restricted to trusted callers.

## Requirements

- Rust toolchain compatible with upstream MovieBox-TUI (Rust 1.90+, subject to upstream dependencies).
- Internet connectivity for upstream providers and GitHub dependencies.
- Backend-capable hosting such as a container service. Cloudflare Pages alone does not run this native Rust server.

## Run locally

```bash
cd backend
cargo run --release
```

Then:

```bash
curl http://127.0.0.1:8080/api/health
curl 'http://127.0.0.1:8080/api/providers'
curl 'http://127.0.0.1:8080/api/search?provider=moviebox&query=example&page=1'
```

### Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Listening port |
| `FRONTEND_ORIGIN` | `https://moviebox-web-d7u.pages.dev` | The one permitted browser CORS origin |
| `STREAM_ACCESS_TOKEN` | Unset | When a strong token of at least 24 characters is set, permits stream lookup using a server-side bearer token. Keep it private. |
| `RUST_LOG` | `moviebox_web_api=info,tower_http=info` | Logging filter |

Authorized server-side callers can request source listings using an `Authorization: Bearer <token>` header. **Never expose this token in public browser code or a frontend environment variable.**

CORS is not authentication. For a public Internet deployment, add perimeter authentication and rate limits before exposing expensive provider calls.

## Container build

```bash
docker build -t moviebox-web-api ./backend
docker run --rm -p 8080:8080 -e PORT=8080 moviebox-web-api
```

This repo's `backend/Dockerfile` builds the Rust binary and serves it on `PORT`. Use a Docker-supporting host and point the build context to the `backend` folder.

## Development status

- [x] Exposes separate typed search, details and guarded release-discovery routes.
- [x] Uses the upstream Rust library directly (pinned Git revision).
- [x] Basic request validation and structured JSON errors.
- [ ] **Compile and runtime tests against the pinned upstream dependency** (not yet executed in the authoring environment).
- [ ] Backend deployment; currently **not online**.
- [ ] Strong deployment auth, rate limiting and monitoring.
- [ ] Secure browser-to-backend integration. The live frontend currently uses public metadata discovery.
- [ ] Stream quality / subtitle selection and browser playback compatibility.

### Licenses

The upstream project is available under MIT or Apache-2.0; see the source repository for original notices. This adapter is newly authored; preserve upstream attribution when redistributing third-party code.

## Watch Now integration (MovieBox Web Explore)

The frontend `discover.html` now offers Watch Now → Find sources → Select → Browser video / Open in VLC / Copy URL.

**One-time private setup:**
1. In Render Dashboard → `moviebox-web-api` → Environment, set `STREAM_ACCESS_TOKEN` to a newly generated long random value (at least 24 characters). This is unrelated to the provider credentials; it controls access to the private release-list endpoint.
2. Save and redeploy the backend.
3. In the MovieBox Explore page, open title → Details → Watch Now; manually enter the same secret into the Access token field. It is kept in memory only and cleared when the Watch dialog closes. Do not share it or put it into the repository.
4. Select season/episode (if present) → Find sources. Only provider mirrors marked `direct_file` with HTTP or HTTPS and no additional request headers offer external VLC/Copy actions. Direct HTTPS mirrors also offer browser playback.

**Limits:** The UI deliberately cannot replay requests that need special cookies, headers, short-lived signatures or a multi-step resolver. A listed mirror isn't a verified playback link. Some direct HTTP/HTTPS URLs still fail due to encoding, access restrictions, network access, or expiration. HTTP streams are intentionally not passed to the embedded player on an HTTPS website; use VLC or Copy URL instead. Browser support and VLC-app deep-link handling vary. The public API search/details routes are separate from source access; protect the service and avoid embedding secrets in shipped JavaScript.

The code should be tested on target devices after deployment; the automated Rust CI currently checks compilation and unit tests, not end-to-end playback.


## Authenticated 4KHDHub mirror resolution

A selected 4KHDHub release can be resolved on the Rust server instead of
sending its HubCloud/HubDrive landing page straight to VLC:

```http
POST /api/resolve
Authorization: Bearer <signed-in MovieBox session token>
Content-Type: application/json

{"provider":"fourkhdhub","id":"<catalog id>","season":0,"episode":0,"release_index":0,"mirror_index":0}
```

- Requires the existing `ENABLE_STREAM_LOOKUP=true` operator setting and
  normal signed-in account session; all existing source access restrictions remain.
- The server **re-fetches releases** from the 4KHDHub provider and invokes the
  pinned upstream MovieBox-TUI `FourKHdHubClient::resolve_release` with
  `ResolutionIntent::Playback`. No arbitrary user-supplied URL is accepted.
- Only an indexed provider-discovered mirror is resolved; selection indices are
  bounded, and networking has bounded execution time.
- Returns `url`, `direct_file`, `needs_headers`,
  `requires_local_relay`, `label`, and a human-readable `note`.
  Sensitive upstream HTTP request headers/cookies are **not** returned.
- For signed DASH or header-dependent sources, resolving on Render is not
  enough to replicate the local MovieBox-TUI StreamRelay; the web UI
  explains these limitations rather than claiming VLC playback will work.
- The URL may expire or remain blocked by upstream access restrictions. It
  is not cached. It is retrieved only for an authenticated user request.
- Other providers are not affected. Do not pass arbitrary URLs or media
  authentication secrets in query strings.


## Optional authorized file relay (web + iOS VLC)

For files that require only non-secret `Referer` and `User-Agent` request hints, a limited server-side relay is available **only if the operator explicitly configures trusted, authorized source hosts**. It is not enabled by default.

Set `MEDIA_PROXY_ALLOWED_HOSTS` in the Render backend environment to a comma-separated list of **exact** operator-approved media hostnames. Do not include `https://`, path prefixes, wildcards or an unverified provider's changing domain. For example, for a media server you control:

```env
MEDIA_PROXY_ALLOWED_HOSTS=video.example.com
```

Only use this with media you have permission to serve. The gateway will NOT fetch arbitrary user input, replay cookies, forward Authorization headers, rewrite HLS/DASH manifests, bypass DRM, or follow redirects. It rejects localhost/private IP DNS answers and unapproved hosts. Do not set a wildcard or enable arbitrary upstream host forwarding.

The authenticated `POST /api/resolve` 4KHDHub flow can now optionally return `relay_url: "/api/playback/file/<opaque-token>"` when the resolved source's final host is approved, the source is a direct file (not DASH/HLS), and its headers consist solely of supported non-secret hints. Only the backend stores those hints; the client receives a temporary URL without source headers.

The browser then uses the temporary URL for built-in playback or shares it with VLC on iOS, as supported by the installed VLC app. This is an **opaque, bearer-capability URL**: anyone who obtains it may access the stream until expiration. Do not log it, share it publicly, save it as a watchlist URL, or put it in analytics. Leases expire after **15 minutes**; new seek requests after expiry must re-resolve. Sessions are stored in process memory and disappear on backend restart.

The relay has a maximum of 10 concurrent streaming requests, 256 active leases, a 20-second upstream response timeout and a maximum of **12 GiB per request**. Files larger than that are refused if Content-Length is supplied, and the connection is capped otherwise. Large files can produce substantial Render bandwidth cost; test with a small authorized video first. A 1080p label is not an indication that a 12+ GiB file can be proxied.

**Limitations:** H.265/HEVC, MKV, protected DASH and devices without the VLC URL scheme remain subject to their own codec/player restrictions. The server does not implement MovieBox-TUI's local StreamRelay, cookie-authenticated DASH, or a Windows custom protocol handler. Only operator-approved sources that already permit this kind of access may use the relay. Leave `MEDIA_PROXY_ALLOWED_HOSTS` unset if not needed.
