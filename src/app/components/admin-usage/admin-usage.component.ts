import { Component, computed, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { apiErrorMessage } from '../../models/api-error.model';
import { Usage, UsageDay, UsagePeriod, UsagePrices } from '../../models/usage.model';
import { AdminUsageService } from '../../services/usage.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { formatBytes, formatDateTime } from '../../shared/format';

/** AWS bills in GiB and calls them GB; show sizes the same way so they match the bill. */
const GIB = 1024 ** 3;

/** Admin page: what the library stores in S3, what the service did with it, and what that likely costs. */
@Component({
  selector: 'app-admin-usage',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-usage.component.html',
})
export class AdminUsageComponent implements OnInit {
  private readonly usageService = inject(AdminUsageService);
  private readonly fb = inject(FormBuilder);

  readonly usage = signal<Usage | null>(null);
  readonly loading = signal(false);
  readonly error = signal<string | null>(null);
  readonly formatBytes = formatBytes;
  readonly formatDateTime = formatDateTime;
  readonly serverError = serverError;

  // Editing the prices
  readonly editing = signal(false);
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);
  private readonly priceRules = [Validators.required, Validators.min(0), Validators.max(1000)];
  readonly form = this.fb.nonNullable.group({
    storagePerGbMonth: [0, this.priceRules],
    writePer1000: [0, this.priceRules],
    readPer1000: [0, this.priceRules],
    transferOutPerGb: [0, this.priceRules],
    freeTransferGb: [0, [Validators.required, Validators.min(0), Validators.max(1_000_000)]],
  });

  /** Days with any activity, newest first. */
  readonly activeDays = computed(() =>
    (this.usage()?.days ?? [])
      .filter((d) => d.writeRequests || d.readRequests || d.downloadedBytes || d.uploadedBytes)
      .reverse(),
  );
  /** Largest daily download, to scale the bars. */
  readonly maxDownload = computed(() =>
    Math.max(1, ...(this.usage()?.days ?? []).map((d) => d.downloadedBytes)),
  );

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading.set(true);
    this.usageService.getUsage().subscribe({
      next: (usage) => {
        this.usage.set(usage);
        this.error.set(null);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load the usage.'));
        this.loading.set(false);
      },
    });
  }

  /** Sizes in GB like the bill; under 0.01 GB the GB figure would read as nothing, so use the usual units. */
  edit(prices: UsagePrices): void {
    this.form.reset({
      storagePerGbMonth: prices.storagePerGbMonth,
      writePer1000: prices.writePer1000,
      readPer1000: prices.readPer1000,
      transferOutPerGb: prices.transferOutPerGb,
      freeTransferGb: prices.freeTransferGb,
    });
    this.formError.set(null);
    this.editing.set(true);
  }

  savePrices(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saved(
      this.usageService.updatePrices(this.form.getRawValue()),
      'Failed to save the prices.',
    );
  }

  resetPrices(): void {
    this.saved(this.usageService.resetPrices(), 'Failed to reset the prices.');
  }

  private saved(request: ReturnType<AdminUsageService['getUsage']>, fallback: string): void {
    this.saving.set(true);
    this.formError.set(null);
    request.subscribe({
      next: (usage) => {
        this.usage.set(usage);
        this.saving.set(false);
        this.editing.set(false);
      },
      error: (err) => {
        this.formError.set(applyServerErrors(this.form, err, fallback));
        this.saving.set(false);
      },
    });
  }

  gb(bytes: number): string {
    if (bytes > 0 && bytes < 0.01 * GIB) {
      return formatBytes(bytes);
    }
    return `${(bytes / GIB).toFixed(bytes / GIB < 10 ? 2 : 1)} GB`;
  }

  /** A unit price, keeping its significant digits ($0.0004, $0.005, $0.023). */
  price(amount: number): string {
    return `$${Number(amount.toPrecision(3))}`;
  }

  dollars(amount: number): string {
    return `$${amount.toFixed(2)}`;
  }

  count(n: number): string {
    return n.toLocaleString();
  }

  total(period: UsagePeriod): number {
    return period.requestCost + period.transferCost;
  }

  /** How much of the month's free transfer the service has used, in percent (capped at 100). */
  freeUsed(period: UsagePeriod, freeGb: number): number {
    return freeGb > 0 ? Math.min(100, (period.downloadedBytes / GIB / freeGb) * 100) : 100;
  }

  barWidth(day: UsageDay): number {
    return (day.downloadedBytes / this.maxDownload()) * 100;
  }

  day(iso: string): string {
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
    });
  }
}
