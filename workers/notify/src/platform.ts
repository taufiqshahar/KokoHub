// The few Cloudflare Workers runtime types this Worker uses, declared here so the
// project needs no @cloudflare/workers-types dependency.
export interface ScheduledController {
  readonly scheduledTime: number;
  readonly cron: string;
}
export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
}
export interface QueueMessage<T> {
  readonly id: string;
  readonly body: T;
  readonly attempts: number;
  ack(): void;
  retry(options?: { delaySeconds?: number }): void;
}
export interface MessageBatch<T> {
  readonly queue: string;
  readonly messages: readonly QueueMessage<T>[];
}
export interface Queue<T> {
  sendBatch(messages: Iterable<{ body: T }>): Promise<void>;
}
