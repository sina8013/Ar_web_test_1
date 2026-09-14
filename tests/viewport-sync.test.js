import { afterEach, expect, it, vi } from 'vitest';
import { observeARViewport } from '../src/ar/viewport-sync.js';

afterEach(() => vi.unstubAllGlobals());

it('resizes from container changes, coalesces events and disconnects on exit', () => {
  let callback;
  let observed;
  let pending;
  const disconnect = vi.fn();
  const viewport = new EventTarget();
  const video = new EventTarget();
  const mindar = { video, controller: {}, container: { clientWidth: 320, clientHeight: 480 }, resize: vi.fn() };
  vi.stubGlobal('requestAnimationFrame', vi.fn((fn) => { pending = fn; return 1; }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  const stop = observeARViewport(mindar, { viewport, ResizeObserver: class {
    constructor(fn) { callback = fn; }
    observe(element) { observed = element; }
    disconnect() { disconnect(); }
  } });
  expect(observed).toBe(mindar.container);
  callback(); viewport.dispatchEvent(new Event('resize'));
  expect(requestAnimationFrame).toHaveBeenCalledTimes(1);
  pending(); expect(mindar.resize).toHaveBeenCalledTimes(1);
  mindar.container.clientHeight = 380;
  callback(); pending(); expect(mindar.resize).toHaveBeenCalledTimes(2);
  mindar.container.clientHeight = 0;
  callback(); pending(); expect(mindar.resize).toHaveBeenCalledTimes(2);
  video.dispatchEvent(new Event('resize'));
  stop(); pending();
  expect(cancelAnimationFrame).toHaveBeenCalled();
  expect(disconnect).toHaveBeenCalledOnce();
  expect(mindar.resize).toHaveBeenCalledTimes(2);
});
