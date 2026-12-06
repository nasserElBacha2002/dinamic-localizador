import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { AppError } from "../../errors/app-error";
import {
  assertMarketingBlogImageBinary,
  decodeMarketingBlogImageBase64,
} from "./marketing-blog-image-validation";

/** 1×1 PNG (valid structure). */
const MINIMAL_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("marketing blog image validation", () => {
  it("rejects invalid base64", () => {
    assert.throws(() => decodeMarketingBlogImageBase64("%%%"), (error: unknown) => {
      assert.ok(error instanceof AppError);
      return true;
    });
  });

  it("accepts decodable PNG via sharp and rejects MIME mismatch", async () => {
    const decoded = decodeMarketingBlogImageBase64(MINIMAL_PNG_BASE64);
    const ok = await assertMarketingBlogImageBinary({
      buffer: decoded,
      declaredContentType: "image/png",
      maxBytes: 1024 * 1024,
    });
    assert.equal(ok.contentType, "image/png");

    await assert.rejects(
      () =>
        assertMarketingBlogImageBinary({
          buffer: decoded,
          declaredContentType: "image/jpeg",
          maxBytes: 1024 * 1024,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        return true;
      },
    );
  });

  it("rejects PNG with magic bytes only (truncated / undecodable)", async () => {
    const truncated = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0,
    ]);
    await assert.rejects(
      () =>
        assertMarketingBlogImageBinary({
          buffer: truncated,
          declaredContentType: "image/png",
          maxBytes: 1024,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        return true;
      },
    );
  });

  it("rejects buffers over the configured maxBytes", async () => {
    const decoded = decodeMarketingBlogImageBase64(MINIMAL_PNG_BASE64);
    await assert.rejects(
      () =>
        assertMarketingBlogImageBinary({
          buffer: decoded,
          declaredContentType: "image/png",
          maxBytes: 8,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        return true;
      },
    );
  });

  it("rejects PNG headers with excessive dimensions via sharp metadata", async () => {
    const png = Buffer.from(MINIMAL_PNG_BASE64, "base64");
    const ihdrOffset = 8 + 4 + 4;
    png.writeUInt32BE(10_000, ihdrOffset);
    png.writeUInt32BE(10_000, ihdrOffset + 4);
    await assert.rejects(
      () =>
        assertMarketingBlogImageBinary({
          buffer: png,
          declaredContentType: "image/png",
          maxBytes: 1024 * 1024,
        }),
      (error: unknown) => {
        assert.ok(error instanceof AppError);
        return true;
      },
    );
  });
});