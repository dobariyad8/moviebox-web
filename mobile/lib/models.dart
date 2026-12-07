// Shared MovieBox API models. No media source URLs are persisted.
class MovieTitle {
  const MovieTitle({
    required this.id, required this.provider, required this.title,
    required this.kind, this.year = '', this.poster = '',
    this.description = '', this.seasons = const [],
  });
  final String id, provider, title, kind, year, poster, description;
  final List<SeasonInfo> seasons;
  String get key => '$provider:$id';
  bool get isSeries => kind == 'series';
  factory MovieTitle.fromJson(Map<String, dynamic> json) {
    final rawId = json['id'];
    final id = rawId is Map ? (rawId['value'] ?? '') : rawId;
    final provider = rawId is Map ? (rawId['provider'] ?? 'moviebox') : (json['provider'] ?? 'moviebox');
    return MovieTitle(
      id: '$id', provider: '$provider', title: '${json['title'] ?? 'Untitled'}',
      kind: json['media_type'] == 'series' ? 'series' : 'movie',
      year: '${json['year'] ?? ''}', poster: '${json['poster_url'] ?? ''}',
      description: '${json['description'] ?? ''}',
      seasons: (json['seasons'] is List ? json['seasons'] as List : const [])
          .whereType<Map>().map((x) => SeasonInfo.fromJson(Map<String, dynamic>.from(x))).toList(),
    );
  }
  MovieTitle withDetails(Map<String,dynamic> details) => MovieTitle(
    id:id, provider:provider, title:title, kind:kind,
    year:'${details['year'] ?? year}',poster:'${details['poster_url'] ?? poster}',
    description:'${details['description'] ?? description}',
    seasons:(details['seasons'] is List ? details['seasons'] as List : const [])
      .whereType<Map>().map((x)=>SeasonInfo.fromJson(Map<String,dynamic>.from(x))).toList(),
  );
}
class SeasonInfo {
  const SeasonInfo(this.number,this.episodes);
  final int number;
  final List<EpisodeInfo> episodes;
  factory SeasonInfo.fromJson(Map<String,dynamic> x)=>SeasonInfo(
    (x['number'] as num?)?.toInt() ?? 1,
    (x['episodes'] is List ? x['episodes'] as List : const [])
     .whereType<Map>().map((e)=>EpisodeInfo(
       (e['number'] as num?)?.toInt() ?? 1,'${e['title'] ?? ''}')).toList(),
  );
}
class EpisodeInfo {
  const EpisodeInfo(this.number,this.title);
  final int number;final String title;
}
class StreamChoice {
  const StreamChoice({required this.url,required this.label,required this.quality,
    this.language='',this.requiresHeaders=false,this.expired=false,
    this.httpUserAgent='',this.httpReferrer=''});
  final Uri url;final String label,quality,language;
  final bool requiresHeaders,expired;
  final String httpUserAgent,httpReferrer;
  bool get playable => !requiresHeaders;
  // No blind acceptance of URL schemes such as file:, content: or javascript:.
  static Uri? networkUri(Object? value) {
    if(value is! String)return null;
    final uri=Uri.tryParse(value);
    if(uri==null||!uri.hasAuthority||!['http','https'].contains(uri.scheme)||
       uri.userInfo.isNotEmpty||uri.host.isEmpty)return null;
    return uri;
  }
  static List<StreamChoice> fromReleases(dynamic value) {
    final result=<StreamChoice>[];
    if(value is! List)return result;
    final seen=<String>{};
    for(final entry in value){
      if(entry is! Map)continue;
      final release=Map<String,dynamic>.from(entry);
      final mirrors=release['mirrors'];
      if(mirrors is! List)continue;
      for(final item in mirrors){
        if(item is! Map)continue;
        final mirror=Map<String,dynamic>.from(item);
        final uri=networkUri(mirror['resolver_url']);
        if(uri==null||!seen.add(uri.toString()))continue;
        // The HTTP options of flutter_vlc_player support User-Agent and Referer.
        // Do not silently discard other required headers (for example cookies or
        // authorization), which cannot be safely forwarded by this native build.
        final rawHeaders=mirror['headers'];
        final pairs=<MapEntry<String,String>>[];
        if(rawHeaders is Map){
          for(final entry in rawHeaders.entries){
            pairs.add(MapEntry('${entry.key}','${entry.value}'));
          }
        }else if(rawHeaders is List){
          for(final entry in rawHeaders){
            if(entry is Map && entry['name'] is String && entry['value'] is String){
              pairs.add(MapEntry(entry['name'] as String,entry['value'] as String));
            }else{
              pairs.add(const MapEntry('', ''));
            }
          }
        }else if(rawHeaders!=null){
          pairs.add(const MapEntry('', ''));
        }
        var unsupported=false,userAgent='',referrer='';
        for(final pair in pairs){
          final key=pair.key.trim().toLowerCase(),value=pair.value.trim();
          // Reject newlines so provider data cannot inject additional options.
          if(value.isEmpty||value.contains('\\r')||value.contains('\\n')){
            unsupported=true;continue;
          }
          if(key=='user-agent')userAgent=value;
          else if(key=='referer'||key=='referrer')referrer=value;
          else unsupported=true;
        }
        // A query parameter named 't' has no standardized expiration meaning.
        // Only a failed playback request can confirm that this URL is unusable.
        result.add(StreamChoice(url:uri,label:'${mirror['label'] ?? release['filename'] ?? 'Source'}',
          quality:'${release['quality'] ?? 'Auto'}', language:'${release['language'] ?? ''}',
          requiresHeaders:unsupported,httpUserAgent:userAgent,httpReferrer:referrer));
      }
    }
    // Prefer HTTPS and sources supported by this native player.
    result.sort((a,b){
      int score(StreamChoice s)=>(s.requiresHeaders?-500:0)+
        (s.url.scheme=='https'?100:0)+(s.quality.toLowerCase().contains('720')?10:0);
      return score(b).compareTo(score(a));
    });
    return result;
  }
}
