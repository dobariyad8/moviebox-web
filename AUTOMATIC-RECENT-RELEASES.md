# Phase 2 — Automatic Recent Releases

Implemented November 30, 2026.

## Goal

Replace the previous manually curated 2026 recommendation candidates with automatically refreshed release metadata for Hollywood movies, Bollywood movies, Indian web series, and international series. Never label a title as available to watch merely because it appears in a public metadata feed.

## Pipeline

1. **Metadata discovery**: the Rust backend exposes `GET /api/recent?category=hollywood|bollywood|indian-series|series`. It fetches release candidates from public catalog services, limits the candidates, and caches each category for six hours.
2. **MovieBox verification**: Explore searches the MovieBox-TUI catalog for exact title and media-type matches, rejecting mismatched release years when both sources report one. Only verified MovieBox catalog results are rendered with Details and Watch Now.
3. **Playback**: Watch Now still calls the authenticated source lookup. A MovieBox catalog match is not proof that a valid or browser-compatible video exists.

## Metadata sources and limitations

- **TMDB (optional, recommended for precise release dates and country filters):** configure a TMDB API Read Access Token in the Render service as `TMDB_READ_ACCESS_TOKEN`, without exposing it in the frontend or GitHub. TMDB is free for eligible non-commercial usage subject to its API terms and attribution requirements. When configured, the backend searches recent releases from the past 150 days, filtering country of origin US or IN and never including dates after today.
- **Cinemeta (no API key):** discovers movies and series from its public catalog. It often exposes a year but not an exact release date or reliable origin-country metadata. The app labels these as catalog listings rather than claiming a confirmed release day.
- **TVmaze (no API key):** uses recent web-series scheduling metadata and checks the reported show country/language. This can be incomplete for Indian and international productions and covers only a subset of dates.
- **Wikipedia (no API key):** looks at the current year's Hindi-language-film category if other Bollywood metadata is insufficient. Being listed in that category does **not** verify a film has already been released; no release date is asserted.

A category can legitimately be empty when the metadata source is unavailable or MovieBox contains no exact match. Do not show invented titles or streams. With no TMDB token, especially Bollywood classification and dates may be incomplete.

## Performance and cost

- The frontend never blocks normal Explore searching on the release feed.
- Recommendation shelves start loading as they scroll into view.
- The backend caches categories for six hours; frontend verified matches are cached for 12 hours.
- At most six candidate titles per shelf are checked in MovieBox, with at most four parallel catalog checks globally and an eight-second timeout per search.
- Failed metadata calls are not permanently cached as empty recommendations.
- The Rust API uses existing Render infrastructure and free/public metadata endpoints. External providers can change availability or rate limits.

## Optional TMDB setup

1. Create a free non-commercial TMDB API account and obtain an **API Read Access Token** following [TMDB's official documentation](https://developer.themoviedb.org/docs/authentication-application).
2. Set Render service `moviebox-web-api` environment variable `TMDB_READ_ACCESS_TOKEN` to the value (never put it in GitHub, localStorage, browser JavaScript, or a screenshot).
3. Redeploy the backend if Render does not automatically redeploy after the environment change.
4. Provide TMDB attribution under its licensing conditions. The Explore page identifies its metadata sources; additional branding requirements may apply.
5. Check `/api/recent?category=bollywood` and `/api/recent?category=indian-series` responses for actual country-filtered results.

## Verification

- [x] New Rust feed module and API route committed.
- [x] Explore uses release metadata dynamically, not fixed seed titles.
- [x] MovieBox match remains mandatory before Watch Now.
- [x] Lazy loading and client cache retained.
- [x] Static and source-level regression checks completed.
- [ ] New Render backend deployment confirmed healthy with `/api/recent` responding.
- [ ] Live provider API payloads confirmed across all four categories.
- [ ] Cloudflare frontend deployment and iPhone/Android/desktop rendering confirmed.
- [ ] Optional TMDB token configured and region-specific release accuracy confirmed.

The no-key fallback is useful for discovery, but a precise, current release-date feed across all four regions is **not guaranteed** without TMDB or equivalent licensed metadata.
