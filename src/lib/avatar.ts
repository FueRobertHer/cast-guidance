/**
 * Local character portrait helpers: validation, initials fallback, and
 * client-side square cropping/compression so portraits stay small and safe in
 * IndexedDB and JSON exports.
 */

/** Maximum allowed size of an inline portrait data URL (64 KB). */
export const MAX_AVATAR_DATA_URL_BYTES = 64_000;

/** Square output dimension (px) for resized portraits. */
const AVATAR_SIZE = 128;

/** Reject unreasonably huge source files before decoding into memory. */
const MAX_SOURCE_IMAGE_BYTES = 20 * 1024 * 1024;

const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/**
 * Only raster data URLs (`jpeg`, `png`, `webp`) under the byte cap are allowed.
 * `image/svg+xml` and external URLs are explicitly rejected for XSS and privacy
 * safety.
 */
const AVATAR_DATA_URL_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;

export function isValidAvatarDataUrl(v: unknown): v is string {
  return (
    typeof v === 'string' && v.length <= MAX_AVATAR_DATA_URL_BYTES && AVATAR_DATA_URL_RE.test(v)
  );
}

/** Up to two initials for the character monogram when no portrait is set. */
export function avatarInitials(name: string): string {
  const letters = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
  return letters === '' ? '?' : letters;
}

interface LoadedImage {
  source: CanvasImageSource;
  width: number;
  height: number;
  close?: () => void;
}

function readAsDataUrl(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Could not read portrait file.'));
    };
    reader.onerror = () => reject(new Error('Could not read portrait file.'));
    reader.readAsDataURL(file);
  });
}

async function loadWithImageElement(file: Blob): Promise<LoadedImage> {
  const dataUrl = await readAsDataUrl(file);
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const width = img.naturalWidth || img.width;
      const height = img.naturalHeight || img.height;
      resolve({ source: img, width, height });
    };
    img.onerror = () => reject(new Error('Could not decode portrait image.'));
    img.src = dataUrl;
  });
}

async function loadImage(file: File): Promise<LoadedImage> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file);
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        close: () => bitmap.close(),
      };
    } catch {
      throw new Error('Could not decode portrait image.');
    }
  }
  return loadWithImageElement(file);
}

/**
 * Decode an uploaded image file, center-crop it to a 128×128 square on an
 * offscreen canvas, and compress it as a JPEG data URL under 64 KB.
 */
export async function resizeAvatarFile(file: File): Promise<string> {
  if (file.size === 0) {
    throw new Error('Portrait file is empty.');
  }
  if (file.size > MAX_SOURCE_IMAGE_BYTES) {
    throw new Error('Portrait image is too large to process.');
  }
  const mime = file.type.toLowerCase();
  if ((mime !== '' && !ALLOWED_MIME_TYPES.has(mime)) || file.name.toLowerCase().endsWith('.svg')) {
    throw new Error('Portrait must be a PNG, JPEG, or WebP image.');
  }

  const loaded = await loadImage(file);
  try {
    const { source, width, height } = loaded;
    const side = Math.min(width, height);
    if (!Number.isFinite(side) || side <= 0) {
      throw new Error('Could not read portrait image dimensions.');
    }
    const sx = Math.floor((width - side) / 2);
    const sy = Math.floor((height - side) / 2);

    const canvas = document.createElement('canvas');
    canvas.width = AVATAR_SIZE;
    canvas.height = AVATAR_SIZE;
    const ctx = canvas.getContext('2d');
    if (ctx === null) {
      throw new Error('Image processing is not available in this browser.');
    }
    ctx.drawImage(source, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

    for (const quality of [0.82, 0.6] as const) {
      const encoded = canvas.toDataURL('image/jpeg', quality);
      if (isValidAvatarDataUrl(encoded)) return encoded;
    }
    throw new Error('Portrait image is too large even after compression.');
  } finally {
    loaded.close?.();
  }
}
