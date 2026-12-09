export type MarketingDemoSubmitLog = {
  delivered: boolean;
  honeypotFilled: boolean;
  rejectionReason: "honeypot" | null;
};

export function logMarketingDemoSubmitOutcome(entry: MarketingDemoSubmitLog): void {
  console.info("[marketing-demo] submit outcome", entry);
}