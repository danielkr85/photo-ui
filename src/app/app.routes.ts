import { Routes } from '@angular/router';
import { adminGuard, authGuard, guestGuard } from './guards/auth.guards';

/** Everything behind sign-in. */
const appRoutes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    loadComponent: () =>
      import('./components/library/library.component').then((m) => m.LibraryComponent),
  },
  {
    path: 'upload',
    loadComponent: () =>
      import('./components/upload/upload.component').then((m) => m.UploadComponent),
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
  {
    path: '',
    canActivateChild: [authGuard],
    children: appRoutes,
  },
  { path: '**', redirectTo: '' },
];
