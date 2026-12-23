import { describe, expect, it } from 'vitest';
import { nextSeasonName } from './seasonName.js';

describe('nextSeasonName', () => {
  it('counts a numbered name up', () => {
    expect(nextSeasonName('PPL 4', 4, 5)).toBe('PPL 5');
    expect(nextSeasonName('Paradise Premier League 12', 12, 13)).toBe('Paradise Premier League 13');
  });
  it('keeps a name that is not numbered by season', () => {
    expect(nextSeasonName('PPL', 1, 2)).toBe('PPL');
    expect(nextSeasonName('Summer Cup 2026', 3, 4)).toBe('Summer Cup 2026');
    expect(nextSeasonName('Summer Cup', undefined, 2)).toBe('Summer Cup');
  });
});
