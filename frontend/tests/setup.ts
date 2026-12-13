import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";

// findBy*/waitFor wait up to 5 s (default 1 s). The first render of a lazy-loaded page has to
// load and transform its module, which can take over a second on Windows.
configure({ asyncUtilTimeout: 5000 });

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.className = "";
  vi.restoreAllMocks();
});

// jsdom lacks matchMedia.
if (!window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
      addListener: () => {},
      removeListener: () => {},
      onchange: null,
      dispatchEvent: () => false,
    }),
  });
}

// jsdom lacks ResizeObserver and scrollIntoView (used by cmdk / Radix).
class RO {
  observe() {}
  unobserve() {}
  disconnect() {}
}
(globalThis as unknown as { ResizeObserver: typeof RO }).ResizeObserver ??= RO;
Element.prototype.scrollIntoView ??= function () {};

// jsdom has no WebGL: make getContext return null quietly so the 2D fallback is used.
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext;

// framer-motion's whileInView needs IntersectionObserver.
class IO {
  constructor(private cb: IntersectionObserverCallback) {}
  observe(el: Element) {
    this.cb([{ isIntersecting: true, target: el } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
  }
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
  root = null;
  rootMargin = "";
  thresholds = [];
}
(globalThis as unknown as { IntersectionObserver: typeof IO }).IntersectionObserver ??= IO;

// A WebSocket stub: tests drive live events by calling FakeWebSocket.emit().
export class FakeWebSocket {
  static instances: FakeWebSocket[] = [];
  onopen: ((e: unknown) => void) | null = null;
  onmessage: ((e: { data: string }) => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  url: string;
  constructor(url: string) {
    this.url = url;
    FakeWebSocket.instances.push(this);
    setTimeout(() => this.onopen?.({}), 0);
  }
  close() {}
  send() {}
  static emit(event: unknown) {
    for (const ws of FakeWebSocket.instances) ws.onmessage?.({ data: JSON.stringify(event) });
  }
}
(globalThis as unknown as { WebSocket: unknown }).WebSocket = FakeWebSocket;
afterEach(() => {
  FakeWebSocket.instances = [];
});
