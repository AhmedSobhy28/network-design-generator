import { describe, expect, it } from 'vitest';
import { buildAll } from '../src/hooks/useDesign';
import { explainAr } from '../src/utils/arabicExplain';
import { TEMPLATES, templateProject } from '../src/utils/templates';

describe('Arabic table covers generated configs', () => {
  for (const t of TEMPLATES) {
    it(`${t.id}: no command without an explanation`, () => {
      const { project } = templateProject(t, t.areas, 'x', '10.0.0.0/16', t.internet);
      const res = buildAll(project);
      expect(res.errors).toEqual([]);
      const unknown = new Set<string>();
      for (const c of res.configs) for (const l of c.lines) if (!explainAr(l.cmd).known) unknown.add(l.cmd.trim());
      expect([...unknown]).toEqual([]);
    });
  }
});
