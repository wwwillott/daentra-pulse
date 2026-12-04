// Streamlit components-v1 message protocol + standalone host detection.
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
  const setValue = value => send('streamlit:setComponentValue', { value });
  const receive = event => {
    if (event.source !== win.parent || event.data?.type !== 'streamlit:render') return;
    parentOrigin = event.origin && event.origin !== 'null' ? event.origin : '*';
    onRender(event.data.args ?? {});
  };
  win.addEventListener('message', receive);
  send('streamlit:componentReady', { apiVersion: 1 });
  return { resize, setValue, dispose: () => win.removeEventListener('message', receive) };
}

export function isEmbeddedInStreamlit(win) {
  try {
    return Boolean(win && win.parent && win.parent !== win);
  } catch {
    return true;
  }
}
