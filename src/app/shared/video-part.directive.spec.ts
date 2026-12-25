import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { VideoTrim } from '../models/album.model';
import { partUrl, VideoPartDirective } from './video-part.directive';

@Component({
  imports: [VideoPartDirective],
  template: `<video [appVideoPart]="part()" [partLoops]="loops()"></video>`,
})
class HostComponent {
  readonly part = signal<VideoTrim | null>({ startMs: 2000, endMs: 5000 });
  readonly loops = signal(false);
}

describe('VideoPartDirective', () => {
  function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    const video = (fixture.nativeElement as HTMLElement).querySelector('video')!;
    let time = 0;
    Object.defineProperty(video, 'readyState', { value: 4 });
    Object.defineProperty(video, 'currentTime', { get: () => time, set: (t) => (time = t) });
    const pause = vi.spyOn(video, 'pause').mockImplementation(() => undefined);
    const at = (seconds: number, event = 'timeupdate') => {
      time = seconds;
      video.dispatchEvent(new Event(event));
      return time;
    };
    return { fixture, host: fixture.componentInstance, at, pause };
  }

  it('starts at the part, stops at its end, and plays it again from there', () => {
    const { at, pause } = setup();
    expect(at(0, 'loadedmetadata')).toBe(2);
    expect(at(3.5)).toBe(3.5);
    expect(pause).not.toHaveBeenCalled();
    expect(at(5)).toBe(5);
    expect(pause).toHaveBeenCalledTimes(1);
    expect(at(5, 'play')).toBe(2);
    expect(at(9, 'seeking')).toBe(5);
    expect(at(1, 'seeking')).toBe(2);
  });

  it('goes round, and leaves whole videos alone', () => {
    const { fixture, host, at, pause } = setup();
    host.loops.set(true);
    fixture.detectChanges();
    expect(at(5.1)).toBe(2);
    expect(pause).not.toHaveBeenCalled();
    host.part.set(null);
    fixture.detectChanges();
    expect(at(0)).toBe(0);
    expect(at(9)).toBe(9);
  });

  it('lets the browser load from the start of the part', () => {
    expect(partUrl('https://b/v.mp4?sig=1', { startMs: 1500, endMs: 9000 })).toBe(
      'https://b/v.mp4?sig=1#t=1.5',
    );
    expect(partUrl('https://b/v.mp4', null)).toBe('https://b/v.mp4');
  });
});
