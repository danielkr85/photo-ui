import { formatPeriod } from './format';

describe('formatPeriod', () => {
  it('says a period as briefly as it goes', () => {
    expect(formatPeriod('2019-01-01', '2019-12-31')).toBe('2019');
    expect(formatPeriod('2019-01-01', '2021-12-31')).toBe('2019 – 2021');
    expect(formatPeriod('2020-02-01', '2020-02-29')).toBe('February 2020');
    expect(formatPeriod('2019-03-01', '2021-07-31')).toBe('Mar 2019 – Jul 2021');
    expect(formatPeriod('2019-03-05', '2021-07-31')).toBe('Mar 5, 2019 – Jul 31, 2021');
    expect(formatPeriod('2019-03-01', undefined)).toBe('Since Mar 2019');
    expect(formatPeriod(undefined, '2019-03-15')).toBe('Until Mar 15, 2019');
  });
});
