# Optional Moviebox-API primary, MovieBox-TUI fallback

The backend's existing `provider=moviebox` contract can use
[walterwhite-69/Moviebox-API](https://github.com/walterwhite-69/Moviebox-API)
as its **primary** metadata and source service, while retaining the pinned
`mesamirh/MovieBox-Tui` Rust integration as the **fallback**.

**Important upstream status:** As checked December 10, 2026, the proposed
Moviebox-API repository is archived, and its README explicitly warns that
MovieBox is blocking its requests. This integration does not establish that
its API works. Avoid deploying or changing the live service until a
functional, appropriately authorized upstream instance is confirmed.

## Configuration

Configure these **server-only** Render environment variables:

| Name | Purpose |
| --- | --- |
| `MOVIEBOX_PRIMARY_API_URL` | Operator-managed HTTPS origin hosting Moviebox-API (e.g., `https://your-private-api.example/`). Omit to keep the existing MovieBox-TUI-only behavior. |
| `MOVIEBOX_PRIMARY_API_TOKEN` | Optional server-to-server bearer token supported by your deployment's gateway; do not expose it in frontend JavaScript. |
| `ENABLE_STREAM_LOOKUP` | Existing gate; stream discovery still requires its existing enabled setting **and** a signed-in Supabase session. |

An arbitrary public third-party deployment is **not** configured by default.
The upstream repository itself is source code, not a reliable hosted API.
A private deployment should have HTTPS, restricted access and rate limiting.
The original upstream FastAPI code uses permissive CORS and has no built-in
authentication for its catalog routes. Add an authentication-aware proxy or
restrict network access before exposing it publicly.

## Routing

- For `provider=moviebox`, use the configured primary for search, details,
  and authenticated stream lookup.
- On primary network, status, JSON, or invalid-result errors, fall back to the
  existing MovieBox-TUI path.
- Other providers are unchanged.
- Search results retain `id: {provider: "moviebox", value: subject_id}`,
  `title`, `media_type`, `poster_url` and `year`.
- Details return the fields used by the existing web and Flutter views,
  with episode counts normalized to season/episode selection.
- Sources are normalized to the existing `releases[].mirrors[]` format,
  with provider headers preserved as metadata. Signed-cookie-dependent DASH
  entries are not presented as directly playable URLs.
- The primary selection and its token are **never passed to clients**.

## Limitations

- The primary and backup use upstream MovieBox infrastructure. Both may fail
  during the same outage, especially if upstream hosts block requests.
- The adapter does not bypass authorization, provider restrictions, expiring
  signatures or DRM, and does not guarantee source playback.
- An unavailable API cannot be repaired by a frontend timeout increase.
- The source lookup, saved titles and Continue Watching contracts do not
  change. Verify on web and Android after a successful backend build and
  an authorized test deployment.
- If primary source lookup returns no usable HTTP(S) streams, the backend
  attempts the MovieBox-TUI fallback.

## Verification

1. With `MOVIEBOX_PRIMARY_API_URL` unset, verify existing TUI responses.
2. With a controlled mock API implementing `/search`, `/detail/{id}`,
   `/episodes/{id}` and `/api/stream/{id}`, verify primary response
   normalization and failover for simulated 502/timeouts.
3. Check `GET /api/health` for the process only; it does not claim upstream
   availability.
4. Verify `GET /api/search?provider=moviebox&query=Avatar&page=1`.
5. Verify title details and season/episode selection.
6. Authenticate with a valid MovieBox session before testing `/api/streams`.
7. Validate browser and native playback using authorized sources only.
8. Confirm Render logs record primary failures without logging signed media
   URLs, cookies or bearer tokens.

Do not put `MOVIEBOX_PRIMARY_API_TOKEN` or any provider secrets in GitHub,
Cloudflare Pages frontend variables, or client-side source.
