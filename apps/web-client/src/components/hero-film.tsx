import { useEffect,useRef,useState } from 'react';
import { Pause,Play } from 'lucide-react';

export function HeroFilm(){
 const video=useRef<HTMLVideoElement>(null);
 const [reduced,setReduced]=useState(()=>window.matchMedia?.('(prefers-reduced-motion: reduce)').matches??false);
 const [playing,setPlaying]=useState(false);
 useEffect(()=>{
  const media=window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const update=()=>{setReduced(media?.matches??false);if(media?.matches&&video.current&&!video.current.paused)video.current.pause();};
  media?.addEventListener('change',update);return()=>media?.removeEventListener('change',update);
 },[]);
 async function toggle(){if(!video.current)return;if(!video.current.paused)video.current.pause();else try{await video.current.play();}catch{setPlaying(false);}}
 return <><video ref={video} className="hero-film" autoPlay={!reduced} loop muted playsInline preload="metadata" poster="/images/hero-dining.jpg" aria-hidden="true" onPlay={()=>setPlaying(true)} onPause={()=>setPlaying(false)}><source src="/images/videos/Portada1.mp4" type="video/mp4"/></video><div className="hero-shade" aria-hidden="true"/><button type="button" className="film-control" aria-label={playing?'Pausar video de portada':'Reproducir video de portada'} onClick={()=>void toggle()}>{playing?<Pause size={14} aria-hidden="true"/>:<Play size={14} aria-hidden="true"/>}<span>{playing?'Pausar ambiente':'Reproducir ambiente'}</span></button></>;
}
