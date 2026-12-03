import { describe, expect, it } from 'vitest';
import { buildDesign } from '../src/engine/build';
import { cableFor } from '../src/engine/catalog';
import { checkLink } from '../src/engine/manual';
import { areasProject } from '../src/utils/offices';

describe('link rules from the design brief', () => {
  it('cable types: different layers straight-through, same layer cross-over', () => {
    expect(cableFor('router', 'switch', false)).toBe('Copper Straight-Through');
    expect(cableFor('switch', 'pc', false)).toBe('Copper Straight-Through');
    expect(cableFor('switch', 'ap', false)).toBe('Copper Straight-Through');
    expect(cableFor('switch', 'switch', false)).toBe('Copper Cross-Over');
    expect(cableFor('router', 'router', false)).toBe('Copper Cross-Over');
    expect(cableFor('pc', 'router', false)).toBe('Copper Cross-Over');
    expect(cableFor('router', 'router', true)).toBe('Serial DCE');
  });
  it('end device to end device is refused; end device straight to a router is allowed with a warning', () => {
    const design = buildDesign(areasProject('t', '10.0.0.0/16', [{ name: 'A', counts: { pc: 2 } }, { name: 'B', counts: { pc: 1 } }]).project);
    expect(checkLink(design, 'PC1', 'PC2').ok).toBe(false);
    // free PC3's port first (its only cable goes to the switch), as if the user unplugged it
    const freed = { ...design, links: design.links.filter((l) => l.from.device !== 'PC3' && l.to.device !== 'PC3') };
    const r = checkLink(freed, 'PC3', 'R1');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.warn).toContain('switch in between');
  });
});
