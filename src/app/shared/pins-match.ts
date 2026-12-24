import { AbstractControl, ValidationErrors } from '@angular/forms';

/** For a group with `pin` and `confirmPin`. */
export function pinsMatch(group: AbstractControl): ValidationErrors | null {
  const { pin, confirmPin } = group.value as { pin: string; confirmPin: string };
  return confirmPin && pin !== confirmPin ? { mismatch: true } : null;
}
