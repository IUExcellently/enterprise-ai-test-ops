import React, {useState} from 'react';
import {createRoot} from 'react-dom/client';

function VenuePanel({onPick}: {onPick: () => void}) {
  const [state, setState] = useState<'idle'|'loading'|'ready'>('idle');
  function loadVenue() {
    setState('loading');
    setTimeout(() => setState('ready'), 120);
  }
  return <section data-testid="venue-panel">
    <button data-testid="load" disabled={state!=='idle'} onClick={loadVenue}>加载场地</button>
    <button data-testid="pick" disabled={state!=='ready'} onClick={onPick}>选择东厅</button>
  </section>;
}

function RoutingMenu() {
  const [expanded,setExpanded]=useState(false);
  const [result,setResult]=useState('未选择');
  const onToggle=()=>setExpanded(!expanded);
  return <main>
    <button data-testid="toggle" aria-expanded={expanded} onClick={onToggle}>活动菜单</button>
    {expanded && <VenuePanel onPick={()=>setResult('已选择东厅')}/>}
    <output data-testid="result">{result}</output>
  </main>;
}
createRoot(document.getElementById('app')!).render(<RoutingMenu/>);
