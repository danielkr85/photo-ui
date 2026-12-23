import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import { JobDetail, JobPage, JobStats, JobStatus } from '../models/job.model';

/** Processing jobs, ADMIN only (others get 403). */
@Injectable({ providedIn: 'root' })
export class AdminJobService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/jobs`;

  getJobs(status: JobStatus, page = 0, size = 50): Observable<JobPage> {
    return this.http.get<JobPage>(this.baseUrl, { params: { status, page, size } });
  }

  getJob(id: number): Observable<JobDetail> {
    return this.http.get<JobDetail>(`${this.baseUrl}/${id}`);
  }

  getStats(): Observable<JobStats> {
    return this.http.get<JobStats>(`${this.baseUrl}/stats`);
  }

  /** 400 unless the job has failed. */
  retry(id: number): Observable<void> {
    return this.http.post<void>(`${this.baseUrl}/${id}/retry`, {});
  }

  retryAll(): Observable<{ updated: number }> {
    return this.http.post<{ updated: number }>(`${this.baseUrl}/retry`, {});
  }
}
