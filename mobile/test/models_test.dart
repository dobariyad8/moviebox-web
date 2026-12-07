import 'package:flutter_test/flutter_test.dart';
import 'package:moviebox_mobile/models.dart';

void main(){
 test('MovieBox search result keeps stable provider ID',(){
  final value=MovieTitle.fromJson({
   'id':{'provider':'moviebox','value':'movie123'},
   'title':'Example Film','media_type':'movie','year':2026
  });
  expect(value.id,'movie123');
  expect(value.key,'moviebox:movie123');
  expect(value.isSeries,false);
 });
 test('episodes are parsed separately for each season',(){
  final item=MovieTitle.fromJson({
   'id':{'provider':'moviebox','value':'series123'},
   'title':'Example Series','media_type':'series',
   'seasons':[{'number':2,'episodes':[{'number':4,'title':'Episode Four'}]}]
  });
  expect(item.seasons.single.number,2);
  expect(item.seasons.single.episodes.single.number,4);
 });
 test('only network URLs without embedded credentials may play',(){
  expect(StreamChoice.networkUri('javascript:alert(1)'),isNull);
  expect(StreamChoice.networkUri('file:///local/movie.mkv'),isNull);
  expect(StreamChoice.networkUri('https://user:pass@example.com/file.mp4'),isNull);
  expect(StreamChoice.networkUri('https://cdn.example.com/video.m3u8')?.host,'cdn.example.com');
 });
 test('source parser ranks valid HTTPS and avoids provider header dependencies',(){
  final sources=StreamChoice.fromReleases([
   {'quality':'720p','mirrors':[
    {'resolver_url':'https://cdn.example.com/v.mp4','label':'Direct'},
    {'resolver_url':'http://cdn.example.com/old.mp4','headers':[{'name':'Authorization','value':'SECRET'}]},
    {'resolver_url':'file:///etc/passwd'},
   ]}
  ]);
  expect(sources.length,2);
  expect(sources.first.url.scheme,'https');
  expect(sources.first.playable,true);
  expect(sources.last.playable,false);
 });
 test('unknown t query parameter does not block playable media',(){
  final sources=StreamChoice.fromReleases([
   {'quality':'1080p','mirrors':[
    {'resolver_url':'https://cdn.example.com/v.mp4?t=1000000001'},
   ]}
  ]);
  expect(sources.single.expired,false);
  expect(sources.single.playable,true);
 });
 test('VLC-supported User-Agent and Referer headers are retained',(){
  final sources=StreamChoice.fromReleases([
   {'quality':'720p','mirrors':[
    {'resolver_url':'https://cdn.example.com/v.mp4','headers':[
     {'name':'User-Agent','value':'MovieBox/1.0'},
     {'name':'Referer','value':'https://example.com/watch'},
    ]}
   ]}
  ]);
  expect(sources.single.playable,true);
  expect(sources.single.httpUserAgent,'MovieBox/1.0');
  expect(sources.single.httpReferrer,'https://example.com/watch');
 });
 test('unsupported Authorization headers are still blocked',(){
  final sources=StreamChoice.fromReleases([
   {'quality':'1080p','mirrors':[
    {'resolver_url':'https://cdn.example.com/v.mp4','headers':{
     'Authorization':'Bearer private-token'
    }}
   ]}
  ]);
  expect(sources.single.requiresHeaders,true);
  expect(sources.single.playable,false);
 });
}
