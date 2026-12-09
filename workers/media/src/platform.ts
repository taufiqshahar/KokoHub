// The few Cloudflare R2 types this Worker uses (kept local: no runtime dependency).
export interface R2HTTPMetadata { contentType?: string; cacheControl?: string }
export interface R2Object {
  key: string;
  size: number;
  httpEtag: string;
  uploaded: Date;
  httpMetadata?: R2HTTPMetadata;
  customMetadata?: Record<string, string>;
}
export interface R2ObjectBody extends R2Object { body: ReadableStream }
export interface R2PutOptions { httpMetadata?: R2HTTPMetadata; customMetadata?: Record<string, string> }
export interface R2Bucket {
  get(key: string): Promise<R2ObjectBody | null>;
  head(key: string): Promise<R2Object | null>;
  put(key: string, value: ArrayBuffer, options?: R2PutOptions): Promise<R2Object | null>;
}
