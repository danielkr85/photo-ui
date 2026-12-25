import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Observable } from 'rxjs';
import { environment } from '../../environments/environment';
import {
  ImportFolder,
  Scan,
  ScanClassification,
  ScanImportRequest,
  ScanImportResult,
  ScanItemInput,
  ScanItemPage,
  ScanRequest,
  ScanSidecarInput,
} from '../models/scan.model';
import { UploadStart } from '../models/upload.model';

/** Admin backfill scans. Every call needs ADMIN (403 otherwise). */
@Injectable({ providedIn: 'root' })
export class AdminScanService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = `${environment.apiUrl}/admin/scans`;

  /** Newest first. */
  getScans(): Observable<Scan[]> {
    return this.http.get<Scan[]>(this.baseUrl);
  }

  /** 404 if unknown. */
  getScan(id: number): Observable<Scan> {
    return this.http.get<Scan>(`${this.baseUrl}/${id}`);
  }

  /** 400 for a folder outside the import root, a missing bucket or the library's own prefix; 404 unknown owner. */
  startScan(request: ScanRequest): Observable<Scan> {
    return this.http.post<Scan>(this.baseUrl, request);
  }

  /** Sub-folders below the server's import root. 400 if no import folder is mounted. */
  getFolders(path: string): Observable<ImportFolder> {
    return this.http.get<ImportFolder>(`${this.baseUrl}/folders`, {
      params: new HttpParams().set('path', path),
    });
  }

  /**
   * Browser scans: JSON files, before any items. Returns the paths of those that describe photos of a Google
   * Takeout; the others are items like any file.
   */
  addSidecars(id: number, files: ScanSidecarInput[]): Observable<{ accepted: string[] }> {
    return this.http.post<{ accepted: string[] }>(`${this.baseUrl}/${id}/sidecars`, { files });
  }

  /** Browser scans: a batch of up to 1000 found files. 400 once the scan has finished. */
  addItems(id: number, items: ScanItemInput[]): Observable<Scan> {
    return this.http.post<Scan>(`${this.baseUrl}/${id}/items`, { items });
  }

  /** Browser scans: everything has been sent. */
  finishScan(id: number): Observable<Scan> {
    return this.http.post<Scan>(`${this.baseUrl}/${id}/finish`, null);
  }

  cancelScan(id: number): Observable<Scan> {
    return this.http.post<Scan>(`${this.baseUrl}/${id}/cancel`, null);
  }

  /** 400 while running or while imports are queued. */
  deleteScan(id: number): Observable<void> {
    return this.http.delete<void>(`${this.baseUrl}/${id}`);
  }

  getItems(
    id: number,
    classification: ScanClassification | null,
    page: number,
    size: number,
  ): Observable<ScanItemPage> {
    let params = new HttpParams().set('page', page).set('size', size);
    if (classification) {
      params = params.set('classification', classification);
    }
    return this.http.get<ScanItemPage>(`${this.baseUrl}/${id}/items`, { params });
  }

  /** The report as a CSV file (fetched with the token, then saved by the page). */
  downloadCsv(id: number, classification: ScanClassification | null): Observable<Blob> {
    const params = classification
      ? new HttpParams().set('classification', classification)
      : undefined;
    return this.http.get(`${this.baseUrl}/${id}/items.csv`, { params, responseType: 'blob' });
  }

  /** Server-side scans (LOCAL, S3): queues NEW items for import. */
  importItems(id: number, request: ScanImportRequest): Observable<ScanImportResult> {
    return this.http.post<ScanImportResult>(`${this.baseUrl}/${id}/import`, request);
  }

  /**
   * Browser scans: starts the upload of one NEW item for the scan's owner; PUT the parts and complete it like any
   * upload. 409 if it is in the library by now.
   */
  uploadItem(id: number, itemId: number): Observable<UploadStart> {
    return this.http.post<UploadStart>(`${this.baseUrl}/${id}/items/${itemId}/upload`, null);
  }
}
