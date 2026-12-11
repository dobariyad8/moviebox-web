mod auth;
mod gateway;
mod recent;
mod primary;
use std::{env, net::SocketAddr, sync::Arc};
use axum::{
    extract::{Query, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    routing::{get,post},
    Json, Router,
};
use moviebox_tui::{
    providers::{ProviderKind, ReleaseProvider, ResolutionIntent},
    service::MovieBoxService,
};
use serde::Deserialize;
use std::time::Duration;
use serde_json::{json, Value};
use tower_http::cors::{AllowOrigin, CorsLayer};
use tracing::{info, warn};

#[derive(Clone)]
struct AppState {
    service: Arc<MovieBoxService>,
    stream_lookup_enabled: bool,
    session_verifier: auth::SessionVerifier,
    primary: Option<primary::PrimaryApi>,
}

#[derive(Deserialize)]
struct SearchQuery {
    query: String,
    provider: Option<String>,
    page: Option<usize>,
}

#[derive(Deserialize)]
struct ItemQuery {
    id: String,
    provider: Option<String>,
}

#[derive(Deserialize)]
struct StreamQuery {
    id: String,
    provider: Option<String>,
    season: Option<usize>,
    episode: Option<usize>,
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ResolveRequest {
    id: String,
    provider: String,
    season: usize,
    episode: usize,
    release_index: usize,
    mirror_index: usize,
}

#[derive(Debug)]
struct ApiError(StatusCode, &'static str, String);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(json!({ "error": { "code": self.1, "message": self.2 }}))).into_response()
    }
}

type ApiResult = Result<Json<Value>, ApiError>;

fn bad_request(msg: impl Into<String>) -> ApiError {
    ApiError(StatusCode::BAD_REQUEST, "bad_request", msg.into())
}

fn provider_from(value: Option<&str>) -> Result<ProviderKind, ApiError> {
    let name = value.unwrap_or("moviebox");
    ProviderKind::parse(name).ok_or_else(|| bad_request("Unknown provider. See GET /api/providers."))
}

fn validate_episode_selection(season: usize, episode: usize) -> Result<(), ApiError> {
    if (season == 0) != (episode == 0) || season > 100 || episode > 10000 {
        return Err(bad_request("Use season=0&episode=0 for movies, or positive season and episode for series."));
    }
    Ok(())
}

fn validate_id(id: &str) -> Result<(), ApiError> {
    if id.is_empty() || id.len() > 256 || id.chars().any(|c| c.is_control()) {
        return Err(bad_request("id must contain 1-256 printable characters"));
    }
    Ok(())
}

async fn health() -> Json<Value> {
    Json(json!({
        "status": "ok",
        "name": "moviebox-web-api",
        "upstream": "mesamirh/MovieBox-Tui",
        "version": env!("CARGO_PKG_VERSION")
    }))
}

async fn providers(State(state): State<AppState>) -> Json<Value> {
    let names = ["moviebox", "fourkhdhub", "dramachi", "bdix_circleftp", "bdix_dhakaflix"];
    let providers: Vec<Value> = names
        .into_iter()
        .filter_map(|name| ProviderKind::parse(name))
        .map(|kind| json!({
            "id": kind.cache_key(),
            "name": kind.label(),
            "capabilities": state.service.capabilities(kind)
        }))
        .collect();
    Json(json!({"providers": providers}))
}

async fn search(
    State(state): State<AppState>,
    Query(q): Query<SearchQuery>,
) -> ApiResult {
    let query = q.query.trim();
    if query.chars().count() < 2 || query.chars().count() > 100 {
        return Err(bad_request("query must be 2-100 characters"));
    }
    let page = q.page.unwrap_or(1);
    if !(1..=100).contains(&page) {
        return Err(bad_request("page must be between 1 and 100"));
    }
    let provider = provider_from(q.provider.as_deref())?;
    if provider==ProviderKind::MovieBox {
        if let Some(primary)=&state.primary {
            match primary.search(query,page).await {
                Ok(items)=>return Ok(Json(json!({"query":query,"page":page,"provider":"moviebox","items":items}))),
                Err(e)=>warn!("Primary Moviebox-API search failed, using MovieBox-TUI backup: {e}"),
            }
        }
    }
    let items = state.service.search_typed(provider, query, page)
        .await.map_err(|e| {
            warn!(provider = provider.cache_key(), "search provider error: {e}");
            ApiError(StatusCode::BAD_GATEWAY, "provider_error", e.to_string())
        })?;
    Ok(Json(json!({
        "query": query,
        "page": page,
        "provider": provider.cache_key(),
        "items": items
    })))
}

async fn details(
    State(state): State<AppState>,
    Query(q): Query<ItemQuery>,
) -> ApiResult {
    validate_id(&q.id)?;
    let provider = provider_from(q.provider.as_deref())?;
    if provider==ProviderKind::MovieBox {
        if let Some(primary)=&state.primary {
            match primary.details(&q.id).await {
                Ok(item)=>return Ok(Json(json!({"provider":"moviebox","item":item}))),
                Err(e)=>warn!("Primary Moviebox-API details failed, using MovieBox-TUI backup: {e}"),
            }
        }
    }
    let item = state.service.details_typed(provider, &q.id)
        .await.map_err(|e| {
            warn!(provider = provider.cache_key(), "details provider error: {e}");
            ApiError(StatusCode::BAD_GATEWAY, "provider_error", e.to_string())
        })?;
    Ok(Json(json!({"provider": provider.cache_key(), "item": item})))
}

async fn streams(
    State(state): State<AppState>,
    headers: HeaderMap,
    Query(q): Query<StreamQuery>,
) -> ApiResult {
    validate_id(&q.id)?;
    // The operator explicitly enables source lookup on Render. No global
    // bearer token is ever distributed to users or stored in browsers.
    if !state.stream_lookup_enabled {
        return Err(ApiError(StatusCode::NOT_IMPLEMENTED, "stream_resolution_disabled",
            "Source lookup is disabled by the server operator.".into()));
    }
    state.session_verifier.verify(&headers).await.map_err(|e|
        ApiError(e.status(), "invalid_session", e.message().into())
    )?;
    let provider = provider_from(q.provider.as_deref())?;
    let season = q.season.unwrap_or(0);
    let episode = q.episode.unwrap_or(0);
    // Upstream MovieBox uses (0, 0) for standalone movies and positive
    // season/episode numbers for series. Do not filter movie releases as S1E1.
    validate_episode_selection(season, episode)?;
    if provider==ProviderKind::MovieBox {
        if let Some(primary)=&state.primary {
            match primary.streams(&q.id,season,episode).await {
                Ok(releases)=>return Ok(Json(json!({
                    "provider":"moviebox","id":q.id,"season":season,"episode":episode,
                    "releases":releases,
                    "note":"Sources provided by configured Moviebox-API; playback and access are not verified."
                }))),
                Err(e)=>warn!("Primary Moviebox-API source lookup failed, using MovieBox-TUI backup: {e}"),
            }
        }
    }
    let result = match provider {
        ProviderKind::MovieBox => ReleaseProvider::episode_streams(
            &state.service.client, &q.id, season, episode).await,
        ProviderKind::FourKHdHub => {
            let client = state.service.fourk_client.as_ref().ok_or_else(|| {
                ApiError(StatusCode::SERVICE_UNAVAILABLE, "unavailable", "4KHDHub is unavailable".into())
            })?;
            ReleaseProvider::episode_streams(client, &q.id, season, episode).await
        },
        ProviderKind::Dramachi => ReleaseProvider::episode_streams(
            &state.service.dramachi_client, &q.id, season, episode).await,
        ProviderKind::BdixCircleFtp => ReleaseProvider::episode_streams(
            &state.service.circleftp_client, &q.id, season, episode).await,
        ProviderKind::BdixDhakaFlix => ReleaseProvider::episode_streams(
            &state.service.dhakaflix_client, &q.id, season, episode).await,
        ProviderKind::Addons => return Err(ApiError(StatusCode::NOT_IMPLEMENTED,
            "unsupported", "Addon release lookup requires a configured addon manifest.".into())),
    };
    let releases = result.map_err(|e| {
        warn!(provider = provider.cache_key(), season, episode, "stream lookup failed: {e}");
        ApiError(StatusCode::BAD_GATEWAY, "provider_error", e.to_string())
    })?;
    // Release objects may include cookies, signed URLs or private request headers.
    // Never return them from a public, unauthenticated endpoint.
    Ok(Json(json!({
        "provider": provider.cache_key(),
        "id": q.id,
        "season": season,
        "episode": episode,
        "releases": releases,
        "note": "Release entries are provider information, not verified browser-compatible playback URLs."
    })))
}

async fn resolve_source(
    State(state): State<AppState>,
    headers: HeaderMap,
    Json(q): Json<ResolveRequest>,
) -> ApiResult {
    if !state.stream_lookup_enabled {
        return Err(ApiError(StatusCode::NOT_IMPLEMENTED, "stream_resolution_disabled",
            "Source resolution is disabled by the server operator.".into()));
    }
    state.session_verifier.verify(&headers).await.map_err(|e|
        ApiError(e.status(), "invalid_session", e.message().into())
    )?;
    validate_id(&q.id)?;
    validate_episode_selection(q.season, q.episode)?;
    if q.provider != "fourkhdhub" {
        return Err(bad_request("Server-side resolution currently supports 4KHDHub only."));
    }
    // The caller supplies only a catalog id and selection indexes, never a URL.
    // This prevents the endpoint becoming an arbitrary URL fetch/proxy service.
    if q.release_index >= 50 || q.mirror_index >= 20 {
        return Err(bad_request("Release or mirror selection is out of range."));
    }
    let client = state.service.fourk_client.as_ref().ok_or_else(|| {
        ApiError(StatusCode::SERVICE_UNAVAILABLE, "provider_unavailable", "4KHDHub is unavailable".into())
    })?;
    let releases = tokio::time::timeout(Duration::from_secs(16),
        ReleaseProvider::episode_streams(client, &q.id, q.season, q.episode)
    ).await.map_err(|_|ApiError(StatusCode::GATEWAY_TIMEOUT,"provider_timeout",
        "Timed out refreshing 4KHDHub releases.".into()))?
    .map_err(|e| {
        warn!("4KHDHub source listing failed: {e}");
        ApiError(StatusCode::BAD_GATEWAY, "provider_error", "Could not retrieve 4KHDHub releases.".into())
    })?;
    let mut release = releases.get(q.release_index)
        .ok_or_else(||bad_request("Selected release is no longer available. Refresh sources."))?.clone();
    let mirror = release.mirrors.get(q.mirror_index)
        .ok_or_else(||bad_request("Selected mirror is no longer available. Refresh sources."))?.clone();
    release.mirrors = vec![mirror];

    let resolved = tokio::time::timeout(Duration::from_secs(23),
        client.resolve_release(&release, ResolutionIntent::Playback)
    ).await.map_err(|_|ApiError(StatusCode::GATEWAY_TIMEOUT, "resolver_timeout",
        "The source resolver timed out. Try another source.".into()))?
    .map_err(|e| {
        warn!("4KHDHub source resolution failed: {e}");
        ApiError(StatusCode::BAD_GATEWAY, "resolver_error",
            "This mirror did not produce a playable source. Try another mirror.".into())
    })?;
    let url = reqwest::Url::parse(&resolved.url).map_err(|_|ApiError(
        StatusCode::BAD_GATEWAY,"resolver_error","The resolver returned an invalid media URL.".into()))?;
    if !matches!(url.scheme(), "http"|"https") || url.host_str().is_none()
       || !url.username().is_empty() || url.password().is_some() {
        return Err(ApiError(StatusCode::BAD_GATEWAY, "resolver_error",
            "The resolver returned an unsupported media URL.".into()));
    }
    // Do not return request headers or cookies to the web client. The current
    // external VLC launcher cannot forward provider-specific headers.
    let needs_headers = !resolved.headers.is_empty();
    let is_dash = url.path().to_ascii_lowercase().ends_with(".mpd")
        || url.path().contains("/dash/");
    Ok(Json(json!({
        "provider": "fourkhdhub",
        "url": resolved.url,
        "label": resolved.source_label,
        "needs_headers": needs_headers,
        "direct_file": !is_dash,
        "requires_local_relay": is_dash,
        "note": if is_dash {
            "This DASH stream needs MovieBox-TUI's local relay. Resolving it on Render does not make it directly playable by VLC."
        } else if needs_headers {
            "Resolved a media URL, but its provider requires additional request headers that a browser VLC link cannot pass."
        } else {
            "Resolved media URL. Playback still depends on source availability and the device's VLC configuration."
        }
    })))
}

#[tokio::main]
async fn main() {
    tracing_subscriber::fmt().with_env_filter(
        tracing_subscriber::EnvFilter::try_from_default_env()
            .unwrap_or_else(|_| "moviebox_web_api=info,tower_http=info".into())
    ).init();
    let port = env::var("PORT").ok()
        .and_then(|s| s.parse::<u16>().ok()).unwrap_or(8080);
    let origin = env::var("FRONTEND_ORIGIN")
        .unwrap_or_else(|_| "https://moviebox-web-d7u.pages.dev".into());
    let allow_origin = match origin.parse::<HeaderValue>() {
        Ok(value) => AllowOrigin::exact(value),
        Err(_) => panic!("FRONTEND_ORIGIN must be a valid origin"),
    };
    let stream_lookup_enabled = env::var("ENABLE_STREAM_LOOKUP")
        .map(|value| value.eq_ignore_ascii_case("true")).unwrap_or(false);
    let verifier=auth::SessionVerifier::new();
    let state = AppState {
        service: Arc::new(MovieBoxService::new()),
        stream_lookup_enabled,
        session_verifier: verifier.clone(),
        primary: primary::PrimaryApi::from_env(),
    };
    if state.primary.is_none(){warn!("Moviebox-API primary is not configured; using MovieBox-TUI only")}
    if !stream_lookup_enabled{warn!("Source lookup disabled: set ENABLE_STREAM_LOOKUP=true to enable for signed-in users")}
    let media_gateway = gateway::Gateway::new(verifier);
    if media_gateway.allow.is_empty(){warn!("HTTP media gateway disabled: configure MEDIA_PROXY_ALLOWED_HOSTS with authorized hosts")}
    let recent_feed=recent::RecentFeed::new();
    let recent_routes=Router::new().route("/api/recent",get(recent::recent)).with_state(recent_feed);
    let media_routes = Router::new()
        .route("/api/playback/prepare",post(gateway::prepare))
        .route("/api/playback/file/{token}",get(gateway::file))
        .with_state(media_gateway);
    let app = Router::new()
        .route("/api/health", get(health))
        .route("/api/providers", get(providers))
        .route("/api/search", get(search))
        .route("/api/details", get(details))
        .route("/api/streams", get(streams))
        .route("/api/resolve", post(resolve_source))
        .merge(media_routes)
        .merge(recent_routes)
        .layer(CorsLayer::new().allow_origin(allow_origin)
            .allow_methods([axum::http::Method::GET,axum::http::Method::POST])
            .allow_headers([header::AUTHORIZATION, header::ACCEPT, header::CONTENT_TYPE, header::RANGE]))
        .with_state(state);
    let addr = SocketAddr::from(([0, 0, 0, 0], port));
    info!("MovieBox API listening on {}", addr);
    let listener = tokio::net::TcpListener::bind(addr).await
        .expect("Cannot bind API port");
    axum::serve(listener, app).await.expect("API server stopped");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn provider_defaults_to_moviebox() {
        assert_eq!(provider_from(None).unwrap(), ProviderKind::MovieBox);
    }

    #[test]
    fn provider_rejects_unknown_ids() {
        assert!(provider_from(Some("does-not-exist")).is_err());
    }

    #[test]
    fn source_lookup_accepts_movie_zero_zero_and_series_positive_numbers() {
        assert!(validate_episode_selection(0, 0).is_ok());
        assert!(validate_episode_selection(1, 1).is_ok());
        assert!(validate_episode_selection(2, 15).is_ok());
        assert!(validate_episode_selection(0, 1).is_err());
        assert!(validate_episode_selection(1, 0).is_err());
        assert!(validate_episode_selection(101, 1).is_err());
    }

    #[test]
    fn source_resolver_selection_rejects_unknown_fields() {
        assert!(serde_json::from_value::<ResolveRequest>(json!({
            "id":"a","provider":"fourkhdhub","season":0,"episode":0,
            "release_index":0,"mirror_index":0,"url":"https://attacker.test"
        })).is_err());
    }

    #[test]
    fn source_resolver_request_needs_selection_indexes() {
        assert!(serde_json::from_value::<ResolveRequest>(json!({
            "id":"a","provider":"fourkhdhub","season":0,"episode":0
        })).is_err());
    }

    #[test]
    fn ids_must_be_nonempty_and_printable() {
        assert!(validate_id("tt1234567").is_ok());
        assert!(validate_id("").is_err());
        assert!(validate_id("line\nbreak").is_err());
        assert!(validate_id(&"x".repeat(257)).is_err());
    }
}
