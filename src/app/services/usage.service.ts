import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { Usage, UsagePricesRequest } from '../models/usage.model';

/** Cloud usage and cost estimates, ADMIN only (others get 403). */
@Injectable({ providedIn: 'root' })
export class AdminUsageService {
  private readonly http = inject(HttpClient);

  getUsage(): Observable<Usage> {
    return this.http.get<Usage>(`${environment.apiUrl}/admin/usage`);
  }

  /** Replaces the prices the estimates use; 400 with field errors for negative or missing ones. */
  updatePrices(prices: UsagePricesRequest): Observable<Usage> {
    return this.http.put<Usage>(`${environment.apiUrl}/admin/usage/prices`, prices);
  }

  /** Back to the configured default prices. */
  resetPrices(): Observable<Usage> {
    return this.http.delete<Usage>(`${environment.apiUrl}/admin/usage/prices`);
  }
}
