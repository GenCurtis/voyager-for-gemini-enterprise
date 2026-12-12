import { vi } from 'vitest';

/** Wrap the page script's click listener so a dispatched click reads as a person's. */
export function treatClicksAsUserEvents(target: EventTarget = document): void {
  const original = target.addEventListener;
  vi.spyOn(target, 'addEventListener').mockImplementation(function (
    this: EventTarget,
    type: string,
    listener: EventListenerOrEventListenerObject | null,
    options?: boolean | AddEventListenerOptions,
  ) {
    if (type !== 'click' || typeof listener !== 'function') {
      return original.call(this, type, listener, options);
    }
    const asUser = (event: Event) =>
      listener(
        new Proxy(event, {
          get: (target, key) => {
            if (key === 'isTrusted') return true;
            const value = Reflect.get(target, key, target) as unknown;
            return typeof value === 'function' ? value.bind(target) : value;
          },
        }),
      );
    return original.call(this, type, asUser, options);
  });
}
