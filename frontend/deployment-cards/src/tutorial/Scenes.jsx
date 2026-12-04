import { useState } from 'react';
import SpotlightCard from '../vendor/SpotlightCard';
import { calculateAllocation, fmt, ease, linePath } from './math.mjs';
import { usePointerEffects } from '../App';

function Diagram({ label, children, height = 330 }) {
  return <div className="diagram-scroll" tabIndex={0}><svg className="lesson-diagram" viewBox={`0 0 760 ${height}`} role="img" aria-label={label}>{children}</svg></div>;
}
function Box({ x, y, w=190, title, sub, active=false }) {
  return <g transform={`translate(${x} ${y})`}><rect width={w} height="64" rx="10" className={active ? 'diagram-box active' : 'diagram-box'}/><text x="16" y="27" className="diagram-title">{title}</text><text x="16" y="47" className="diagram-sub">{sub}</text></g>;
}
function Wire({ x1,y1,x2,y2,p,delay=0 }) {
  const t = ease((p-delay)*1.8);
  const x = (1-t)**3*x1 + 3*(1-t)**2*t*(x1+x2)/2 + 3*(1-t)*t*t*(x1+x2)/2 + t**3*x2;
  const y = y1 + (y2-y1)*t*t*(3-2*t);
  return <g><path d={`M${x1} ${y1} C${(x1+x2)/2} ${y1},${(x1+x2)/2} ${y2},${x2} ${y2}`} className="diagram-wire"/>
    <circle r="4" className="signal-packet" style={{ transform: `translate(${x}px, ${y}px)`, opacity:p>delay && t<1 ? 1 : 0 }}/></g>;
}
export function Sources({ data, progress:p }) {
  const streams = [['NPI registry','Provider & address records'],['Google Trends','Dental + medical searches'],['NWS + calendar','Alerts + dates']];
  return <><Diagram label="Three public streams are cached, aligned by date, and transformed into features.">
    {streams.map(([title,sub],i)=><g key={title}><Wire x1={218} y1={57+i*103} x2={330} y2={160} p={p} delay={i*.08}/><Box x={28} y={25+i*103} title={title} sub={sub} active={p>i*.08}/></g>)}
    <Box x={330} y={128} w={170} title="Local snapshots" sub="Source labels preserved" active={p>.45}/><Wire x1={500} y1={160} x2={550} y2={160} p={p} delay={.5}/><Box x={550} y={128} w={182} title="Daily observations" sub="90-day search window" active={p>.8}/>
  </Diagram><div className="source-ledger">
    {[['Clinics',data.context.clinic_source],['Search',data.context.trends_source],['Weather',data.context.weather_source]].map(([label,value])=><div key={label}><span>{label}</span><code>{value}</code></div>)}
  </div><p className="scene-caption">Current selection: {data.context.metro} · {data.context.clinic_count} clinics · {data.context.dates.start} to {data.context.dates.end}. Source IDs above describe this snapshot, including any fallback.</p></>;
}

export function Facilities({ progress:p }) {
  const rows = [['NPI A','120 MAIN ST'],['NPI B','120 Main St '],['NPI C','120 MAIN ST']];
  return <><Diagram label="Illustrative example: three unique provider records at the same normalized address become one facility with five estimated dental operatories.">
    {rows.map(([id,address],i)=> <g key={id} style={{transform:`translate(${ease((p-.1)*2)*65}px, ${(1-i)*ease((p-.1)*2)*20}px)`}}>
      <Box x={20} y={24+i*104} w={200} title={id} sub={address} active={p>.05+i*.12}/></g>)}
    <Wire x1={285} y1={160} x2={350} y2={160} p={p} delay={.3}/>
    <Box x={350} y={128} w={182} title="One facility" sub="3 unique NPIs · one ZIP" active={p>.5}/>
    <Wire x1={532} y1={160} x2={580} y2={160} p={p} delay={.55}/>
    <g transform="translate(600 94)"><text y="25" className="diagram-sub">DENTAL CAPACITY</text>
      {Array.from({length:5},(_,i)=><rect key={i} x={(i%3)*34} y={46+Math.floor(i/3)*34} width="24" height="24" rx="5" className="operatory" opacity={p>.6+i*.055 ? 1:.15}/>)}
      <text y="140" className="diagram-title">5 operatories</text></g>
  </Diagram><p className="scene-caption">Illustrative records, not real NPIs. Three providers × 1.6 = 4.8, rounded to five dental operatories. Location and staffing estimates are added to the facility table.</p></>;
}

export function Signals({ data, progress:p }) {
  const s=data.signals, max=Math.max(100,...s.raw,...s.baseline), min=Math.min(0,...s.baseline);
  return <><Diagram label="Search interest and its trailing FFT reconstruction. Rose lines mark positive residuals." height={310}>
    <g transform="translate(55 30)">
      {[0,50,100].map(v=><g key={v}><path d={`M0 ${190-(v-min)/(max-min)*190}H650`} className="chart-grid"/><text x="-12" y={194-(v-min)/(max-min)*190} textAnchor="end" className="diagram-sub">{v}</text></g>)}
      {s.raw.map((v,i)=><line key={i} x1={i*650/Math.max(1,s.raw.length-1)} x2={i*650/Math.max(1,s.raw.length-1)} y1={190-(v-min)/(max-min)*190} y2={190-(s.baseline[i]-min)/(max-min)*190} stroke="#ee9199" strokeWidth="5" opacity={v>s.baseline[i] && p>.6 ? .4 : 0}/>)}
      <path d={linePath(s.baseline,650,190,min,max)} className="baseline-path"/>
      <path d={linePath(s.raw,650,190,min,max)} className="interest-path" pathLength="1" strokeDasharray="1" strokeDashoffset={1-Math.max(.02,ease(p*1.5))}/>
      <text y="222" className="diagram-sub">{s.dates[0]}</text><text x="650" y="222" textAnchor="end" className="diagram-sub">{s.dates.at(-1)}</text>
      <text y="261" className="diagram-sub">Interest index · combined dental + medical clusters · last 30 days</text>
    </g>
  </Diagram><div className="plot-legend"><span className="mint">Search interest</span><span className="blue">FFT cyclic baseline</span><span className="rose">Positive residual</span></div>
    <div className="signal-readouts"><span>Dental velocity <strong>{fmt(s.dental_velocity.at(-1))}×</strong></span><span>Medical velocity <strong>{fmt(s.medical_velocity.at(-1))}×</strong></span><span>Latest residual <strong>{fmt(s.residual.at(-1))}</strong></span></div>
    <p className="scene-caption">Lines come from the active scenario’s features. The combined index is useful for relative changes; independently normalized search groups do not estimate patient volume.</p></>;
}

export function Tensor({ data, progress:p }) {
  const [selected,setSelected]=useState([13,0]);
  const t=data.tensor, [r,c]=selected, active=Math.min(13,Math.floor(p*14));
  return <div className="tensor-scene"><div className="tensor-scroll"><table className="tensor-table"><caption>Standardized input window · select a value</caption><thead><tr><th scope="col">Day</th>{t.columns.map((name,i)=><th scope="col" key={name} title={name}>F{i+1}</th>)}</tr></thead><tbody>
    {t.scaled.map((row,i)=><tr key={i} className={i===active ? 'scanning':''}><th scope="row">{t.dates[i]?.slice(5)}</th>{row.map((value,j)=><td key={j}><button aria-label={`${t.dates[i]}, ${t.columns[j]}, scaled ${value.toFixed(3)}`} aria-pressed={r===i&&c===j} onClick={()=>setSelected([i,j])} style={{background:`rgba(${value>=0 ? '121,220,197':'165,185,235'},${.07+Math.min(3,Math.abs(value))*.17})`}}>{value.toFixed(1)}</button></td>)}</tr>)}
  </tbody></table></div><div className="cell-inspector"><h3>{t.columns[c].replaceAll('_',' ')}</h3><p>{t.dates[r]}</p><dl><dt>Original value</dt><dd>{fmt(t.raw[r][c],4)}</dd><dt>Scaled model input</dt><dd>{fmt(t.scaled[r][c],4)}</dd></dl><ol className="feature-key">{t.columns.map((name,i)=><li key={name}><span>F{i+1}</span>{name.replaceAll('_',' ')}</li>)}</ol></div></div>;
}

export function Attention({ data, progress:p }) {
  const a=data.model.attention, max=Math.max(...a,.001);
  return <><Diagram label="A 14-day input passes through a two-layer GRU, temporal attention, and a bounded surge output." height={220}>
    <Box x={20} y={77} w={154} title="14 × 10 input" sub="Daily feature sequence" active/>
    <Wire x1={174} y1={109} x2={210} y2={109} p={p}/><Box x={210} y={77} w={160} title="GRU memory" sub="2 layers · 32 units" active={p>.25}/>
    <Wire x1={370} y1={109} x2={405} y2={109} p={p} delay={.25}/><Box x={405} y={77} w={160} title="Attention" sub="14 weighted days" active={p>.5}/>
    <Wire x1={565} y1={109} x2={604} y2={109} p={p} delay={.5}/><Box x={604} y={77} w={136} title={`${fmt(data.model.surge)}×`} sub="72-hour estimate" active={p>.8}/>
    <text x="380" y="195" textAnchor="middle" className="diagram-sub">32-value context → 16-value projection → 1 bounded output</text>
  </Diagram><div className="diagram-scroll"><div className="attention-bars" role="img" aria-label={`Attention weights for the selected 14 days, summing to ${fmt(a.reduce((x,y)=>x+y,0),4)}`}>
    {a.map((value,i)=><div key={i} className="attention-column" title={`${data.tensor.dates[i]}: ${(value*100).toFixed(2)}%`}><span>{fmt(value*100,1)}%</span><div className="attention-track"><div style={{transform:`scaleY(${value/max*(.12+.88*ease(p*2-i*.045))})`}}/></div><small>{data.tensor.dates[i]?.slice(5)}</small></div>)}
  </div></div><p className="scene-caption">Actual attention for this snapshot. Bar labels remain exact while the replay reveals their relative weights. The network diagram is schematic; the 72-hour estimate is from the synthetic-trained model.</p></>;
}

function Slider({ label, value, min, max, step=.05, onChange, unit='' }) {
  return <label className="tutorial-slider"><span>{label}<output>{fmt(value)}{unit}</output></span><input type="range" min={min} max={max} step={step} value={value} onChange={e=>onChange(Number(e.target.value))}/></label>;
}
function GPUUnits({ count, active, kind }) {
  return <div className={`gpu-units ${kind}`} aria-hidden="true">{Array.from({length:Math.min(count,48)},(_,i)=><span key={i} style={{opacity:i<active ? 1:.16,transform:`scale(${i<active ? 1:.88})`}}/>)}</div>;
}
export function Allocation({ data, progress:p, reduced }) {
  const [e,setE]=useState({...data.example});
  const effects=usePointerEffects();
  const result=calculateAllocation(e,data.constants), change=(key,value)=>setE(old=>({...old,[key]:value}));
  return <><p className="scene-caption">Starting from {data.example.illustrative ? 'an illustrative facility' : data.example.name}. These controls are local to the tutorial. Priority uses a fixed cohort reference of {fmt(e.max_operatories,0)} operatories; a larger experimental facility can reach the score ceiling of 100.</p>
    <div className="allocation-playground"><div className="allocation-controls">
      <Slider label="Demand multiplier" value={e.surge} min={.75} max={2.25} unit="×" onChange={v=>change('surge',v)}/>
      <Slider label="Estimated operatories" value={e.operatories} min={0} max={Math.max(40,data.example.operatories)} step={1} onChange={v=>change('operatories',v)}/>
      <Slider label="Elasticity · α" value={e.alpha} min={0} max={2.5} onChange={v=>change('alpha',v)}/>
      <Slider label="Reserve buffer · γ" value={e.gamma} min={0} max={5} step={.1} onChange={v=>change('gamma',v)}/>
      <details><summary>Experiment with priority weights</summary><Slider label="Demand weight · w₁" value={e.w1} min={0} max={2.5} onChange={v=>change('w1',v)}/><Slider label="Size weight · w₂" value={e.w2} min={0} max={2.5} onChange={v=>change('w2',v)}/><Slider label="Shortage weight · w₃" value={e.w3} min={0} max={2.5} onChange={v=>change('w3',v)}/><Slider label="Staffing pressure proxy" value={e.shortage} min={.25} max={.98} step={.01} onChange={v=>change('shortage',v)}/></details>
      <button className="text-button" onClick={()=>setE({...data.example})}>Reset to dashboard values</button>
    </div><SpotlightCard className="allocation-result" enabled={!reduced&&effects} spotlightColor="#79dcc5" intensity={.05} ambient={false} flare={false} grain={0} proximity={0} style={{'--spotlight-card-surface':'#121b23','--spotlight-card-shadow':'none'}}>
      <div className="gpu-heading"><span>Static peak</span><strong>{result.static} GPUs</strong></div><GPUUnits kind="static" count={result.static} active={Math.ceil(ease(p*2)*result.static)}/>
      <div className="gpu-heading"><span>Proposed capacity</span><strong>{result.dynamic} GPUs</strong></div><GPUUnits kind="dynamic" count={result.dynamic} active={Math.ceil(ease(p*2-.4)*result.dynamic)}/>
      {Math.max(result.static,result.dynamic)>48 && <small>Up to 48 units drawn; totals above are exact.</small>}
      <div className="allocation-totals" aria-live="polite" aria-atomic="true"><div><span>{result.savings<0?'Additional monthly cost':'Estimated monthly savings'}</span><strong className={result.savings<0?'rose':'mint'}>${fmt(Math.abs(result.savings),0)}</strong></div><div><span>Priority score</span><strong>{fmt(result.score,1)} / 100</strong></div><div><span>Modeled headroom</span><strong className={result.headroom<0?'rose':''}>{fmt(result.headroom,1)}%</strong></div></div>
      <p className="scene-caption">One facility · {data.constants.hours} hours · ${data.constants.rate}/GPU-hour. {result.headroom<0?'Capacity is below the modeled load.':'Headroom is an estimate, not an SLA guarantee.'}</p>
    </SpotlightCard></div><div className="worked-formula"><p className="scene-caption">Substituted inputs below are rounded for readability. Calculations keep full precision, which can affect rounding up at a GPU boundary.</p><code>ceil({fmt(e.operatories)} × {data.constants.gpu_per_operatory} × (1 + {fmt(e.alpha)} × max(0, {fmt(e.surge,6)} − 1)) + {fmt(e.gamma)}) = {result.dynamic} GPUs</code><code>({result.static} − {result.dynamic}) × {data.constants.hours} × ${data.constants.rate} = ${fmt(result.savings)} / month</code><code>{result.reference===0 ? 'Priority = 0 (all weights are zero; no division is performed)' : `Priority = clip(${fmt(result.terms.reduce((a,b)=>a+b,0),3)} / ${fmt(result.reference,3)} × 100, 0, 100) = ${fmt(result.score,1)}`}</code></div></>;
}

// Add a scene here and reference its key from tutorial/lessons.json.
export const SCENES = { sources: Sources, facilities: Facilities, signals: Signals, tensor: Tensor, attention: Attention, allocation: Allocation };
