# MovieBox source access — automatic login sessions

Movie and series source lookup now uses **Supabase Auth session tokens**, not a manually entered or shared STREAM_ACCESS_TOKEN.

## User flow

1. Open Account & Sync, register or sign in with the MovieBox email/password account.
2. Open Explore, select a movie or series, and choose Watch Now / Find sources.
3. The frontend obtains the current Supabase session from the shared `cloud-sync.js` client and sends the session access token as an HTTP Bearer credential.
4. The Rust backend validates the token against this project's Supabase `/auth/v1/user` endpoint **on each protected request**.
5. Authorized users can see the available source listings. Provider stream availability, regional restrictions and playback codec compatibility are separate.

The frontend no longer renders a private API token field or persists the old shared token. The legacy localStorage key `moviebox-private-api-token-v1` is deleted on Explore load. Supabase automatically refreshes the login session as needed.

## Render settings

`ENABLE_STREAM_LOOKUP=true` is required to enable source discovery for authenticated users. If unset or false, `GET /api/streams` returns 501 even with a valid login. The old `STREAM_ACCESS_TOKEN` is not read by the new Rust app and should be removed from Render's environment.

The optional authorized-host HTTP movie gateway uses the same Supabase login for `POST /api/playback/prepare`, with existing `MEDIA_PROXY_ALLOWED_HOSTS` restrictions. Browser video playback uses a temporary opaque 4-hour URL issued by the gateway, because native video tags cannot attach bearer headers to their requests. These playback URLs are sensitive and should not be shared; they do **not** authorize additional source lookup.

## Security properties

- No service-role key is included in frontend or Rust source.
- Public Supabase publishable key identifies the project; it is not a private password.
- Users receive unique Supabase-managed access tokens rather than one globally shared password.
- Server calls Supabase Auth to verify user validity. Browser-provided JWT claims are not trusted without server-side verification.
- Requests without an active valid session return 401; Supabase verification downtime returns 502.
- `ENABLE_STREAM_LOOKUP` is a deliberate operator toggle, not a credential.
- Source access requires login but does **not** imply permission to access third-party copyrighted media, bypass DRM, or guarantee provider streams work.

## Verification checklist

- [x] Old manual token field and browser storage removed from source code.
- [x] `GET /api/streams` and `POST /api/playback/prepare` validate Supabase sessions server-side.
- [x] Frontend syntax and static auth regression checks.
- [ ] Render new Rust build and deployment succeed.
- [ ] Test unauthenticated GET /api/streams -> 401 (after toggle enabled).
- [ ] Sign in and confirm valid current account session can look up authorized sources.
- [ ] Verify signed-out and expired sessions are rejected.
- [ ] Test Live TV and other previously working functionality is unaffected.
- [ ] Confirm Cloudflare Pages deploys new HTML/JS and PWA cache refresh.

**Important:** Backend compilation, live deployment and real authenticated end-to-end requests are not fully verified by the source-level checks alone.
