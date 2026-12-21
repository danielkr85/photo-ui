import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { apiErrorMessage } from '../../models/api-error.model';
import { Group } from '../../models/group.model';
import { Tag, TAG_NAME_MAX_LENGTH } from '../../models/tag.model';
import { AdminGroupService } from '../../services/group.service';
import { AdminTagService, TagService } from '../../services/tag.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { tagColorClass } from '../../shared/tag-color';

/**
 * Admin-only sharing: which groups can see items carrying each tag. Also renames and deletes tags. Tags are
 * created by users while tagging their photos.
 */
@Component({
  selector: 'app-admin-tags',
  imports: [ReactiveFormsModule],
  templateUrl: './admin-tags.component.html',
})
export class AdminTagsComponent implements OnInit {
  protected readonly tagColorClass = tagColorClass;
  private readonly tagService = inject(TagService);
  private readonly adminTagService = inject(AdminTagService);
  private readonly groupService = inject(AdminGroupService);

  readonly serverError = serverError;
  readonly nameMax = TAG_NAME_MAX_LENGTH;
  readonly tags = signal<Tag[]>([]);
  readonly groups = signal<Group[]>([]);
  readonly loading = signal(true);
  readonly error = signal<string | null>(null);
  /** The tag being edited (name and groups), if any. */
  readonly editing = signal<Tag | null>(null);
  readonly selected = signal<ReadonlySet<number>>(new Set());
  readonly saving = signal(false);
  readonly formError = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group({
    name: ['', [Validators.required, Validators.maxLength(TAG_NAME_MAX_LENGTH)]],
  });

  ngOnInit(): void {
    forkJoin([this.tagService.getTags(), this.groupService.getGroups()]).subscribe({
      next: ([tags, groups]) => {
        this.tags.set(tags);
        this.groups.set(groups);
        this.loading.set(false);
      },
      error: (err) => {
        this.error.set(apiErrorMessage(err, 'Failed to load tags.'));
        this.loading.set(false);
      },
    });
  }

  edit(tag: Tag): void {
    this.form.reset({ name: tag.name });
    this.selected.set(new Set(tag.sharedWith.map((g) => g.id)));
    this.formError.set(null);
    this.editing.set(tag);
  }

  cancel(): void {
    this.editing.set(null);
  }

  toggleGroup(groupId: number, checked: boolean): void {
    this.selected.update((current) => {
      const next = new Set(current);
      if (checked) {
        next.add(groupId);
      } else {
        next.delete(groupId);
      }
      return next;
    });
  }

  /** Renames (if changed), then replaces the grants (if changed). */
  save(tag: Tag): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const name = this.form.getRawValue().name.trim();
    const groupIds = [...this.selected()].sort((a, b) => a - b);
    const currentIds = tag.sharedWith.map((g) => g.id).sort((a, b) => a - b);
    const grantsChanged =
      groupIds.length !== currentIds.length || groupIds.some((id, i) => id !== currentIds[i]);

    this.saving.set(true);
    this.formError.set(null);
    const saveGrants = (current: Tag) => {
      if (!grantsChanged) {
        this.done(current);
        return;
      }
      this.adminTagService.setGrants(current.id, { groupIds }).subscribe({
        next: (updated) => this.done(updated),
        error: (err) => {
          this.store(current);
          this.editing.set(current);
          this.formError.set(apiErrorMessage(err, 'Failed to update who the tag is shared with.'));
          this.saving.set(false);
        },
      });
    };
    if (name === tag.name) {
      saveGrants(tag);
      return;
    }
    this.adminTagService.renameTag(tag.id, { name }).subscribe({
      next: (renamed) => {
        this.store(renamed);
        saveGrants(renamed);
      },
      error: (err) => {
        this.formError.set(applyServerErrors(this.form, err, 'Failed to rename the tag.'));
        this.saving.set(false);
      },
    });
  }

  remove(tag: Tag): void {
    const warning = tag.sharedWith.length
      ? ` Items shared only through it stop being visible to ${this.groupNames(tag)}.`
      : '';
    if (!confirm(`Delete the tag "${tag.name}"? It is removed from every photo.${warning}`)) {
      return;
    }
    this.error.set(null);
    this.adminTagService.deleteTag(tag.id).subscribe({
      next: () => {
        this.tags.update((tags) => tags.filter((t) => t.id !== tag.id));
        if (this.editing()?.id === tag.id) {
          this.cancel();
        }
      },
      error: (err) => this.error.set(apiErrorMessage(err, 'Failed to delete the tag.')),
    });
  }

  groupNames(tag: Tag): string {
    return tag.sharedWith.map((g) => g.name).join(', ');
  }

  private done(tag: Tag): void {
    this.store(tag);
    this.saving.set(false);
    this.cancel();
  }

  private store(tag: Tag): void {
    this.tags.update((tags) =>
      [...tags.filter((t) => t.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name)),
    );
  }
}
