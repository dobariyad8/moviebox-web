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
 test('provider IDs remain distinct for the same media ID',(){
  final moviebox=MovieTitle.fromJson({'id':{'provider':'moviebox','value':'123'},'title':'Sample','media_type':'movie'});
  final dramachi=MovieTitle.fromJson({'id':{'provider':'dramachi','value':'123'},'title':'Sample','media_type':'movie'});
  expect(moviebox.key,'moviebox:123');
  expect(dramachi.key,'dramachi:123');
  expect(moviebox.key,isNot(dramachi.key));
 });
}
