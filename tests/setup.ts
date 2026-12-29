// The little of a browser that the modules under test touch when they load.
const items = new Map<string, string>()
Object.assign(globalThis, {
  window: Object.assign(new EventTarget(), { matchMedia: () => ({ matches: false }) }),
  localStorage: {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
  },
})
