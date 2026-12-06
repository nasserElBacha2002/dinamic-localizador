import sharp from "sharp";
import { AppError } from "../../errors/app-error";
import { detectMimeFromMagicBytes } from "../absence-attachments/file-validation";

const ALLOWED_IMAGE_MIME = new Set(["image/jpeg", "image/png", "image/webp"]);

/** Hero images above this width/height are rejected before upload. */
export const MARKETING_BLOG_IMAGE_MAX_DIMENSION_PX = 4096;

const MAX_INPUT_PIXELS = MARKETING_BLOG_IMAGE_MAX_DIMENSION_PX * MARKETING_BLOG_IMAGE_MAX_DIMENSION_PX;

const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

const SHARP_FORMAT_FOR_MIME: Record<
  "image/jpeg" | "image/png" | "image/webp",
  keyof sharp.FormatEnum
> = {
  "image/jpeg": "jpeg",
  "image/png": "png",
  "image/webp": "webp",
};

export const marketingBlogImageExtensionForMime = (mime: string): string => {
  const ext = MIME_TO_EXT[mime];
  if (!ext) {
    throw new AppError(400, "VALIDATION_ERROR", "Tipo de imagen no permitido.");
  }
  return ext;
};

export const decodeMarketingBlogImageBase64 = (raw: string): Buffer => {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 7_500_000) {
    throw new AppError(400, "VALIDATION_ERROR", "Imagen inválida.");
  }
  if (!/^[A-Za-z0-9+/]+=*$/.test(trimmed) || trimmed.length % 4 !== 0) {
    throw new AppError(400, "VALIDATION_ERROR", "Base64 inválido.");
  }
  let buffer: Buffer;
  try {
    buffer = Buffer.from(trimmed, "base64");
  } catch {
    throw new AppError(400, "VALIDATION_ERROR", "Base64 inválido.");
  }
  if (buffer.length === 0) {
    throw new AppError(400, "VALIDATION_ERROR", "La imagen está vacía.");
  }
  const normalized = buffer.toString("base64");
  const padding = trimmed.endsWith("==") ? 2 : trimmed.endsWith("=") ? 1 : 0;
  if (normalized.length + padding < trimmed.length - 2) {
    throw new AppError(400, "VALIDATION_ERROR", "Base64 inválido.");
  }
  return buffer;
};

const assertImageDimensionsWithinLimit = (width: number, height: number): void => {
  const max = MARKETING_BLOG_IMAGE_MAX_DIMENSION_PX;
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0 ||
    width > max ||
    height > max
  ) {
    throw new AppError(400, "VALIDATION_ERROR", "Dimensiones de imagen no permitidas.");
  }
};

export const assertMarketingBlogImageDecodable = async (
  buffer: Buffer,
  contentType: "image/jpeg" | "image/png" | "image/webp",
): Promise<void> => {
  const expectedFormat = SHARP_FORMAT_FOR_MIME[contentType];
  try {
    const image = sharp(buffer, {
      failOn: "error",
      animated: false,
      limitInputPixels: MAX_INPUT_PIXELS,
    });
    const metadata = await image.metadata();
    if (!metadata.format || metadata.format !== expectedFormat) {
      throw new Error("format mismatch");
    }
    assertImageDimensionsWithinLimit(metadata.width ?? 0, metadata.height ?? 0);
    await image.toBuffer();
  } catch {
    throw new AppError(400, "VALIDATION_ERROR", "La imagen está incompleta o no es decodificable.");
  }
};

export const assertMarketingBlogImageBinary = async (input: {
  buffer: Buffer;
  declaredContentType: string;
  maxBytes: number;
}): Promise<{ contentType: "image/jpeg" | "image/png" | "image/webp" }> => {
  if (input.buffer.length > input.maxBytes) {
    throw new AppError(400, "VALIDATION_ERROR", "La imagen supera el tamaño máximo.");
  }
  const detected = detectMimeFromMagicBytes(input.buffer);
  if (!detected || !ALLOWED_IMAGE_MIME.has(detected)) {
    throw new AppError(400, "VALIDATION_ERROR", "El contenido no es una imagen permitida.");
  }
  const declared = input.declaredContentType.trim().toLowerCase();
  if (!ALLOWED_IMAGE_MIME.has(declared)) {
    throw new AppError(400, "VALIDATION_ERROR", "Tipo de imagen no permitido.");
  }
  const contentType = detected as "image/jpeg" | "image/png" | "image/webp";
  if (contentType !== declared) {
    throw new AppError(400, "VALIDATION_ERROR", "El tipo declarado no coincide con el archivo.");
  }
  await assertMarketingBlogImageDecodable(input.buffer, contentType);
  return { contentType };
};