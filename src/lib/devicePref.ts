import { useSyncExternalStore } from 'react';

/**
 * A preference of this device, kept in localStorage under its own key. Each
 * one used to write out the same few things: read the stored text, fall back
 * when storage is blocked, keep a choice storage refused in memory for this
 * tab, tell listeners, and hear another tab through the `storage` event. This
 * is that, once, with one `storage` listener for every preference.
 *
 * The preferences a backup carries are listed by hand in `stores/devicePrefs.ts`;
 * a test there fails when a `devicePref(` call is missing from it.
 */

/** Choices this tab made that storage refused, by key; null stands for removed. */
const unstored = new Map<string, string | null>();

/** A set of keys that listen together: one preference, or every key under a prefix. */
interface Channel {
  owns(key: string): boolean;
  listeners: Set<() => void>;
}

const channels = new Set<Channel>();
let listening = false;

function notify(channel: Channel): void {
  for (const listener of channel.listeners) listener();
}

/**
 * Another tab wrote a key (or, with a null key, cleared storage outright):
 * what this tab kept in memory for it is stale.
 */
function onStorage({ key }: StorageEvent): void {
  if (key === null) unstored.clear();
  else unstored.delete(key);
  for (const channel of channels) {
    if (key === null || channel.owns(key)) notify(channel);
  }
}

/** Listens on a channel. The one `storage` listener is added with the first subscriber and stays. */
function listen(channel: Channel, onChange: () => void): () => void {
  channel.listeners.add(onChange);
  if (!listening && typeof window !== 'undefined') {
    listening = true;
    window.addEventListener('storage', onStorage);
  }
  return () => {
    channel.listeners.delete(onChange);
  };
}

function readRaw(key: string): string | null {
  if (unstored.has(key)) return unstored.get(key) ?? null;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

/** Writes `value` (null removes the key). Storage that refuses leaves it in memory. */
function writeRaw(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
    unstored.delete(key);
  } catch {
    unstored.set(key, value);
  }
}

export interface DevicePref<T> {
  readonly key: string;
  /** The choice a stored text means; `null` is no key. */
  parse(raw: string | null): T;
  /** The choice now: this tab's unstored one, else storage's, else `fallback`. */
  get(): T;
  set(value: T): void;
  /** Re-renders when the choice changes here or in another tab. */
  use(): T;
  subscribe(onChange: () => void): () => void;
}

export interface DevicePrefOptions<T> {
  key: string;
  parse(raw: string | null): T;
  /** The text to store, or null to leave no key. */
  serialize(value: T): string | null;
  /** The choice when storage cannot be read at all. */
  fallback: T;
}

const made: string[] = [];

/** Every key `devicePref` has been called for so far, for the test that checks the backup list. */
export function devicePrefKeys(): readonly string[] {
  return made;
}

export function devicePref<T>(options: DevicePrefOptions<T>): DevicePref<T> {
  const { key, parse, serialize, fallback } = options;
  made.push(key);
  const channel: Channel = { owns: (k) => k === key, listeners: new Set() };
  channels.add(channel);
  const get = (): T => {
    if (unstored.has(key)) return parse(unstored.get(key) ?? null);
    try {
      return parse(localStorage.getItem(key));
    } catch {
      return fallback;
    }
  };
  const set = (value: T): void => {
    writeRaw(key, serialize(value));
    notify(channel);
  };
  const subscribe = (onChange: () => void) => listen(channel, onChange);
  return {
    key,
    parse,
    get,
    set,
    subscribe,
    use: () => useSyncExternalStore(subscribe, get, () => fallback),
  };
}

export interface DevicePrefFamily {
  /** The text kept under `key`, or null. */
  read(key: string): string | null;
  /** Keeps `value` under `key` (null removes it) and tells listeners. */
  write(key: string, value: string | null): void;
  subscribe(onChange: () => void): () => void;
  /** Drops every key under `prefix`, in storage and in memory. */
  forget(prefix: string): void;
}

/**
 * The keys under one prefix, for a preference kept per character. Reads and
 * writes by whole key; `forget` clears what a deleted character left.
 */
export function devicePrefFamily(prefix: string): DevicePrefFamily {
  const channel: Channel = { owns: (k) => k.startsWith(prefix), listeners: new Set() };
  channels.add(channel);
  return {
    read: readRaw,
    write(key, value) {
      writeRaw(key, value);
      notify(channel);
    },
    subscribe: (onChange) => listen(channel, onChange),
    forget(under) {
      for (const key of [...unstored.keys()]) {
        if (key.startsWith(under)) unstored.delete(key);
      }
      // Guarded: the owner is already gone by now, and a blocked storage must
      // not turn that into a failure.
      try {
        const keys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const key = localStorage.key(i);
          if (key?.startsWith(under)) keys.push(key);
        }
        for (const key of keys) localStorage.removeItem(key);
      } catch {
        // Nothing reachable to clear.
      }
      notify(channel);
    },
  };
}
