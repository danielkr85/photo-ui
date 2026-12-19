import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import {
  Group,
  GROUP_DESCRIPTION_MAX_LENGTH,
  GROUP_NAME_MAX_LENGTH,
  GroupRequest,
} from '../../models/group.model';
import { User } from '../../models/user.model';
import { AdminGroupService } from '../../services/group.service';
import { AdminUserService } from '../../services/user.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';

type Mode = { kind: 'closed' } | { kind: 'create' } | { kind: 'edit'; group: Group };

/**
 * Admin-only group management. Groups are how photos get shared: a tag granted to a group makes everything with
 * that tag visible to its members.
 */
@Component({
  selector: 'app-admin-groups',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-groups.component.html',
})
export class AdminGroupsComponent implements OnInit {
  private readonly groupService = inject(AdminGroupService);
  private readonly userService = inject(AdminUserService);

  readonly serverError = serverError;
  readonly nameMax = GROUP_NAME_MAX_LENGTH;
  readonly groups = signal<Group[]>([]);
  readonly users = signal<User[]>([]);
  readonly loading = signal(true);
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);
  readonly formError = signal<string | null>(null);
  readonly mode = signal<Mode>({ kind: 'closed' });
  /** Ticked users in the form; for a new group they are saved right after it is created. */
  readonly selected = signal<ReadonlySet<number>>(new Set());

  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(GROUP_NAME_MAX_LENGTH)]],
    description: ['', Validators.maxLength(GROUP_DESCRIPTION_MAX_LENGTH)],
  });

  ngOnInit(): void {
    forkJoin([this.groupService.getGroups(), this.userService.getUsers()]).subscribe({
      next: ([groups, users]) => {
        this.groups.set(sortGroups(groups));
        this.users.set([...users].sort((a, b) => a.displayName.localeCompare(b.displayName)));
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load groups.'));
        this.loading.set(false);
      },
    });
  }

  openCreate(): void {
    this.form.reset({ name: '', description: '' });
    this.selected.set(new Set());
    this.formError.set(null);
    this.mode.set({ kind: 'create' });
  }

  openEdit(group: Group): void {
    this.form.reset({ name: group.name, description: group.description ?? '' });
    this.selected.set(new Set(group.members.map((m) => m.id)));
    this.formError.set(null);
    this.mode.set({ kind: 'edit', group });
  }

  close(): void {
    this.mode.set({ kind: 'closed' });
  }

  toggleMember(userId: number, checked: boolean): void {
    this.selected.update((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(userId);
      } else {
        next.delete(userId);
      }
      return next;
    });
  }

  /** Saves the name/description, then the member list (two calls; the server has one endpoint for each). */
  save(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const v = this.form.getRawValue();
    const request: GroupRequest = {
      name: v.name.trim(),
      description: v.description.trim() || null,
    };
    const userIds = [...this.selected()].sort((a, b) => a - b);
    const mode = this.mode();
    const saveGroup =
      mode.kind === 'edit'
        ? this.groupService.updateGroup(mode.group.id, request)
        : this.groupService.createGroup(request);

    this.saving.set(true);
    this.formError.set(null);
    saveGroup.subscribe({
      next: (group) => {
        // The group itself is saved; show it even if the member update below fails.
        this.store(group);
        if (mode.kind === 'edit') {
          this.mode.set({ kind: 'edit', group });
        }
        const current = group.members.map((m) => m.id).sort((a, b) => a - b);
        if (sameIds(current, userIds)) {
          this.finish();
          return;
        }
        this.groupService.setMembers(group.id, { userIds }).subscribe({
          next: (withMembers) => {
            this.store(withMembers);
            this.finish();
          },
          error: (err) => {
            this.mode.set({ kind: 'edit', group });
            this.formError.set(
              apiErrorMessage(err, 'The group was saved, but its members could not be updated.'),
            );
            this.saving.set(false);
          },
        });
      },
      error: (err) => {
        this.formError.set(applyServerErrors(this.form, err, 'Failed to save the group.'));
        this.saving.set(false);
      },
    });
  }

  remove(group: Group): void {
    if (
      !confirm(
        `Delete the group "${group.name}"? Its members lose access to anything shared through it.`,
      )
    ) {
      return;
    }
    this.error.set(null);
    this.groupService.deleteGroup(group.id).subscribe({
      next: () => {
        this.groups.update((list) => list.filter((g) => g.id !== group.id));
        const m = this.mode();
        if (m.kind === 'edit' && m.group.id === group.id) {
          this.close();
        }
      },
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to delete the group.')),
    });
  }

  memberNames(group: Group): string {
    return group.members.map((m) => m.displayName).join(', ');
  }

  private store(group: Group): void {
    this.groups.update((list) => sortGroups([...list.filter((g) => g.id !== group.id), group]));
  }

  private finish(): void {
    this.saving.set(false);
    this.close();
  }
}

function sortGroups(groups: Group[]): Group[] {
  return [...groups].sort((a, b) => a.name.localeCompare(b.name));
}

function sameIds(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
