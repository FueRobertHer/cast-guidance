import { describe, expect, it } from 'vitest';
import { DATA_TAG } from '../src/data5e/config';
import { describeNewestRelease, isNewerRelease, newestCompatibleTag } from './data-release';

describe('newestCompatibleTag', () => {
  it('takes the highest compatible version, whatever the order', () => {
    const body = [
      { name: 'v2.9.0' },
      { name: 'v2.41.2' },
      { name: 'v2.41.10' },
      { name: 'nightly' },
    ];
    expect(newestCompatibleTag(body)).toBe('v2.41.10');
  });

  it('throws on an answer that is not a list, or holds nothing compatible', () => {
    expect(() => newestCompatibleTag({ message: 'rate limited' })).toThrow('list');
    expect(() => newestCompatibleTag([{ name: 'nightly' }, null, 3])).toThrow('compatible');
  });
});

describe('isNewerRelease', () => {
  it('compares each part as a number', () => {
    expect(isNewerRelease('v2.41.1', 'v2.41.0')).toBe(true);
    expect(isNewerRelease('v2.42.0', 'v2.41.9')).toBe(true);
    expect(isNewerRelease('v2.41.10', 'v2.41.9')).toBe(true);
    expect(isNewerRelease('v2.41.0', 'v2.41.0')).toBe(false);
    expect(isNewerRelease('v2.40.9', 'v2.41.0')).toBe(false);
  });

  it('is false when either is not a version', () => {
    expect(isNewerRelease('nightly', 'v2.41.0')).toBe(false);
    expect(isNewerRelease('v2.42.0', 'main')).toBe(false);
  });
});

describe('describeNewestRelease', () => {
  it('says a newer tag is a pending bump', () => {
    const text = describeNewestRelease('v2.41.0', 'v2.42.0');
    expect(text).toContain('### Newest data release');
    expect(text).toContain('`v2.42.0`');
    expect(text).toContain('newer than the pin');
  });

  it('says the pin is current when nothing is newer', () => {
    expect(describeNewestRelease(DATA_TAG, DATA_TAG)).toContain('the pin is current');
  });

  it('says so when the lookup failed, rather than claiming the pin is current', () => {
    const text = describeNewestRelease(DATA_TAG, undefined);
    expect(text).toContain('could not be looked up');
    expect(text).not.toContain('current');
  });
});
