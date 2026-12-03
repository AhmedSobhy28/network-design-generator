import { describe, expect, it } from 'vitest';
import { explainAr, UNKNOWN_AR } from '../src/utils/arabicExplain';

describe('Arabic explanations', () => {
  it('explains known commands', () => {
    expect(explainAr('hostname R1').text).toContain('R1');
    expect(explainAr(' no shutdown').known).toBe(true);
    expect(explainAr('ip route 0.0.0.0 0.0.0.0 10.0.0.1').text).toContain('10.0.0.1');
    expect(explainAr('! note').known).toBe(true);
  });
  it('marks unknown commands', () => {
    const r = explainAr('some made-up command');
    expect(r.known).toBe(false);
    expect(r.text).toBe(UNKNOWN_AR);
  });
});
