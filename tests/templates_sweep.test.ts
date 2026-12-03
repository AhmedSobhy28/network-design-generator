import { describe, expect, it } from 'vitest';
import { buildAll } from '../src/hooks/useDesign';
import { AREA_DEVICES } from '../src/utils/offices';
import { TEMPLATES, templateProject } from '../src/utils/templates';

/** Templates must build on any reasonable numbers, with or without the internet link. */
describe('template sweep', () => {
  for (const t of TEMPLATES) {
    it(`${t.id} builds for 1-6 areas and many device counts`, () => {
      const bad: string[] = [];
      for (let n = 1; n <= 6; n += 1) {
        for (const per of [0, 1, 4, 5, 10, 22, 23]) {
          for (const net of [true, false]) {
            const areas = Array.from({ length: n }, (_, i) => ({ name: `Area ${i}`, counts: Object.fromEntries(AREA_DEVICES.map((d) => [d.category, per])) }));
            const r = buildAll(templateProject(t, areas, 'x', '10.0.0.0/16', net).project);
            const total = n * per * AREA_DEVICES.length;
            if (r.errors.length > 0 && total <= 900) bad.push(`areas=${n} per=${per} net=${net}: ${r.errors[0]}`);
          }
        }
      }
      expect(bad).toEqual([]);
    });
  }
  it('the exact Home numbers from the bug report build', () => {
    const t = TEMPLATES[0];
    const areas = [{ name: 'Home', counts: { pc: 4, laptop: 5, printer: 4, ipphone: 4, ap: 1, camera: 4, sensor: 0 } }];
    expect(buildAll(templateProject(t, areas, 'Home network', '10.0.0.0/16', true).project).errors).toEqual([]);
  });
});
