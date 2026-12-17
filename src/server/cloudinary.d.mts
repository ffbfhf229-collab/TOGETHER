export type CloudinaryConfig = { cloud_name: string; api_key: string; api_secret: string };
export function cloudinaryConfigFromEnv(env?: NodeJS.ProcessEnv): CloudinaryConfig;
export class CloudinaryStorage {
  constructor(config?: CloudinaryConfig);
  put(key: string, data: Buffer, contentType?: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  size(key: string): Promise<number | null>;
  stream(key: string, range?: { start: number; end: number }): Promise<ReadableStream | null>;
  delete(key: string): Promise<void>;
  selfTest(): Promise<void>;
}
