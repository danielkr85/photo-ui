import { tagColorClass } from './tag-color';

describe('tagColorClass', () => {
  it('gives an id the same colour every time, within the six classes', () => {
    expect(tagColorClass(8)).toBe(tagColorClass(8));
    expect([1, 2, 3, 4, 5, 6, 7].map(tagColorClass)).toEqual(
      [1, 2, 3, 4, 5, 0, 1].map((n) => `tag-color-${n}`),
    );
  });
});
