import { calculateAllocation, ease, fmt, linePath } from './math.mjs';

const mint='#79dcc5', blue='#a5b9eb', muted='#a2b2bd', line='#40525e';
function Label({x,y,children,color=muted,size=20}) { return <text x={x} y={y} textAnchor="middle" fill={color} fontSize={size}>{children}</text>; }
function Link({x1,y1,x2,y2,p}) {
  const t=ease(p);
  return <g><path d={`M${x1} ${y1}L${x2} ${y2}`} stroke={line} strokeWidth="2"/>
    <circle r="5" fill={mint} cx={x1+(x2-x1)*t} cy={y1+(y2-y1)*t} opacity={p>0&&p<1?1:0}/></g>;
}
function Database({x,y}) {
  return <g transform={`translate(${x} ${y})`} fill="#15272c" stroke={mint} strokeWidth="2"><path d="M-42-30v60c0 24 84 24 84 0v-60"/><ellipse cy="-30" rx="42" ry="14"/><path d="M-42 0c0 24 84 24 84 0"/></g>;
}
function Clinic({x,y,scale=1}) {
  return <g transform={`translate(${x} ${y}) scale(${scale})`} stroke={mint} strokeWidth="2" fill="#15272c"><rect x="-56" y="-50" width="112" height="108" rx="8"/><path d="M-64-28H64M-16 58V20h32v38"/><path d="M-6-13H6M0-19V-7" strokeWidth="4"/>{[-35,35].map(dx=><g key={dx}><rect x={dx-7} y="-9" width="14" height="14"/><rect x={dx-7} y="21" width="14" height="14"/></g>)}</g>;
}
function PublicInputs({p}) {
  return <g>
    <Database x={125} y={115}/><Label x={125} y={198}>Clinics</Label>
    <g transform="translate(360 115)" fill="none" stroke={blue} strokeWidth="3"><circle r="30"/><path d="m22 22 26 26M-19 9l12-18 13 10 15-15"/></g><Label x={360} y={198}>Searches</Label>
    <g transform="translate(595 115)" fill="none" stroke={blue} strokeWidth="2.5"><circle cx="14" cy="-15" r="24"/><path fill="#121b23" d="M-42 16c-15-28 18-48 35-28 29-13 50 31 17 31H-37"/><path d="m-25 30-5 14m30-14-5 14m30-14-5 14"/></g><Label x={595} y={198}>Weather</Label>
    {[125,360,595].map((x,i)=><Link key={x} x1={x} y1={218} x2={360} y2={278} p={p*1.6-i*.15}/>)}
    <rect x="282" y="267" width="156" height="40" rx="9" fill="#17322f" stroke={mint}/><Label x={360} y={294} color={mint} size={18}>Pipeline inputs</Label>
  </g>;
}
function Records({p}) {
  return <g>{[0,1,2].map((i)=><g key={i} transform={`translate(${90+ease(p*1.5)*55} ${70+i*75+(1-i)*ease(p*1.5)*22})`}>
    <rect width="140" height="54" rx="7" fill="#17232c" stroke={blue}/><circle cx="24" cy="22" r="7" fill={blue}/><path d="M13 43c0-17 22-17 22 0M49 18h70M49 31h50" stroke={blue} strokeWidth="2"/></g>)}
    <Link x1={305} y1={170} x2={420} y2={170} p={p*1.5-.2}/><Clinic x={510} y={160}/>
    <Label x={175} y={304}>3 providers</Label><Label x={510} y={278} color={mint}>1 clinic · ~5 operatories</Label><Label x={510} y={307} size={15}>Illustrative dental facility</Label>
  </g>;
}
function Signal({data,p}) {
  const s=data.signals, low=Math.min(0,...s.raw,...s.baseline), high=Math.max(100,...s.raw,...s.baseline);
  return <g transform="translate(70 48)">
    {[0,1,2].map(i=><path key={i} d={`M0 ${i*95}H580`} stroke={line} opacity=".5"/>)}
    <path d={linePath(s.baseline,580,190,low,high)} fill="none" stroke={blue} strokeWidth="2.5" strokeDasharray="7 6"/>
    <path d={linePath(s.raw,580,190,low,high)} fill="none" stroke={mint} strokeWidth="3.5" pathLength="1" strokeDasharray="1" strokeDashoffset={1-Math.max(.03,ease(p*1.6))}/>
    {s.raw.map((v,i)=><line key={i} x1={i*580/Math.max(1,s.raw.length-1)} x2={i*580/Math.max(1,s.raw.length-1)} y1={190-(v-low)/(high-low)*190} y2={190-(s.baseline[i]-low)/(high-low)*190} stroke="#ee9199" strokeWidth="5" opacity={v>s.baseline[i]&&p>.4?.5:0}/>)}
    <Label x={100} y={240} color={mint}>Search interest</Label><Label x={420} y={240} color={blue}>Usual rhythm</Label>
  </g>;
}
function Inputs({data,p}) {
  const row=Math.min(13,Math.floor(p*14));
  return <g><g transform="translate(135 25)">{data.tensor.scaled.map((values,i)=>values.map((v,j)=><rect key={`${i}-${j}`} x={j*25} y={i*19} width="20" height="14" rx="3" fill={v>=0?mint:blue} opacity={.2+Math.min(3,Math.abs(v))*.2} stroke={i===row?'#edf3f5':'none'}/>))}</g>
    <Label x={250} y={320}>14 days × 10 features</Label><Link x1={405} y1={155} x2={490} y2={155} p={p}/>
    <g transform="translate(555 155)" fill="#17232c" stroke={mint} strokeWidth="2"><rect x="-38" y="-38" width="76" height="76" rx="10"/>{[-24,0,24].map(i=><path key={i} d={`M${i}-50v12M${i}38v12M-50 ${i}h12M38 ${i}h12`}/>)}<rect x="-19" y="-19" width="38" height="38" rx="4" fill="#25453f"/></g><Label x={555} y={237} color={mint}>Model input</Label>
  </g>;
}
function Prediction({data,p}) {
  const weights=data.model.attention,max=Math.max(...weights,.001);
  const layers=[[110,3],[255,5],[400,3]];
  return <g>{layers.slice(0,-1).flatMap(([x,n],li)=>Array.from({length:n},(_,i)=>Array.from({length:layers[li+1][1]},(_,j)=><path key={`${li}-${i}-${j}`} d={`M${x} ${90+i*40+(5-n)*20}L${layers[li+1][0]} ${90+j*40+(5-layers[li+1][1])*20}`} stroke={p>(li+1)*.18?mint:line} opacity=".3"/>)))}
    {layers.map(([x,n],li)=><g key={x}>{Array.from({length:n},(_,i)=><circle key={i} cx={x} cy={90+i*40+(5-n)*20} r="12" fill={p>(li+i*.08)*.2?'#294f46':'#17232c'} stroke={mint} strokeWidth="2"/>)}</g>)}
    <Link x1={425} y1={170} x2={510} y2={170} p={p*1.5-.3}/><Label x={605} y={180} size={52} color={mint}>{fmt(data.model.surge)}×</Label><Label x={605} y={216} size={18}>72-hour demand</Label>
    {weights.map((w,i)=><rect key={i} x={95+i*23} y={300-w/max*35} width="14" height={w/max*35} rx="2" fill={blue} opacity={.3+.7*ease(p*2-i*.04)}/>)}
    <Label x={250} y={337} size={16}>Attention weighs the recent days</Label>
  </g>;
}
function Capacity({data,p}) {
  const result=calculateAllocation(data.example,data.constants);
  const draw=(count,x,active,color)=> <g transform={`translate(${x} 85)`}>{Array.from({length:Math.min(count,20)},(_,i)=><g key={i} transform={`translate(${i%4*32} ${Math.floor(i/4)*25})`} opacity={i<active?1:.15}><rect width="24" height="17" rx="3" fill="#15272c" stroke={color}/><path d="M5 6h10" stroke={color}/><circle cx="18" cy="11" r="1.5" fill={color}/></g>)}</g>;
  return <g transform="translate(0 25)"><Clinic x={105} y={150} scale={.8}/><Link x1={160} y1={150} x2={265} y2={150} p={p*1.6}/>
    {draw(result.static,275,result.static,blue)}{draw(result.dynamic,520,Math.ceil(ease(p*1.5-.2)*result.dynamic),mint)}
    <Label x={105} y={244}>Clinic</Label><Label x={332} y={244} color={blue}>Static peak</Label><Label x={577} y={244} color={mint}>Pulse plan</Label>
  </g>;
}

// Visual renderers are independent of editable lesson text and order.
export const FLOW_VISUALS={sources:PublicInputs,facilities:Records,signals:Signal,tensor:Inputs,attention:Prediction,allocation:Capacity};
export function flowDescription(data,lesson) {
  const key=lesson.scene||lesson.id;
  let values='';
  if(key==='facilities') values='Illustrative example: three providers become one dental clinic with five estimated operatories.';
  if(key==='signals') values=`Latest search index ${fmt(data.signals.raw.at(-1))}; reconstructed baseline ${fmt(data.signals.baseline.at(-1))}; residual ${fmt(data.signals.residual.at(-1))}.`;
  if(key==='tensor') values='Fourteen rows and ten columns of standardized features, using the active scenario.';
  if(key==='attention') values=`Current predicted demand multiplier: ${fmt(data.model.surge)} times baseline over 72 hours.`;
  if(key==='allocation') {
    const a=calculateAllocation(data.example,data.constants);
    values=`Selected example: ${data.example.name}, ${fmt(data.example.operatories)} estimated operatories. ${a.static} static GPUs versus ${a.dynamic} planned GPUs. Estimated monthly ${a.savings<0?'additional cost':'savings'}: ${fmt(Math.abs(a.savings))} dollars.`;
  }
  return `${lesson.visual_caption||lesson.summary} ${values}`.trim();
}
export default function FlowVisual({data,lesson,previous,progress,reduced,playing=false}) {
  const Scene=FLOW_VISUALS[lesson.scene||lesson.id];
  const Previous=previous&&FLOW_VISUALS[previous.scene||previous.id];
  const mix=reduced||!Previous||!playing?1:Math.min(1,progress/.065);
  return <svg className="flow-visual" viewBox="0 0 720 360" role="img" aria-label={flowDescription(data,lesson)}>
    {Previous&&mix<1&&<g opacity={1-mix}><Previous data={data} p={1}/></g>}
    <g opacity={mix}>{Scene?<Scene data={data} p={reduced?1:progress}/>:<Label x={360} y={180}>{lesson.label}</Label>}</g>
  </svg>;
}

export function FlowReadout({data,lesson}) {
  const key=lesson.scene||lesson.id;
  if(key!=='allocation') return null;
  const a=calculateAllocation(data.example,data.constants);
  return <p className="flow-readout">Selected clinic · {fmt(data.example.operatories)} estimated operatories<br/><strong>{a.dynamic} planned / {a.static} static GPUs</strong><span> · ${fmt(Math.abs(a.savings),0)}/mo {a.savings<0?'extra':'saved'}</span>{Math.max(a.static,a.dynamic)>20&&<small>Up to 20 GPU units pictured; totals are exact.</small>}</p>;
}
