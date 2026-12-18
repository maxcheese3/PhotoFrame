import sharp from 'sharp';

export const FRAME_WIDTH = 1280;
export const FRAME_HEIGHT = 800;
export const MAX_INPUT_PIXELS = 120_000_000;
export const RESIZE_ABOVE_BYTES = 5 * 1024 * 1024;

export async function createThumbnail(inputPath, outputPath) {
  await sharp(inputPath, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: 640, height: 640, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 78, progressive: true })
    .toFile(outputPath);
}

export async function createFrameVariant(inputPath, outputPath) {
  // Sized for the 1280x800 frame display with headroom for the Ken Burns
  // zoom. Baseline JPEG (not progressive) paints more reliably on old
  // WebView decoders than both full-resolution and progressive files.
  await sharp(inputPath, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS })
    .rotate()
    .resize({ width: 1600, height: 1000, fit: 'inside', withoutEnlargement: true })
    .flatten({ background: '#000000' })
    .jpeg({ quality: 85, progressive: false })
    .toFile(outputPath);
}

export async function processImage(buffer) {
  const pipeline = sharp(buffer, { failOn: 'error', limitInputPixels: MAX_INPUT_PIXELS }).rotate();

  let metadata;
  try {
    metadata = await pipeline.metadata();
  } catch {
    throw Object.assign(new Error('That file is not a supported image'), { status: 415 });
  }

  const format = metadata.format;
  if (!format || !['jpeg', 'png', 'webp', 'gif', 'avif', 'heif', 'tiff'].includes(format)) {
    throw Object.assign(new Error(`Unsupported image format: ${format ?? 'unknown'}`), { status: 415 });
  }

  let output = pipeline;
  if (buffer.length > RESIZE_ABOVE_BYTES) {
    output = output.resize({
      width: FRAME_WIDTH,
      height: FRAME_HEIGHT,
      fit: 'inside',
      withoutEnlargement: true,
    });
  }

  const { data, info } = await output
    .flatten({ background: '#ffffff' })
    .jpeg({ quality: 82, progressive: true })
    .toBuffer({ resolveWithObject: true });

  return {
    data,
    width: info.width,
    height: info.height,
    originalWidth: metadata.width,
    originalHeight: metadata.height,
    mime: 'image/jpeg',
  };
}
