# Phase 3 — Continue Watching across devices

## Scope

MovieBox's built-in browser video player saves playback position for movies and individual series episodes. The Home page displays **Continue Watching** cards associated with the signed-in Supabase account.

This feature **does not** track playback after opening an external player such as VLC, because the website cannot reliably read VLC's playback timeline. It does not unlock inaccessible streams, enable transcoding, or make HTTP media playable in every browser.

## Account-specific database

The Supabase project `moviebox-web` has a dedicated `public.moviebox_watch_progress` table with:

- Account user UUID
- MovieBox provider and stable media ID
- Movie/series title and optional poster
- Media type, season and episode numbers
- Playback position, duration, completion status, update time

Rows are keyed per user + provider + media ID + season + episode. RLS is enabled. Policies restrict authenticated users to reading, creating, updating, and deleting **their own** rows, using `auth.uid() = user_id`. The application does not contain a service-role key.

## Resume flow

1. Log in to MovieBox on each device using **the same account**.
2. In Explore, start a compatible movie or episode with **Play in browser**.
3. Playback position is written to Supabase about every 15 seconds, when paused, and when playback ends. Merely opening Details or VLC doesn't produce a progress record.
4. Home's Continue Watching shelf lists incomplete titles with timestamps and a progress bar. It refreshes on page load, focus and returning from the background.
5. Selecting a card uses the stored provider ID and episode numbers (not a title search). The player looks up fresh stream sources and, when supported by the video source, seeks to the saved position.
6. **Start from beginning** cancels the pending seek on that player.

A title may appear without a stream if the provider removes its playable source, requires headers, or the browser can't decode it. Seeking needs a duration and seekable media, so duration-less live streams and unsupported sources won't resume accurately. Progress may not be saved if the user closes a tab before the pending network write completes.

## Files

- `watch-progress.js`: Supabase table access, validation, save throttling, and resume seek tracking.
- `discover.js` / `discover.html`: player progress writes, exact season/episode selection, and resume/restart UI.
- `app.js` / `styles.css`: Continue Watching cards and mobile presentation.
- `tests/watch-progress.test.cjs`: regression checks.

## Verification

- [x] Table created, RLS and ownership policies verified using the Supabase project connection.
- [x] Frontend source and static progress tests passed.
- [ ] Cloudflare deploy confirms all new JavaScript and CSS files are live.
- [ ] Sign-in on desktop, watch at least 30 seconds, pause; verify progress is recorded.
- [ ] Open Home on iPhone using same account; confirm the title and position.
- [ ] Select the card, choose a stream and verify actual seek on the device.
- [ ] Test a series S1 E2 and confirm its progress is distinct from S1 E1.
- [ ] Verify finished videos disappear from Continue Watching.

**Important:** Supabase's current security advisor also reports that leaked-password protection is disabled for Auth. This is independent of the progress-table RLS rules and should be enabled in Auth security settings if available.
