import { Readable } from "node:stream";
import type { ReadableStream as NodeWebReadableStream } from "node:stream/web";

export function toNodeStorageResponseBody(
  stream: ReadableStream | NodeJS.ReadableStream
): Readable {
  // The storage adapters return an S3 IncomingMessage, a file stream,
  // or a Web stream. Normalize them so callers can always destroy the body.
  if ("getReader" in stream) {
    return Readable.fromWeb(stream as NodeWebReadableStream);
  }
  return stream as Readable;
}
