// MindAR listens to window.resize, but embedded WebViews and Safari can resize
// the AR container without that event. Always measure the container, not screen.
export const observeARViewport = (mindar, { ResizeObserver: Observer = globalThis.ResizeObserver, viewport = globalThis.visualViewport } = {}) => {
  let frame = null;
  let disposed = false;
  const sync = () => {
    frame = null;
    if (disposed || !mindar.video || !mindar.controller) return;
    if (mindar.container.clientWidth <= 0 || mindar.container.clientHeight <= 0) return;
    mindar.resize();
  };
  const schedule = () => {
    if (!disposed && frame === null) frame = requestAnimationFrame(sync);
  };
  const observer = Observer ? new Observer(schedule) : null;
  observer?.observe(mindar.container);
  mindar.video?.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  schedule();
  return () => {
    disposed = true;
    if (frame !== null) cancelAnimationFrame(frame);
    observer?.disconnect();
    mindar.video?.removeEventListener('resize', schedule);
    viewport?.removeEventListener('resize', schedule);
  };
};
