export class NectError extends Error {
  cause?: Error;

  constructor(message?: string, opt?: { cause?: unknown }) {
    super(message);
    if (opt?.cause !== undefined) {
      this.cause = opt.cause instanceof Error ? opt.cause : new Error(String(opt.cause));
    }
  }
}
