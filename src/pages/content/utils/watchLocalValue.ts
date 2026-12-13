import { startMachine } from '@/features/plugins/runtime/stateMachine';

type Snapshot<T> = { status: 'loading' } | { status: 'ready'; value: T };
type Loaded = { type: 'value'; value: unknown };

/** The first change retires the initial read. Stopping a workspace also retires any late read. */
export function watchLocalValue<T>(key: string, decode: (raw: unknown) => T, refresh: () => void) {
  const machine = startMachine<Snapshot<T>, Loaded>(
    {
      id: 'watchLocalValue',
      transition: (_state, event) => ({
        status: 'ready',
        value: decode(event.value),
      }),
      effects: {
        loading: (stay) => {
          void chrome.storage.local
            .get(key)
            .then((items) => stay.send({ type: 'value', value: items[key] }))
            .catch(() => stay.send({ type: 'value', value: null }));
        },
      },
    },
    { status: 'loading' },
  );
  const change = (changes: Record<string, chrome.storage.StorageChange>, area: string) => {
    if (area === 'local' && Object.hasOwn(changes, key))
      machine.send({ type: 'value', value: changes[key].newValue });
  };
  chrome.storage.onChanged.addListener(change);
  machine.subscribe(refresh);
  return {
    get: () => machine.state,
    stop: () => {
      chrome.storage.onChanged.removeListener(change);
      void machine.stop();
    },
  };
}
