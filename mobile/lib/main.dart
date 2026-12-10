import 'package:flutter/material.dart';
import 'package:supabase_flutter/supabase_flutter.dart';
import 'api.dart';
import 'models.dart';
import 'player.dart';

Future<void> main()async{
 WidgetsFlutterBinding.ensureInitialized();
 await Supabase.initialize(url:supabaseUrl,publishableKey:supabasePublishableKey);
 runApp(const MovieBoxMobile());
}
const accent=Color(0xFF9473F5);
class MovieBoxMobile extends StatelessWidget{
 const MovieBoxMobile({super.key});
 @override Widget build(BuildContext context)=>MaterialApp(
  title:'MovieBox',debugShowCheckedModeBanner:false,
  theme:ThemeData.dark(useMaterial3:true).copyWith(
   scaffoldBackgroundColor:const Color(0xFF0E1220),
   colorScheme:ColorScheme.fromSeed(seedColor:accent,brightness:Brightness.dark),
   appBarTheme:const AppBarTheme(backgroundColor:Color(0xFF0E1220)),
   cardTheme:CardThemeData(color:const Color(0xFF191D30)),
   inputDecorationTheme:const InputDecorationTheme(
    border:OutlineInputBorder(borderRadius:BorderRadius.all(Radius.circular(12))),
   ),
  ),home:const Shell());
}
class Shell extends StatefulWidget{const Shell({super.key});@override State<Shell>createState()=>_ShellState();}
class _ShellState extends State<Shell>{
 final api=MovieBoxApi();
 final query=TextEditingController();
 int tab=0;
 String selectedProvider='moviebox';
 static const providerNames={
  'moviebox':'MovieBox',
  'fourkhdhub':'4KHDHub',
  'dramachi':'Dramachi',
  'bdix_circleftp':'CircleFTP (BDIX)',
  'bdix_dhakaflix':'DhakaFlix (BDIX)',
 };
 bool searching=false,loadingProgress=false,loadingSaved=false;
 String? error;
 List<MovieTitle> results=[];
 List<ResumeEntry> recent=[];
 List<MovieTitle> savedTitles=[];
 @override void initState(){super.initState();_refreshProgress();}
 @override void dispose(){query.dispose();api.dispose();super.dispose();}
 void alert(String text){if(mounted)ScaffoldMessenger.of(context).showSnackBar(SnackBar(content:Text(text)));}
 Future<void> _search()async{
  if(query.text.trim().length<2){alert('Enter at least two characters.');return;}
  setState((){tab=1;searching=true;error=null;});
  try{
   final provider=selectedProvider;
   final list=await api.search(query.text,provider:provider);
   if(mounted)setState(()=>results=list);
  }catch(e){if(mounted)setState(()=>error=e.toString());}
  finally{if(mounted)setState(()=>searching=false);}
 }
 Future<void> _refreshProgress()async{
  if(loadingProgress)return;
  setState(()=>loadingProgress=true);
  try{
   final rows=await api.continueWatching();
   if(mounted)setState(()=>recent=rows);
  }catch(e){if(mounted)alert('Continue Watching: $e');}
  finally{if(mounted)setState(()=>loadingProgress=false);}
 }
 void _open(MovieTitle title,{int? season,int? episode})async{
  await Navigator.push<void>(context,MaterialPageRoute(
   builder:(_)=>TitlePage(api:api,title:title,initialSeason:season,initialEpisode:episode)));
  _refreshProgress();
 }
 Future<void> _refreshSaved()async{
  if(loadingSaved)return;
  setState(()=>loadingSaved=true);
  try{
   final items=await api.savedTitles();
   if(mounted)setState(()=>savedTitles=items);
  }catch(e){if(mounted)alert('Saved titles: $e');}
  finally{if(mounted)setState(()=>loadingSaved=false);}
 }
 void _switch(int index){
  setState(()=>tab=index);
  if(index==0||index==2)_refreshProgress();
  if(index==3)_refreshSaved();
 }
 @override Widget build(BuildContext context){
  return Scaffold(
   appBar:AppBar(title:const Row(children:[
    Icon(Icons.play_circle_fill,color:accent),SizedBox(width:9),Text('moviebox',style:TextStyle(fontWeight:FontWeight.w800))
   ]),actions:[IconButton(tooltip:'Account',icon:const Icon(Icons.account_circle_outlined),onPressed:()=>_switch(4))]),
   body:SafeArea(child:IndexedStack(index:tab,children:[
    _home(),_explore(),_continue(),_saved(),AccountPage(onChanged:(){setState((){});_refreshProgress();_refreshSaved();}),
   ])),
   bottomNavigationBar:NavigationBar(selectedIndex:tab,onDestinationSelected:_switch,
    destinations:const [
     NavigationDestination(icon:Icon(Icons.home_outlined),selectedIcon:Icon(Icons.home),label:'Home'),
     NavigationDestination(icon:Icon(Icons.search),label:'Explore'),
     NavigationDestination(icon:Icon(Icons.playlist_play_outlined),label:'Continue'),
     NavigationDestination(icon:Icon(Icons.bookmark_border),label:'Saved'),
     NavigationDestination(icon:Icon(Icons.person_outline),label:'Account'),
    ]),
  );
 }
 Widget _home()=>ListView(padding:const EdgeInsets.all(16),children:[
  const SizedBox(height:16),
  const Text('Your movies. Your player.',style:TextStyle(fontSize:27,fontWeight:FontWeight.bold)),
  const SizedBox(height:8),
  const Text('Discover movies and series, then play compatible sources with VLC built into MovieBox.'),
  const SizedBox(height:22),
  FilledButton.icon(onPressed:()=>_switch(1),icon:const Icon(Icons.search),label:const Text('Explore movies & series')),
  const SizedBox(height:25),
  Row(children:[const Expanded(child:Text('Continue Watching',style:TextStyle(fontSize:20,fontWeight:FontWeight.bold))),
   IconButton(onPressed:_refreshProgress,icon:const Icon(Icons.refresh))]),
  if(loadingProgress)const LinearProgressIndicator(),
  if(recent.isEmpty)const Padding(padding:EdgeInsets.symmetric(vertical:28),
   child:Text('Nothing to resume yet. Sign in, play a movie inside MovieBox, and it will appear here.')),
  ...recent.take(8).map(_resumeTile),
  const SizedBox(height:15),
  const Text('Playback requires a working source and the appropriate access. VLC cannot unlock expired links or DRM.'),
 ]);
 Widget _explore()=>Column(children:[
  Padding(padding:const EdgeInsets.fromLTRB(16,12,16,0),child:Row(children:[
   const Text('Provider  '),
   Expanded(child:DropdownButton<String>(
    isExpanded:true,value:selectedProvider,
    items:providerNames.entries.map((entry)=>DropdownMenuItem<String>(
     value:entry.key,child:Text(entry.value))).toList(),
    onChanged:searching?null:(value){if(value==null)return;setState((){
     selectedProvider=value;results=[];error=null;
    });},
   )),
  ])),
  Padding(padding:const EdgeInsets.all(16),child:Row(children:[
   Expanded(child:TextField(controller:query,textInputAction:TextInputAction.search,
    onSubmitted:(_)=>_search(),decoration:const InputDecoration(
      hintText:'Search Hollywood, Bollywood, series…',prefixIcon:Icon(Icons.search)))),
   const SizedBox(width:8),
   IconButton.filled(onPressed:searching?null:_search,icon:const Icon(Icons.arrow_forward)),
  ])),
  if(searching)const LinearProgressIndicator(),
  if(error!=null)Padding(padding:const EdgeInsets.all(12),child:Text(error!,style:const TextStyle(color:Colors.orangeAccent))),
  Expanded(child:results.isEmpty?Center(child:Text(searching?'Searching…':'Search a movie or TV series to begin.')):
   ListView.builder(itemCount:results.length,itemBuilder:(context,index)=>_titleTile(results[index]))),
 ]);
 Widget _titleTile(MovieTitle title)=>Card(child:ListTile(
  leading:Poster(url:title.poster),title:Text(title.title,maxLines:2,overflow:TextOverflow.ellipsis),
  subtitle:Text('${title.isSeries?'Series':'Movie'} · ${title.year}'),
  trailing:const Icon(Icons.chevron_right),onTap:()=>_open(title)));
 Widget _resumeTile(ResumeEntry entry)=>Card(child:ListTile(
  leading:Poster(url:entry.title.poster),title:Text(entry.title.title),
  subtitle:Text('Resume at ${entry.positionSeconds~/60}m${entry.title.isSeries?' · S${entry.season} E${entry.episode}':''}'),
  trailing:const Icon(Icons.play_arrow),onTap:()=>_open(entry.title,
    season:entry.season,episode:entry.episode)));
 Widget _continue()=>RefreshIndicator(onRefresh:_refreshProgress,
  child:ListView(padding:const EdgeInsets.all(12),children:[
   const Padding(padding:EdgeInsets.all(8),child:Text('Continue Watching',
     style:TextStyle(fontSize:22,fontWeight:FontWeight.w700))),
   if(recent.isEmpty)const Padding(padding:EdgeInsets.all(18),child:Text('No saved playback position yet.')),
   ...recent.map(_resumeTile),
  ]));
 Widget _saved()=>RefreshIndicator(onRefresh:_refreshSaved,
  child:ListView(padding:const EdgeInsets.all(12),children:[
   const Padding(padding:EdgeInsets.all(8),child:Text('My Saved Titles',
    style:TextStyle(fontSize:22,fontWeight:FontWeight.w700))),
   const Padding(padding:EdgeInsets.fromLTRB(8,0,8,12),
    child:Text('Synced read-only from your MovieBox Web watchlist. Save changes on the website for now.')),
   if(loadingSaved)const LinearProgressIndicator(),
   if(savedTitles.isEmpty)const Padding(padding:EdgeInsets.all(18),
    child:Text('No saved movies yet. Sign in and sync the same account on MovieBox Web.')),
   ...savedTitles.map(_titleTile),
  ]));
}
class Poster extends StatelessWidget{
 const Poster({super.key,required this.url});final String url;
 @override Widget build(BuildContext context){
  final uri=Uri.tryParse(url);
  final safe=uri!=null&&uri.scheme=='https'&&uri.userInfo.isEmpty&&uri.host.isNotEmpty;
  return ClipRRect(borderRadius:BorderRadius.circular(8),child:SizedBox(width:55,height:74,
   child:safe?Image.network(url,fit:BoxFit.cover,errorBuilder:(_,__,___)=>const Icon(Icons.movie)):
    const ColoredBox(color:Color(0xFF302644),child:Icon(Icons.movie,color:accent))));
 }
}
class TitlePage extends StatefulWidget{
 const TitlePage({super.key,required this.api,required this.title,this.initialSeason,this.initialEpisode});
 final MovieBoxApi api;final MovieTitle title;final int? initialSeason,initialEpisode;
 @override State<TitlePage>createState()=>_TitlePageState();
}
class _TitlePageState extends State<TitlePage>{
 MovieTitle? details;List<StreamChoice> sources=[];
 bool loading=true,loadingSources=false;
 String? error;
 int season=0,episode=0;
 @override void initState(){
  super.initState();
  season=widget.initialSeason??0;episode=widget.initialEpisode??0;
  _details();
 }
 Future<void> _details()async{
  try{
   final item=await widget.api.details(widget.title);
   if(!mounted)return;
   setState((){
    details=item;
    if(item.isSeries){
     season=season!=0?season:(item.seasons.isEmpty?1:item.seasons.first.number);
     final selected=item.seasons.where((x)=>x.number==season).toList();
     episode=episode!=0?episode:(selected.isNotEmpty&&selected.first.episodes.isNotEmpty?
       selected.first.episodes.first.number:1);
    }
   });
  }catch(e){if(mounted)setState(()=>error=e.toString());}
  finally{if(mounted)setState(()=>loading=false);}
 }
 Future<void> _loadSources()async{
  if(widget.api.db.auth.currentUser==null){
   ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text('Sign in on the Account tab before finding sources.')));
   return;
  }
  setState((){loadingSources=true;error=null;sources=[];});
  try{
   final list=await widget.api.sources(details??widget.title,season:season,episode:episode);
   if(mounted)setState(()=>sources=list);
  }catch(e){if(mounted)setState(()=>error=e.toString());}
  finally{if(mounted)setState(()=>loadingSources=false);}
 }
 void _choose(StreamChoice choice)async{
  if(choice.expired){ScaffoldMessenger.of(context).showSnackBar(
   const SnackBar(content:Text('This link expired. Refresh sources.')));return;}
  if(choice.requiresHeaders){
   ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content:Text(
     'This source requires provider headers. The first native build cannot pass them to VLC. Select another source.')));
   return;
  }
  await Navigator.push(context,MaterialPageRoute(builder:(_)=>NativePlayerPage(
   api:widget.api,title:details??widget.title,stream:choice,season:season,episode:episode)));
 }
 Widget _episodeSelectors(MovieTitle item){
  final wantedSeason=season<=0?1:season,wantedEpisode=episode<=0?1:episode;
  final seasons=List<SeasonInfo>.from(item.seasons);
  if(!seasons.any((s)=>s.number==wantedSeason)){
   seasons.insert(0,SeasonInfo(wantedSeason,[EpisodeInfo(wantedEpisode,'')]));
  }
  final selected=seasons.firstWhere((s)=>s.number==wantedSeason);
  final episodes=List<EpisodeInfo>.from(selected.episodes);
  if(!episodes.any((x)=>x.number==wantedEpisode)){
   episodes.insert(0,EpisodeInfo(wantedEpisode,'Saved episode'));
  }
  return Wrap(spacing:12,runSpacing:10,children:[
   DropdownButton<int>(value:wantedSeason,
    items:seasons.map((x)=>DropdownMenuItem(value:x.number,
      child:Text('Season ${x.number}'))).toList(),
    onChanged:(value){if(value==null)return;setState((){
      season=value;
      final selected=seasons.firstWhere((s)=>s.number==value);
      episode=selected.episodes.isEmpty?1:selected.episodes.first.number;
      sources=[];
    });}),
   DropdownButton<int>(value:wantedEpisode,
    items:episodes.map((x)=>DropdownMenuItem(value:x.number,
      child:Text('Episode ${x.number}'))).toList(),
    onChanged:(value){if(value!=null)setState((){
      season=wantedSeason;episode=value;sources=[];
    });}),
  ]);
 }
 @override Widget build(BuildContext context){
  final item=details??widget.title;
  return Scaffold(appBar:AppBar(title:Text(item.title,maxLines:1,overflow:TextOverflow.ellipsis)),
   body:SafeArea(child:ListView(padding:const EdgeInsets.all(16),children:[
    Row(crossAxisAlignment:CrossAxisAlignment.start,children:[
     Poster(url:item.poster),const SizedBox(width:14),
     Expanded(child:Column(crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text(item.title,style:const TextStyle(fontSize:23,fontWeight:FontWeight.w700)),
      Text('${item.isSeries?'Series':'Movie'} · ${item.year}'),
     ])),
    ]),
    const SizedBox(height:16),
    if(loading)const LinearProgressIndicator(),
    if(item.description.isNotEmpty)Text(item.description),
    const SizedBox(height:16),
    if(item.isSeries)_episodeSelectors(item),
    if(error!=null)Padding(padding:const EdgeInsets.symmetric(vertical:10),
     child:Text(error!,style:const TextStyle(color:Colors.orangeAccent))),
    FilledButton.icon(onPressed:loading||loadingSources?null:_loadSources,
     icon:const Icon(Icons.play_circle),label:Text(loadingSources?'Finding sources…':'Find playable sources')),
    if(loadingSources)const Padding(padding:EdgeInsets.all(12),child:LinearProgressIndicator()),
    const SizedBox(height:10),
    ...sources.map((source)=>Card(child:ListTile(
     title:Text('${source.quality} · ${source.label}'),
     subtitle:Text([source.language,source.expired?'Expired':source.requiresHeaders?'Requires provider headers':
       source.url.scheme.toUpperCase()].where((s)=>s.isNotEmpty).join(' · ')),
     trailing:const Icon(Icons.play_arrow),onTap:()=>_choose(source),
    ))),
    if(sources.isEmpty&&!loadingSources)
      const Text('Only existing provider sources are displayed. A catalog listing does not guarantee playable video.'),
   ])));
 }
}
class AccountPage extends StatefulWidget{
 const AccountPage({super.key,required this.onChanged});final VoidCallback onChanged;
 @override State<AccountPage> createState()=>_AccountPageState();
}
class _AccountPageState extends State<AccountPage>{
 final email=TextEditingController(),password=TextEditingController();
 bool busy=false;String? error;
 @override void dispose(){email.dispose();password.dispose();super.dispose();}
 Future<void> _login()async{
  setState((){busy=true;error=null;});
  try{
   await Supabase.instance.client.auth.signInWithPassword(
    email:email.text.trim(),password:password.text);
   password.clear();widget.onChanged();
  }catch(e){if(mounted)setState(()=>error=e.toString());}
  finally{if(mounted)setState(()=>busy=false);}
 }
 @override Widget build(BuildContext context){
  final client=Supabase.instance.client,user=client.auth.currentUser;
  return ListView(padding:const EdgeInsets.all(18),children:[
   const Text('Account & Sync',style:TextStyle(fontSize:24,fontWeight:FontWeight.bold)),
   const SizedBox(height:12),
   if(user!=null)...[
    Text('Signed in as ${user.email??'MovieBox user'}'),
    const SizedBox(height:10),
    FilledButton.tonal(onPressed:()async{await client.auth.signOut();widget.onChanged();setState((){});},
     child:const Text('Sign out')),
    const SizedBox(height:10),
    const Text('Continue Watching syncs through your existing MovieBox account.'),
   ]else...[
    const Text('Sign in with the same email and password used on MovieBox Web.'),
    const SizedBox(height:20),
    TextField(controller:email,keyboardType:TextInputType.emailAddress,
     autofillHints:const [AutofillHints.email],decoration:const InputDecoration(labelText:'Email')),
    const SizedBox(height:12),
    TextField(controller:password,obscureText:true,
     autofillHints:const [AutofillHints.password],decoration:const InputDecoration(labelText:'Password')),
    const SizedBox(height:18),
    FilledButton(onPressed:busy?null:_login,child:Text(busy?'Signing in…':'Sign in')),
   ],
   if(error!=null)Padding(padding:const EdgeInsets.all(10),child:Text(error!,style:const TextStyle(color:Colors.orangeAccent))),
   const SizedBox(height:25),
   const Text('This is a private installation. MovieBox does not require an App Store or Google Play account.'),
  ]);
 }
}
