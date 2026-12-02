// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  avatarInitials,
  isValidAvatarDataUrl,
  MAX_AVATAR_DATA_URL_BYTES,
  resizeAvatarFile,
} from './avatar';

const VALID_JPEG = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==';
const VALID_PNG = 'data:image/png;base64,iVBORw0KGgo=';
const VALID_WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQ';

describe('isValidAvatarDataUrl', () => {
  it('accepts jpeg, png, and webp base64 data URLs within the size cap', () => {
    expect(isValidAvatarDataUrl(VALID_JPEG)).toBe(true);
    expect(isValidAvatarDataUrl(VALID_PNG)).toBe(true);
    expect(isValidAvatarDataUrl(VALID_WEBP)).toBe(true);
  });

  it('enforces the exact 64 KB cap', () => {
    const prefix = 'data:image/jpeg;base64,';
    const atCap = prefix + 'A'.repeat(MAX_AVATAR_DATA_URL_BYTES - prefix.length);
    const overCap = `${atCap}A`;
    expect(atCap.length).toBe(MAX_AVATAR_DATA_URL_BYTES);
    expect(isValidAvatarDataUrl(atCap)).toBe(true);
    expect(isValidAvatarDataUrl(overCap)).toBe(false);
  });

  it('rejects SVG, remote URLs, non-raster types, malformed base64, and non-strings', () => {
    const bad: unknown[] = [
      'data:image/svg+xml;base64,PHN2ZyBvbmxvYWQ9YWxlcnQoMSk+PC9zdmc+',
      'data:image/svg+xml,<svg onload=alert(1)>',
      'data:image/gif;base64,R0lGODlhAQABAAAAACw=',
      'data:text/html;base64,PHNjcmlwdD4=',
      'https://example.com/avatar.jpg',
      'javascript:alert(1)',
      'data:image/jpeg;base64,',
      'data:image/jpeg;base64,not valid!',
      '',
      null,
      undefined,
      42,
      { url: VALID_JPEG },
    ];
    for (const input of bad) {
      expect(isValidAvatarDataUrl(input), String(input)).toBe(false);
    }
  });
});

describe('avatarInitials', () => {
  it('takes up to two uppercased initials and falls back to ?', () => {
    expect(avatarInitials('Aria Vance')).toBe('AV');
    expect(avatarInitials('gandalf')).toBe('G');
    expect(avatarInitials('  Elara  Moon  Shadow  ')).toBe('EM');
    expect(avatarInitials('   ')).toBe('?');
  });
});

describe('resizeAvatarFile', () => {
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  const originalImage = globalThis.Image;

  afterEach(() => {
    vi.restoreAllMocks();
    if (originalCreateImageBitmap === undefined) {
      Reflect.deleteProperty(globalThis, 'createImageBitmap');
    } else {
      Object.defineProperty(globalThis, 'createImageBitmap', {
        value: originalCreateImageBitmap,
        configurable: true,
        writable: true,
      });
    }
    Object.defineProperty(globalThis, 'Image', {
      value: originalImage,
      configurable: true,
      writable: true,
    });
  });

  function mockCanvas(toDataURL: (type?: string, quality?: unknown) => string) {
    const drawImage = vi.fn();
    const origCreateElement = document.createElement.bind(document);
    vi.spyOn(document, 'createElement').mockImplementation(((tag: string) => {
      if (tag === 'canvas') {
        return {
          width: 0,
          height: 0,
          getContext: () => ({ drawImage }),
          toDataURL: vi.fn(toDataURL),
        } as unknown as HTMLCanvasElement;
      }
      return origCreateElement(tag);
    }) as typeof document.createElement);
    return { drawImage };
  }

  it('center-crops rectangular images to 128x128 via createImageBitmap and closes the bitmap', async () => {
    const close = vi.fn();
    const bitmap = { width: 400, height: 200, close };
    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: vi.fn(() => Promise.resolve(bitmap)),
      configurable: true,
      writable: true,
    });
    const toDataURL = vi.fn(() => VALID_JPEG);
    const { drawImage } = mockCanvas(toDataURL);

    const file = new File([new Uint8Array([1, 2, 3])], 'portrait.png', { type: 'image/png' });
    const out = await resizeAvatarFile(file);

    expect(out).toBe(VALID_JPEG);
    expect(drawImage).toHaveBeenCalledWith(bitmap, 100, 0, 200, 200, 0, 0, 128, 128);
    expect(toDataURL).toHaveBeenCalledWith('image/jpeg', 0.82);
    expect(close).toHaveBeenCalledOnce();
  });

  it('falls back to quality 0.6 when quality 0.82 exceeds 64 KB', async () => {
    const bitmap = { width: 128, height: 128, close: vi.fn() };
    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: vi.fn(() => Promise.resolve(bitmap)),
      configurable: true,
      writable: true,
    });
    const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_BYTES)}`;
    const toDataURL = vi.fn((_type?: string, quality?: unknown) =>
      quality === 0.82 ? oversized : VALID_JPEG,
    );
    mockCanvas(toDataURL);

    const file = new File([new Uint8Array([1, 2, 3])], 'big.jpg', { type: 'image/jpeg' });
    const out = await resizeAvatarFile(file);

    expect(out).toBe(VALID_JPEG);
    expect(toDataURL).toHaveBeenNthCalledWith(1, 'image/jpeg', 0.82);
    expect(toDataURL).toHaveBeenNthCalledWith(2, 'image/jpeg', 0.6);
  });

  it('rejects when even quality 0.6 exceeds 64 KB', async () => {
    const bitmap = { width: 128, height: 128, close: vi.fn() };
    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: vi.fn(() => Promise.resolve(bitmap)),
      configurable: true,
      writable: true,
    });
    const oversized = `data:image/jpeg;base64,${'A'.repeat(MAX_AVATAR_DATA_URL_BYTES)}`;
    mockCanvas(() => oversized);

    const file = new File([new Uint8Array([1, 2, 3])], 'huge.jpg', { type: 'image/jpeg' });
    await expect(resizeAvatarFile(file)).rejects.toThrow(/too large/i);
  });

  it('falls back to FileReader + Image when createImageBitmap is unavailable', async () => {
    Reflect.deleteProperty(globalThis, 'createImageBitmap');
    class FakeImage {
      naturalWidth = 100;
      naturalHeight = 300;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    Object.defineProperty(globalThis, 'Image', {
      value: FakeImage,
      configurable: true,
      writable: true,
    });
    const { drawImage } = mockCanvas(() => VALID_JPEG);

    const file = new File([new Uint8Array([1, 2, 3])], 'tall.webp', { type: 'image/webp' });
    const out = await resizeAvatarFile(file);

    expect(out).toBe(VALID_JPEG);
    expect(drawImage).toHaveBeenCalledWith(expect.any(FakeImage), 0, 100, 100, 100, 0, 0, 128, 128);
  });

  it('rejects SVG, empty, non-image, and corrupt files cleanly', async () => {
    const svgByType = new File(['<svg/>'], 'evil.png', { type: 'image/svg+xml' });
    await expect(resizeAvatarFile(svgByType)).rejects.toThrow(/PNG, JPEG, or WebP/i);

    const svgByExt = new File(['<svg/>'], 'evil.svg', { type: '' });
    await expect(resizeAvatarFile(svgByExt)).rejects.toThrow(/PNG, JPEG, or WebP/i);

    const empty = new File([], 'empty.png', { type: 'image/png' });
    await expect(resizeAvatarFile(empty)).rejects.toThrow(/empty/i);

    const textFile = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    await expect(resizeAvatarFile(textFile)).rejects.toThrow(/PNG, JPEG, or WebP/i);

    Object.defineProperty(globalThis, 'createImageBitmap', {
      value: vi.fn(() => Promise.reject(new Error('bad image'))),
      configurable: true,
      writable: true,
    });
    const corrupt = new File([new Uint8Array([0, 1, 2])], 'corrupt.jpg', { type: 'image/jpeg' });
    await expect(resizeAvatarFile(corrupt)).rejects.toThrow(/Could not decode/i);
  });
});
