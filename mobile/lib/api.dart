import 'dart:convert';
import 'package:http/http.dart' as http;
import 'package:supabase_flutter/supabase_flutter.dart';
import 'models.dart';

const apiRoot='https://moviebox-web-api.onrender.com';
const supabaseUrl='https://nwbwlwfubsgjxroiqvum.supabase.co';
const supabasePublishableKey='sb_publishable_Dpoh9Yxn56DPl3P2DcP58Q_Pu230qN5';

class MovieBoxApi {
  final http.Client _http=http.Client();
  SupabaseClient get db=>Supabase.instance.client;
  void dispose()=>_http.close();
  Future<Map<String,dynamic>> _get(String path,Map<String,String> params,{bool secure=false})async{
    final uri=Uri.parse('$apiRoot$path').replace(queryParameters:params);
    Future<http.Response> send()async{
      final token=db.auth.currentSession?.accessToken;
      if(secure&&token==null)throw StateError('Sign in to MovieBox before finding video sources.');
      return _http.get(uri,headers:{
        'Accept':'application/json',if(secure)'Authorization':'Bearer $token'
      }).timeout(const Duration(seconds:23));
    }
    var response=await send();
    if(secure&&response.statusCode==401){
      await db.auth.refreshSession();
      response=await send();
    }
    Map<String,dynamic> body={};
    try{final decoded=jsonDecode(response.body);if(decoded is Map)body=Map<String,dynamic>.from(decoded);}catch(_){}
    if(response.statusCode<200||response.statusCode>=300){
      final error=body['error'];
      final message=error is Map?error['message']:null;
      throw StateError('${message ?? 'MovieBox API returned HTTP ${response.statusCode}'}');
    }
    return body;
  }
  Future<List<MovieTitle>> search(String query,{int page=1,String provider='moviebox'})async{
    const supported={'moviebox','fourkhdhub','dramachi','bdix_circleftp','bdix_dhakaflix'};
    if(!supported.contains(provider))throw ArgumentError.value(provider,'provider','Unsupported provider');
    final result=await _get('/api/search',{'provider':provider,'query':query.trim(),'page':'$page'});
    return (result['items'] is List? result['items'] as List:const [])
     .whereType<Map>().map((e)=>MovieTitle.fromJson(Map<String,dynamic>.from(e)))
     .where((x)=>x.id.isNotEmpty).toList();
  }
  Future<MovieTitle> details(MovieTitle title)async{
    final result=await _get('/api/details',{'provider':title.provider,'id':title.id});
    final raw=result['item'];
    if(raw is! Map)throw StateError('No details returned from MovieBox.');
    return title.withDetails(Map<String,dynamic>.from(raw));
  }
  Future<List<StreamChoice>> sources(MovieTitle title,{int season=0,int episode=0})async{
    final result=await _get('/api/streams',{
      'provider':title.provider,'id':title.id,'season':'$season','episode':'$episode'
    },secure:true);
    return StreamChoice.fromReleases(result['releases']);
  }
  Future<List<MovieTitle>> savedTitles()async{
    final user=db.auth.currentUser;if(user==null)return [];
    final backup=await db.from('moviebox_user_backup')
      .select('snapshot').eq('user_id',user.id).maybeSingle();
    final snapshot=backup?['snapshot'];
    if(snapshot is! Map)return [];
    final raw=snapshot['movieWatchlist'];
    if(raw is! Map)return [];
    final titles=<MovieTitle>[];
    for(final entry in raw.values){
      if(entry is! Map)continue;
      final x=Map<String,dynamic>.from(entry);
      final id=x['id'],name=x['title'];
      if(id is! String||id.isEmpty||name is! String||name.isEmpty)continue;
      titles.add(MovieTitle(id:id,provider:'${x['provider']??'moviebox'}',
       title:name,kind:x['type']=='TV Show'?'series':'movie',
       poster:'${x['image']??''}',year:'${x['year']??''}',
       description:'${x['description']??''}'));
    }
    return titles;
  }
  Future<List<ResumeEntry>> continueWatching()async{
    final user=db.auth.currentUser;if(user==null)return [];
    final rows=await db.from('moviebox_watch_progress')
      .select('provider,media_id,title,poster_url,media_type,season,episode,position_seconds,duration_seconds,completed,updated_at')
      .eq('user_id',user.id).eq('completed',false)
      .order('updated_at',ascending:false).limit(40);
    return rows.whereType<Map>().map((r)=>ResumeEntry.fromJson(Map<String,dynamic>.from(r)))
      .where((r)=>r.positionSeconds>=15).toList();
  }
  Future<ResumeEntry?> savedPosition(MovieTitle title,{int season=0,int episode=0})async{
    final user=db.auth.currentUser;if(user==null)return null;
    final rows=await db.from('moviebox_watch_progress')
      .select('provider,media_id,title,poster_url,media_type,season,episode,position_seconds,duration_seconds,completed,updated_at')
      .eq('user_id',user.id).eq('provider',title.provider).eq('media_id',title.id)
      .eq('season',season).eq('episode',episode).limit(1);
    if(rows.isEmpty)return null;
    return ResumeEntry.fromJson(Map<String,dynamic>.from(rows.first));
  }
  Future<void> saveProgress(MovieTitle title,{required int season,required int episode,
      required int position,required int duration,required bool completed})async{
    final user=db.auth.currentUser;if(user==null)return;
    await db.from('moviebox_watch_progress').upsert({
      'user_id':user.id,'provider':title.provider,'media_id':title.id,
      'title':title.title,'poster_url':title.poster.startsWith('https://')?title.poster:null,
      'media_type':title.kind,'season':season,'episode':episode,
      'position_seconds':position.clamp(0,2000000),
      'duration_seconds':duration.clamp(0,2000000),
      'completed':completed,'updated_at':DateTime.now().toUtc().toIso8601String(),
    },onConflict:'user_id,provider,media_id,season,episode');
  }
}
class ResumeEntry {
  const ResumeEntry({required this.title,required this.season,required this.episode,
    required this.positionSeconds,required this.durationSeconds,required this.completed});
  final MovieTitle title;final int season,episode,positionSeconds,durationSeconds;final bool completed;
  factory ResumeEntry.fromJson(Map<String,dynamic> row)=>ResumeEntry(
    title:MovieTitle(id:'${row['media_id']}',provider:'${row['provider']}',
      title:'${row['title']}',kind:'${row['media_type']}',
      poster:'${row['poster_url'] ?? ''}'),
    season:(row['season'] as num?)?.toInt()??0,
    episode:(row['episode'] as num?)?.toInt()??0,
    positionSeconds:(row['position_seconds'] as num?)?.toInt()??0,
    durationSeconds:(row['duration_seconds'] as num?)?.toInt()??0,
    completed:row['completed']==true,
  );
}
