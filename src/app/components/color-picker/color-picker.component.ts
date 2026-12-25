import { Component, input, output } from '@angular/core';

/** A few suggested colours plus the browser's own colour picker. Colours are #rrggbb in lower case. */
@Component({
  selector: 'app-color-picker',
  template: `
    <div class="d-flex flex-wrap gap-1 align-items-center" role="group" [attr.aria-label]="label()">
      @for (c of colors(); track c) {
        <button
          type="button"
          class="choice"
          [class.chosen]="c === color()"
          [style.background-color]="c"
          [attr.aria-label]="label() + ' ' + c"
          [attr.aria-pressed]="c === color()"
          (click)="picked.emit(c)"
        ></button>
      }
      <input
        type="color"
        class="form-control form-control-color form-control-sm"
        [attr.aria-label]="label() + ', any colour'"
        title="Any colour"
        [value]="color()"
        (input)="picked.emit($any($event.target).value.toLowerCase())"
      />
    </div>
  `,
  styles: `
    .choice {
      width: 1.75rem;
      height: 1.75rem;
      padding: 0;
      border: 2px solid var(--bs-border-color);
      border-radius: 50%;
    }
    .chosen,
    .choice:focus-visible {
      outline: 3px solid var(--bs-primary);
      outline-offset: 1px;
    }
  `,
})
export class ColorPickerComponent {
  readonly label = input.required<string>();
  readonly color = input.required<string>();
  readonly colors = input.required<string[]>();
  readonly picked = output<string>();
}
