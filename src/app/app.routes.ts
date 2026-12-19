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
