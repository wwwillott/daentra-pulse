// The small read-only subset of Streamlit's components-v1 message protocol.
// No component values are sent back: opening a brief never reruns Python.
export function connectStreamlit(win, onRender, measure) {
  let lastHeight = 0;
  let parentOrigin = '*';
  const send = (type, payload) => win.parent.postMessage({ isStreamlitMessage: true, type, ...payload }, parentOrigin);
  const resize = () => {
    const height = Math.max(1, Math.ceil(measure()));
    if (!Number.isFinite(height) || height === lastHeight) return;
    lastHeight = height;
    send('streamlit:setFrameHeight', { height });
  };
  const receive = event => {
    if (event.source !== win.parent || event.data?.type !== 'streamlit:render') return;
    // Lock subsequent notifications to the parent that rendered the component.
    parentOrigin = event.origin && event.origin !== 'null' ? event.origin : '*';
    onRender(event.data.args ?? {});
  };
  win.addEventListener('message', receive);
  send('streamlit:componentReady', { apiVersion: 1 });
  return { resize, dispose: () => win.removeEventListener('message', receive) };
}
