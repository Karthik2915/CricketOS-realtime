import { describe, expect, it } from 'vitest';
import { initials, matchesTournament } from './tournamentSearch.js';

const ppl = (n: number, name = n === 1 ? 'PPL' : `PPL ${n}`) => ({ name, seasonNo: n, leagueName: 'PPL' });

describe('tournament search', () => {
  it('builds initials only for multi-word names', () => {
    expect(initials('Paradise Premier League')).toBe('ppl');
    expect(initials('Paradise Premier League 4')).toBe('ppl');
    expect(initials('PPL 2')).toBe('');
  });

  it('finds every PPL season by "ppl", whatever the case or spacing', () => {
    for (const q of ['ppl', 'PPL', ' Ppl ']) for (let n = 1; n <= 4; n++) expect(matchesTournament(q, ppl(n))).toBe(true);
  });

  it('finds one season by league plus number', () => {
    expect(matchesTournament('ppl 2', ppl(2))).toBe(true);
    expect(matchesTournament('ppl2', ppl(2))).toBe(true);
    expect(matchesTournament('ppl 2', ppl(3))).toBe(false);
    expect(matchesTournament('ppl 1', ppl(1))).toBe(true); // season 1 is just named "PPL"
    expect(matchesTournament('ppl1', { name: 'PPL 10', seasonNo: 10, leagueName: 'PPL' })).toBe(false);
  });

  it('finds a spelled-out league by its initials', () => {
    const t = { name: 'Paradise Premier League 3', seasonNo: 3, leagueName: 'Paradise Premier League' };
    expect(matchesTournament('ppl', t)).toBe(true);
    expect(matchesTournament('ppl3', t)).toBe(true);
    expect(matchesTournament('ppl4', t)).toBe(false);
    expect(matchesTournament('premier', t)).toBe(true);
  });

  it('does not match unrelated names or one-letter queries', () => {
    expect(matchesTournament('ppl', { name: 'Paradise Youth Star Cup' })).toBe(false);
    expect(matchesTournament('p', ppl(1))).toBe(false);
  });
});
