import { Component, ElementRef, inject, OnInit, signal, viewChild } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { of, switchMap } from 'rxjs';
import { PIN_PATTERN } from '../../models/user.model';
import { PinPrompt, SensitiveService } from '../../services/sensitive.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { pinsMatch } from '../../shared/pins-match';

/** Asks for the PIN, or lets the user choose their first one. Shown by the app shell while there is a prompt. */
@Component({
  selector: 'app-pin-dialog',
  imports: [ReactiveFormsModule, RouterLink],
  templateUrl: './pin-dialog.component.html',
  styleUrl: './pin-dialog.component.css',
})
export class PinDialogComponent implements OnInit {
  private readonly sensitive = inject(SensitiveService);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  /** Fixed for as long as the dialog is open (choosing a PIN changes what a new prompt would be). */
  readonly prompt: PinPrompt = this.sensitive.prompt()!;
  readonly creating = this.prompt.mode === 'create';
  readonly serverError = serverError;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group(
    {
      pin: [
        '',
        this.creating
          ? [Validators.required, Validators.pattern(PIN_PATTERN)]
          : Validators.required,
      ],
      confirmPin: ['', this.creating ? Validators.required : []],
    },
    { validators: this.creating ? pinsMatch : null },
  );

  ngOnInit(): void {
    // Modal: keeps the focus inside and lies above the viewer, the browser's full screen included.
    this.dialog().nativeElement.showModal?.();
  }

  submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { pin } = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    (this.creating ? this.sensitive.setPin({ pin }) : of(undefined))
      .pipe(switchMap(() => (this.prompt.unlock ? this.sensitive.unlock(pin) : of(undefined))))
      .subscribe({
        next: () => {
          this.close();
          this.prompt.then();
        },
        error: (err) => {
          this.saving.set(false);
          this.error.set(applyServerErrors(this.form, err, 'Something went wrong. Try again.'));
          if (!this.creating) {
            this.form.reset();
          }
        },
      });
  }

  close(): void {
    this.sensitive.prompt.set(null);
  }
}
