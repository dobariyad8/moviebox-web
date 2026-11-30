# Phase 2 — Automatic Recent Releases

Implemented November 30, 2026.

## What changed

Explore no longer uses a static array of 2026 movie and series recommendations. Instead, the Rust API adds `GET /api/recent?category=...`, returning release-metadata candidates for four shelves:

- `hollywood` — recent US movies
- `bollywood` — recent Indian movies, with a Hindi-language film index as a no-key fallback
- `indian-series` — recent Indian TV and web series
- `series` — recent US/international TV and streaming series

Only candidates that return an exact-title MovieBox-TUI search match are displayed in Explore. These are catalog listings; a matched title does **not** guarantee a stream or any viewing rights.

## Free metadata sources

1. TMDB Discover, **optional** when a `TMDB_READ_ACCESS_TOKEN` is set as a private **Render** environment variable. Uses recent dates and origin-country filters. Do not put the token in frontend files or the GitHub repository.
2. Cinemeta public `/catalog/movie/top.json` or `/catalog/series/top.json`, filtered conservatively by current release year and optional country/language data. **Top catalog** is not an exhaustive chronological release index, so it is only a best-effort fallback.
3. Wikipedia category membership for current-year Hindi-language films, where it returns no exact release date.
4. TVmaze free web schedule for recent series, where possible. Its `premiered` field refers to a show's premiere, not necessarily the most recent episode.

A `release_date` value is only displayed if the metadata source actually supplies a date. Year-only listings display the year as a catalog listing instead.

No paid service is required to attempt these free metadata sources. TMDB improves date filtering and regional accuracy, but needs the user's own free API access and compliance with its terms of service.

## Performance

- Six-hour **server-side in-memory cache** per category, using one bounded outbound client.
- Twelve-hour **browser cache**, separately for each category.
- Loads visible shelves using IntersectionObserver; off-screen shelves defer their work.
- Up to four simultaneous MovieBox title checks, and up to six recent candidates per shelf.
- MovieBox search still runs independently at the top of Explore.

The server-side cache is in memory; a Render restart clears it. Individual metadata providers can return empty data or become unavailable, and a movie discovered as a recent release can be absent from MovieBox.

## Deployment and checks

- [x] Rust source, frontend, HTML and regression tests committed.
- [x] JavaScript parsing and source-level regression checks passed.
- [ ] Backend Rust `cargo check` and `cargo test` verified by CI.
- [ ] Render deployment of the release endpoint confirmed live.
- [ ] Live `GET /api/recent?category=hollywood` and the other categories verified.
- [ ] iPhone and desktop recent-recommendation loading confirmed.
- [ ] Optional TMDB access credential configured on Render if desired.

Do not describe the feed as fully deployed or reliably returning new releases until the live backend checks are complete.
