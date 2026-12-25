/** Stands in for the browser's AudioContext, which starts suspended until the user has clicked something. */
export class FakeAudioContext {
  static allowed = true;
  static last: FakeAudioContext;
  state: AudioContextState = FakeAudioContext.allowed ? 'running' : 'suspended';
  onstatechange: (() => void) | null = null;
  currentTime = 0;
  destination = {};

  constructor() {
    FakeAudioContext.last = this;
  }

  createGain() {
    const gain = {
      value: 1,
      setValueAtTime: () => undefined,
      linearRampToValueAtTime: () => undefined,
      exponentialRampToValueAtTime: () => undefined,
    };
    return { gain, connect: (next: unknown) => next };
  }

  createOscillator() {
    return {
      frequency: { value: 0 },
      connect: (next: unknown) => next,
      start: () => undefined,
      stop: () => undefined,
    };
  }

  resume = () => this.become(FakeAudioContext.allowed ? 'running' : this.state);
  suspend = () => this.become('suspended');
  close = () => this.become('closed');

  private become(state: AudioContextState): Promise<void> {
    this.state = state;
    this.onstatechange?.();
    return Promise.resolve();
  }
}
