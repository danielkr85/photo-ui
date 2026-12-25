import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard, libraryGuard } from './guards/auth.guards';

/** Everything behind sign-in. */
const appRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    canActivate: [libraryGuard],
    loadComponent: () =>
      import('./components/library/library.component').then((m) => m.LibraryComponent),
  },
  {
    path: 'upload',
    canActivate: [libraryGuard],
    loadComponent: () =>
      import('./components/upload/upload.component').then((m) => m.UploadComponent),
  },
  {
    path: 'trash',
    canActivate: [libraryGuard],
    loadComponent: () => import('./components/trash/trash.component').then((m) => m.TrashComponent),
  },
  {
    path: 'albums',
    loadComponent: () =>
      import('./components/albums/albums.component').then((m) => m.AlbumsComponent),
  },
  {
    path: 'albums/:id',
    loadComponent: () =>
      import('./components/album-viewer/album-viewer.component').then(
        (m) => m.AlbumViewerComponent,
      ),
  },
  {
    path: 'albums/:id/edit',
    canActivate: [libraryGuard],
    canDeactivate: [(editor: { canLeave(): Promise<boolean> }) => editor.canLeave()],
    loadComponent: () =>
      import('./components/album-editor/album-editor.component').then(
        (m) => m.AlbumEditorComponent,
      ),
  },
  {
    path: 'profile',
    loadComponent: () =>
      import('./components/profile/profile.component').then((m) => m.ProfileComponent),
  },
  {
    path: 'admin/users',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-users/admin-users.component').then((m) => m.AdminUsersComponent),
  },
  {
    path: 'admin/groups',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-groups/admin-groups.component').then(
        (m) => m.AdminGroupsComponent,
      ),
  },
  {
    path: 'admin/scans',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-scans/admin-scans.component').then((m) => m.AdminScansComponent),
  },
  {
    path: 'admin/scans/:id',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-scan/admin-scan.component').then((m) => m.AdminScanComponent),
  },
  {
    path: 'admin/jobs',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-jobs/admin-jobs.component').then((m) => m.AdminJobsComponent),
  },
  {
    path: 'admin/usage',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-usage/admin-usage.component').then((m) => m.AdminUsageComponent),
  },
  {
    path: 'admin/similar',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-similar/admin-similar.component').then(
        (m) => m.AdminSimilarComponent,
      ),
  },
  {
    path: 'admin/tags',
    canActivate: [adminGuard],
    loadComponent: () =>
      import('./components/admin-tags/admin-tags.component').then((m) => m.AdminTagsComponent),
  },
];

export const routes: Routes = [
  {
    path: 'login',
    canActivate: [guestGuard],
    loadComponent: () => import('./components/login/login.component').then((m) => m.LoginComponent),
  },
  // Personal links. No guard: they are what signs people in.
  {
    path: 'open/:albumId',
    loadComponent: () =>
      import('./components/open-link/open-link.component').then((m) => m.OpenLinkComponent),
  },
  {
    path: '',
    canActivateChild: [authGuard],
    children: appRoutes,
  },
  { path: '**', redirectTo: '' },
];
