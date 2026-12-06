/** Thrown inside a transaction to roll back loser writes before idempotent replay. */
export class MarketingBlogIdempotentReplaySignal extends Error {
  constructor() {
    super("marketing blog idempotent replay");
    this.name = "MarketingBlogIdempotentReplaySignal";
  }
}

export const isMarketingBlogIdempotentReplaySignal = (
  error: unknown,
): error is MarketingBlogIdempotentReplaySignal =>
  error instanceof MarketingBlogIdempotentReplaySignal;