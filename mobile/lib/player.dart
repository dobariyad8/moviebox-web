import 'dart:async';
import 'package:flutter/material.dart';
import 'package:flutter_vlc_player/flutter_vlc_player.dart';
import 'api.dart';
import 'models.dart';

class NativePlayerPage extends StatefulWidget {
 const NativePlayerPage({super.key,required this.api,required this.title,
   required this.stream,this.season=0,this.episode=0});
 final MovieBoxApi api;final MovieTitle title;final StreamChoice stream;
 final int season,episode;
 @override State<NativePlayerPage> createState()=>_NativePlayerPageState();
}
class _NativePlayerPageState extends State<NativePlayerPage> with WidgetsBindingObserver {
 late final VlcPlayerController controller;
 Timer? ticker;
 Duration? resumeTarget;
 bool resumed=false,saving=false,closed=false;
 String notice='Connecting to VLC player…';
 int savedSecond=0;
 double rate=1.0;
 @override void initState(){
  super.initState();
  WidgetsBinding.instance.addObserver(this);
  final httpOptions=<String>[
   if(widget.stream.httpUserAgent.isNotEmpty)
    VlcHttpOptions.httpUserAgent(widget.stream.httpUserAgent),
   if(widget.stream.httpReferrer.isNotEmpty)
    VlcHttpOptions.httpReferrer(widget.stream.httpReferrer),
   VlcHttpOptions.httpReconnect(true),
  ];
  controller=VlcPlayerController.network(widget.stream.url.toString(),
   autoPlay:true,hwAcc:HwAcc.auto,
   options:VlcPlayerOptions(http:VlcHttpOptions(httpOptions)));
  controller.addListener(_playerChanged);
  _loadResume();
  ticker=Timer.periodic(const Duration(seconds:5),(_)=>_tick());
 }
 Future<void> _loadResume()async{
  try{
   final progress=await widget.api.savedPosition(widget.title,
    season:widget.season,episode:widget.episode);
   if(progress!=null&&!progress.completed&&progress.positionSeconds>=15&&
      progress.durationSeconds>progress.positionSeconds+15){
    resumeTarget=Duration(seconds:progress.positionSeconds);
    _playerChanged();
   }
  }catch(_){/* Playback remains usable even without sync. */}
 }
 void _playerChanged(){
  if(closed)return;
  final v=controller.value;
  if(resumeTarget!=null&&!resumed&&v.isInitialized&&v.duration>resumeTarget!){
   resumed=true;
   final target=resumeTarget!;
   resumeTarget=null;
   controller.seekTo(target).then((_){if(mounted)setState(()=>notice='Resumed at ${target.inMinutes}m');})
    .catchError((_){if(mounted)setState(()=>notice='This stream cannot seek to the saved position.');});
  }
  if(v.hasError){
   if(mounted)setState(()=>notice='VLC could not play this source. Refresh sources and try again.');
  }else if(mounted)setState((){});
 }
 void _tick(){
  if(closed)return;
  final v=controller.value;
  if(v.isPlaying&&v.position.inSeconds>1&&v.position.inSeconds-savedSecond>=15){
    _saveProgress();
  }
 }
 Future<void> _saveProgress({bool force=false})async{
  if(saving||closed&&!force)return;
  final v=controller.value;
  final position=v.position.inSeconds,duration=v.duration.inSeconds;
  if(position<1||!force&&position-savedSecond<15)return;
  saving=true;
  try{
   await widget.api.saveProgress(widget.title,season:widget.season,
    episode:widget.episode,position:position,duration:duration,
    completed:v.isEnded||(duration>0&&position>=duration*0.97));
   savedSecond=position;
   if(mounted)setState(()=>notice='Watch position synced');
  }catch(_){
   if(mounted)setState(()=>notice='Progress did not sync. Verify your account.');
  }finally{saving=false;}
 }
 @override void didChangeAppLifecycleState(AppLifecycleState state){
  if(state==AppLifecycleState.paused||state==AppLifecycleState.inactive){
   _saveProgress(force:true);
  }
 }
 Future<void> _close()async{
  await _saveProgress(force:true);
  if(mounted)Navigator.of(context).pop();
 }
 Future<void> _seekRelative(int seconds)async{
  final target=controller.value.position+Duration(seconds:seconds);
  final duration=controller.value.duration;
  final bounded=target<Duration.zero?Duration.zero:duration>Duration.zero&&target>duration?duration:target;
  try{await controller.seekTo(bounded);}catch(_){}
 }
 Future<void> _selectTracks({required bool subtitle})async{
  try{
   final tracks=subtitle?await controller.getSpuTracks():await controller.getAudioTracks();
   if(!mounted)return;
   await showModalBottomSheet<void>(context:context,builder:(context)=>SafeArea(
    child:ListView(shrinkWrap:true,children:[
     ListTile(title:Text(subtitle?'Subtitles':'Audio tracks')),
     if(subtitle)ListTile(title:const Text('Off'),onTap:(){
      controller.setSpuTrack(-1);Navigator.pop(context);
     }),
     ...tracks.entries.map((entry)=>ListTile(title:Text(entry.value),onTap:(){
      if(subtitle)controller.setSpuTrack(entry.key);
      else controller.setAudioTrack(entry.key);
      Navigator.pop(context);
     })),
    ])));
  }catch(_){if(mounted)ScaffoldMessenger.of(context).showSnackBar(
   const SnackBar(content:Text('Track selection is not available for this source.')));}
 }
 String stamp(Duration d){
  final m=d.inMinutes,s=d.inSeconds%60;
  return '$m:${s.toString().padLeft(2,'0')}';
 }
 @override void dispose(){
  closed=true;ticker?.cancel();controller.removeListener(_playerChanged);
  controller.stop();controller.dispose();
  WidgetsBinding.instance.removeObserver(this);super.dispose();
 }
 @override Widget build(BuildContext context){
  final v=controller.value;
  final duration=v.duration.inMilliseconds;
  final pos=v.position.inMilliseconds.clamp(0,duration>0?duration:0).toDouble();
  return Scaffold(
   appBar:AppBar(title:Text(widget.title.title,maxLines:1,overflow:TextOverflow.ellipsis),
    leading:IconButton(icon:const Icon(Icons.arrow_back),onPressed:_close)),
   body:SafeArea(child:ListView(children:[
    AspectRatio(aspectRatio:16/9,child:ColoredBox(color:Colors.black,
     child:VlcPlayer(controller:controller,aspectRatio:16/9,
      placeholder:const Center(child:CircularProgressIndicator())))),
    Padding(padding:const EdgeInsets.all(18),child:Column(
     crossAxisAlignment:CrossAxisAlignment.start,children:[
      Text(widget.title.title,style:Theme.of(context).textTheme.titleLarge),
      const SizedBox(height:4),
      Text('${widget.stream.quality} · ${widget.stream.label}',
       style:TextStyle(color:Theme.of(context).colorScheme.onSurfaceVariant)),
      const SizedBox(height:18),
      Slider(value:pos,max:duration>0?duration.toDouble():1,onChanged:duration>0?(x){
       controller.seekTo(Duration(milliseconds:x.round()));
      }:null),
      Row(mainAxisAlignment:MainAxisAlignment.spaceBetween,children:[
       Text(stamp(v.position)),Text(duration>0?stamp(v.duration):'Live / unknown'),
      ]),
      const SizedBox(height:8),
      Row(mainAxisAlignment:MainAxisAlignment.spaceEvenly,children:[
       IconButton(icon:const Icon(Icons.replay_10),tooltip:'Back 10 seconds',onPressed:()=>_seekRelative(-10)),
       IconButton(icon:Icon(v.isPlaying?Icons.pause_circle:Icons.play_circle),
        iconSize:52,tooltip:v.isPlaying?'Pause':'Play',onPressed:(){
         if(v.isPlaying){controller.pause();_saveProgress(force:true);}
         else controller.play();
        }),
       IconButton(icon:const Icon(Icons.forward_10),tooltip:'Forward 10 seconds',onPressed:()=>_seekRelative(10)),
       PopupMenuButton<double>(tooltip:'Playback speed',initialValue:rate,
        onSelected:(speed){setState(()=>rate=speed);controller.setPlaybackSpeed(speed);},
        itemBuilder:(_)=>[0.75,1.0,1.25,1.5,2.0].map((speed)=>
          PopupMenuItem(value:speed,child:Text('${speed}×'))).toList(),
        child:Padding(padding:const EdgeInsets.all(8),child:Text('${rate}×'))),
      ]),
      Row(mainAxisAlignment:MainAxisAlignment.center,children:[
       TextButton.icon(onPressed:()=>_selectTracks(subtitle:false),
        icon:const Icon(Icons.graphic_eq),label:const Text('Audio')),
       TextButton.icon(onPressed:()=>_selectTracks(subtitle:true),
        icon:const Icon(Icons.subtitles),label:const Text('Subtitles')),
      ]),
      const SizedBox(height:12),
      Text(notice,style:Theme.of(context).textTheme.bodySmall),
      if(v.hasError)...[
       const SizedBox(height:8),
       Text('Playback failed: ${v.errorDescription}',
        style:const TextStyle(color:Colors.orangeAccent)),
       TextButton.icon(onPressed:()=>Navigator.of(context).pop(true),
        icon:const Icon(Icons.refresh),label:const Text('Refresh sources')),
      ],
      const SizedBox(height:8),
      const Text('Some providers block or expire streams. VLC supports more formats than a browser, but it cannot bypass missing access rights or DRM.'),
     ])),
   ])),
  );
 }
}
