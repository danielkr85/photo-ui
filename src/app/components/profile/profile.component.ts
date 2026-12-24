import { Component, inject, signal } from '@angular/core';
import { DatePipe } from '@angular/common';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH, PIN_PATTERN } from '../../models/user.model';
import { AuthService } from '../../services/auth.service';
import { SensitiveService } from '../../services/sensitive.service';
import { UserService } from '../../services/user.service';
import { applyServerErrors, serverError } from '../../shared/form-errors';
import { pinsMatch } from '../../shared/pins-match';

function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const { newPassword, confirmPassword } = group.value as {
    newPassword: string;
    confirmPassword: string;
  };
  return confirmPassword && newPassword !== confirmPassword ? { mismatch: true } : null;
}

@Component({
  selector: 'app-profile',
  imports: [ReactiveFormsModule, DatePipe],
  templateUrl: './profile.component.html',
})
export class ProfileComponent {
  private readonly userService = inject(UserService);
  private readonly sensitive = inject(SensitiveService);
  protected readonly auth = inject(AuthService);

  readonly serverError = serverError;
  readonly minLength = PASSWORD_MIN_LENGTH;
  readonly saving = signal(false);
  readonly error = signal<string | null>(null);

  readonly form = inject(FormBuilder).nonNullable.group(
    {
      currentPassword: ['', Validators.required],
      newPassword: [
        '',
        [
          Validators.required,
          Validators.minLength(PASSWORD_MIN_LENGTH),
          Validators.maxLength(PASSWORD_MAX_LENGTH),
        ],
      ],
      confirmPassword: ['', Validators.required],
    },
    { validators: passwordsMatch },
  );

  // The PIN for sensitive items
  readonly pinSaving = signal(false);
  readonly pinSaved = signal(false);
  readonly pinError = signal<string | null>(null);
  /** Proving it's them with the account password instead of the PIN they forgot. */
  readonly forgotPin = signal(false);
  readonly pinForm = inject(FormBuilder).nonNullable.group(
    {
      proof: [''],
      pin: ['', [Validators.required, Validators.pattern(PIN_PATTERN)]],
      confirmPin: ['', Validators.required],
    },
    { validators: pinsMatch },
  );

  toggleForgotPin(): void {
    this.forgotPin.update((v) => !v);
    this.pinForm.controls.proof.reset();
    this.pinError.set(null);
  }

  savePin(): void {
    this.pinSaved.set(false);
    if (this.pinForm.invalid) {
      this.pinForm.markAllAsTouched();
      return;
    }
    const { proof, pin } = this.pinForm.getRawValue();
    const change = this.auth.user()?.pinSet;
    this.pinSaving.set(true);
    this.pinError.set(null);
    this.sensitive
      .setPin(
        !change
          ? { pin }
          : this.forgotPin()
            ? { pin, password: proof }
            : { pin, currentPin: proof },
      )
      .subscribe({
        next: () => {
          this.pinForm.reset();
          this.forgotPin.set(false);
          this.pinSaved.set(true);
          this.pinSaving.set(false);
        },
        error: (err) => {
          this.pinError.set(applyServerErrors(this.pinForm, err, 'Failed to save the PIN.'));
          this.pinSaving.set(false);
        },
      });
  }

  changePassword(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { currentPassword, newPassword } = this.form.getRawValue();
    this.saving.set(true);
    this.error.set(null);
    this.userService.changePassword({ currentPassword, newPassword }).subscribe({
      // The server ends every session of this user, this one included.
      next: () => this.auth.endSession('password-changed'),
      error: (err) => {
        this.error.set(applyServerErrors(this.form, err, 'Failed to change the password.'));
        this.saving.set(false);
      },
    });
  }
}
