// Types for s3.mjs (plain JavaScript, shared with scripts/render-start.mjs).

export declare const EMPTY_SHA256: string;

export type S3Config = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
  prefix: string;
  pathStyle: boolean;
};

export declare function signV4(opts: {
  method: string;
  url: string | URL;
  headers?: Record<string, string>;
  payloadHash: string;
  region: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  date?: Date;
}): Record<string, string>;

export declare function s3ConfigFromEnv(env?: Record<string, string | undefined>): S3Config;

export declare class S3Error extends Error {
  status: number;
  code: string;
}

export declare class S3Storage {
  constructor(config: S3Config);
  url(key: string): URL;
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  size(key: string): Promise<number | null>;
  stream(key: string, range?: { start: number; end: number }): Promise<ReadableStream<Uint8Array> | null>;
  delete(key: string): Promise<void>;
  selfTest(): Promise<void>;
}
