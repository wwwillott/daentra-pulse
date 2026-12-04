import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import Tutorial from './tutorial/Tutorial';
import PulseCursor from './PulseCursor';
import { connectStreamlit } from './bridge.mjs';

const element = document.getElementById('root');
const root = createRoot(element);
const bridge = connectStreamlit(window, args => root.render(<><PulseCursor/>{args.mode === 'tutorial'
  ? <Tutorial key={JSON.stringify([args.data?.context, args.data?.example, args.data?.model?.surge, args.lessons?.map(l=>l.id)])} data={args.data} lessons={args.lessons}/>
  : <App clinics={args.clinics} />}</>), () => element.getBoundingClientRect().height + 8);
const observer = new ResizeObserver(bridge.resize);
observer.observe(element);
// Keep the mounted component and bridge alive when browser Back restores bfcache.
// The browser releases this document's resources when it actually unloads.
