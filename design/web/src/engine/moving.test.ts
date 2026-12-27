import { expect, it, vi } from 'vite-plus/test';
import { followMotion, isAnyMoving } from './moving';

it('knows what still moves from what began, and forgets what is over', () => {
  class Element {
    isConnected = true;
    playState = 'running';
    getAnimations = vi.fn(() => [
      { playState: this.playState, effect: { getComputedTiming: () => ({ endTime: 300 }) } },
    ]);
    animate() {}
  }
  const { animate } = Element.prototype;
  const page = Object.assign(new EventTarget(), { querySelectorAll: () => [] });
  vi.stubGlobal('Element', Element);
  vi.stubGlobal('document', page);
  const controller = new AbortController();
  const onStart = vi.fn();
  followMotion(controller.signal, onStart);
  const begin = (type: string, target: Element) =>
    page.dispatchEvent(Object.defineProperty(new Event(type), 'target', { value: target }));
  const isRunning = () => isAnyMoving(({ playState }) => playState === 'running');
  const [faded, moved] = [new Element(), new Element()];

  expect(isRunning()).toBe(false);
  begin('transitionrun', faded);
  expect(onStart).not.toHaveBeenCalled();
  expect(isRunning()).toBe(true);
  faded.playState = 'finished';
  moved.animate();
  expect(isRunning()).toBe(true);
  moved.isConnected = false;
  expect(isRunning()).toBe(false);
  const { calls } = faded.getAnimations.mock;
  const before = calls.length;
  isRunning();
  expect(calls.length).toBe(before);

  begin('animationstart', moved);
  expect(onStart).toHaveBeenCalledWith(moved);
  controller.abort();
  expect(Element.prototype.animate).toBe(animate);
  expect(isRunning()).toBe(false);
  vi.unstubAllGlobals();
});
