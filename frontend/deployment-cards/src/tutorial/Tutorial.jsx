import { useState } from 'react';
import { SCENES } from './Scenes';
import FlowVisual, { FlowReadout } from './FlowVisual';
import { flowFrame, stepPosition } from './flow.mjs';
import { usePlayback } from './usePlayback';
import './tutorial.css';
import './flow.css';

export default function Tutorial({ data, lessons=[] }) {
  const [expanded,setExpanded]=useState(false);
  const [still,setStill]=useState(true);
  const playback=usePlayback('continuous-story',Math.max(1,lessons.length)*6000,0);
  const frame=flowFrame(playback.progress,lessons.length);
  const lesson=lessons[frame.index];
  if(!data||!lesson) return <p className="empty-state">Tutorial content is unavailable. Return to Dashboard, or restore tutorial/lessons.json.</p>;
  const Detail=SCENES[lesson.scene||lesson.id];
  const finished=playback.progress>=1;
  function play() { setExpanded(false); setStill(false); playback.toggle(); }
  function go(index) { setExpanded(false); setStill(true); playback.seek(stepPosition(index,lessons.length)); }
  return <main className="tutorial flow-tutorial" data-reduced={playback.reduced}>
    <header className="flow-header"><h1>How Pulse works</h1><span>{data.context.metro}</span></header>
    <section className="flow-stage" aria-label="Visual data journey">
      <h2 aria-live="polite">{lesson.visual_title||lesson.label}</h2>
      <FlowVisual data={data} lesson={lesson} previous={lessons[frame.index-1]} progress={still?1:frame.progress} reduced={playback.reduced} playing={playback.playing}/>
      <FlowReadout data={data} lesson={lesson}/>
      <p className="flow-caption">{lesson.visual_caption||lesson.takeaway}</p>
    </section>
    <nav className="flow-route" aria-label="Journey progress" style={{'--route-inset':`${50/lessons.length}%`}}>
      {lessons.map((item,i)=><button key={item.id} className={i<frame.index?'complete':''} aria-current={i===frame.index?'step':undefined} aria-label={`Show ${item.label}`} onClick={()=>go(i)}><span className="route-dot" aria-hidden="true"/><span>{item.flow_label||item.label}</span></button>)}
    </nav>
    <div className="flow-controls">
      {playback.reduced?<button className="flow-play" onClick={()=>go(frame.index===lessons.length-1?0:frame.index+1)}>{frame.index===lessons.length-1?'Restart':'Next step'}</button>:<button className="flow-play" onClick={play} aria-pressed={playback.playing}><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="currentColor">{playback.playing?<path d="M4 3h3v10H4zm5 0h3v10H9z"/>:<path d="m4 2 10 6-10 6z"/>}</svg>{playback.playing?'Pause':finished?'Replay story':'Play the story'}</button>}
      <input type="range" aria-label="Story timeline" min="0" max="1" step=".001" value={playback.progress} disabled={playback.reduced} onChange={e=>{setExpanded(false);setStill(false);playback.scrub(Number(e.target.value));}}/>
      <span className="flow-time">{playback.reduced?'Still frames':`${Math.round(playback.progress*lessons.length*6)} / ${lessons.length*6}s`}</span>
    </div>
    <p className="flow-note">Planning demo · synthetic-trained forecast · no GPUs provisioned</p>
    <details className="technical-details flow-details" open={expanded} onToggle={e=>{setExpanded(e.currentTarget.open);if(e.currentTarget.open)playback.pause();}}>
      <summary>Explore this step</summary>
      {expanded&&<div className="flow-explorer">
        <p>{lesson.summary}</p><div className="lesson-equation">{lesson.formula}</div>
        {Detail&&<Detail data={data} progress={1} reduced={playback.reduced}/>}
        <p>{lesson.detail}</p>
        <details><summary>Data & source files</summary><pre tabIndex={0}>{JSON.stringify({sources:data.context,sample:data.schemas[lesson.schema]||{}},null,2)}</pre><ul className="source-files">{lesson.files.map(file=><li key={file}><code>{file}</code></li>)}</ul></details>
      </div>}
    </details>
  </main>;
}
