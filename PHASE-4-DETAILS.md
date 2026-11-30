# Phase 4 — Enhanced Movie & Series Details

## Implemented in frontend
The Explore Details dialog now includes the existing MovieBox poster, year, description, rating, genres, duration, and when the provider exposes them, cast, tagline and a verified YouTube trailer. No missing metadata is invented.

- **Watch Now** opens the existing source selector and uses Supabase account authentication.
- **Saved** updates the existing movie watchlist and remains available to account sync.
- **Seasons & episodes** are expandable. Each listed episode has a Watch button that selects its real season and episode before source lookup.
- **Related titles** are chosen only from saved/currently discovered MovieBox entries of the same media type and provider. They aren't falsely represented as provider-generated recommendations.
- **Details caching:** valid metadata is cached for up to six hours in browser storage. A temporary provider failure can show previously cached metadata. Source URLs aren't part of this cache.
- The UI has mobile-specific layout rules for iPhone-sized screens.

## Known constraints
- Cast, trailers, genres and episode metadata only appear if the MovieBox details response actually supplies them. The provider's response can be incomplete.
- A details page or catalog match does not guarantee a playable stream.
- Watch Now uses fresh source lookup. VLC is still available when in-browser playback is unsupported.
- The Continue Watching real-device cross-device verification from Phase 3 remains a separate open item.

## Verification
- [x] Source syntax and 47 cross-feature source-level regression checks passed.
- [x] Failed-details Retry recovers the selected MovieBox ID.
- [x] Related-title buttons can resolve saved, recommendation and current catalog entries.
- [x] Only canonical HTTPS YouTube watch links are offered as trailers.
- [x] App-shell service worker cache incremented to v26.
- [ ] Cloudflare Pages deployment of the latest frontend confirmed.
- [ ] iPhone and desktop Details/Watch Now interactions confirmed by actual use.
- [ ] Series season/episode source lookup verified against a live catalog title.
