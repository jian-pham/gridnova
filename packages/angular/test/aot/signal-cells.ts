// Cell components with signal inputs (`input()`), compiled ahead of time by `ngc` before the
// tests run (see compile.ts). Under JIT, which the other adapter tests use, `input()` is not
// an input at all: only the compiler's transform turns it into one.
import {
  booleanAttribute,
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  numberAttribute,
} from '@angular/core';

@Component({
  selector: 'test-signal-tag',
  template: `<b
    class="signal-tag"
    [attr.data-tone]="tone()"
    [attr.data-size]="size()"
    [attr.data-strong]="strong()"
    [attr.data-label]="label()"
    >{{ text() }}</b
  >`,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SignalTagComponent {
  readonly value = input('');
  /** An alias: `ngCell` and the reset use the name the template binds. */
  readonly tone = input('plain', { alias: 'tagTone' });
  /** A transform, applied by `setInput` and so by a reset too. */
  readonly size = input(1, { transform: numberAttribute });
  readonly strong = input(false, { transform: booleanAttribute });
  /** Required: nothing to read before it is set, so never reset. */
  readonly label = input.required<string>();
  protected readonly text = computed(() => this.value().toUpperCase());
}
