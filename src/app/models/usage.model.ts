/** A count of files and their size. */
export interface UsageTotal {
  count: number;
  bytes: number;
}

/** One billing month so far, UTC (photo-service UsageDto.PeriodUsage). */
export interface UsagePeriod {
  label: string;
  from: string;
  to: string;
  writeRequests: number;
  readRequests: number;
  deleteRequests: number;
  browserUploadParts: number;
  /** Data transfer out of AWS to the server: billed past the free allowance. */
  downloadedBytes: number;
  uploadedBytes: number;
  browserUploadedBytes: number;
  requestCost: number;
  transferCost: number;
}

export interface UsageDay {
  day: string;
  /** Includes browser upload parts. */
  writeRequests: number;
  readRequests: number;
  downloadedBytes: number;
  uploadedBytes: number;
}

/**
 * Cloud usage and cost estimates (photo-service UsageDto). Covers what the service does with S3; files browsers
 * load straight from S3 aren't counted.
 */
export interface Usage {
  generatedAt: string;
  region: string;
  storage: {
    originals: UsageTotal;
    derivatives: UsageTotal;
    trash: UsageTotal;
    totalBytes: number;
    estimatedMonthlyCost: number;
  };
  /** This month, then last month. */
  periods: UsagePeriod[];
  /** The last 30 days, oldest first. */
  days: UsageDay[];
  /** What the estimates use: an admin's own prices (custom) or the configured defaults. */
  prices: UsagePrices;
  /** The configured defaults, what a reset goes back to. */
  defaults: UsagePrices;
}

/** USD. custom: set by an admin (on updatedAt) rather than the configured defaults. */
export interface UsagePrices extends UsagePricesRequest {
  custom: boolean;
  updatedAt: string | null;
}

/** Body of PUT /admin/usage/prices: every price, replaced together. */
export interface UsagePricesRequest {
  storagePerGbMonth: number;
  writePer1000: number;
  readPer1000: number;
  transferOutPerGb: number;
  freeTransferGb: number;
}
