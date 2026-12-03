# Architecture

```
Project (name, base block, device rows, optional networks, hand cables, dragged positions)
        |
        v
  src/utils/autonets  -> adds the networks the rule makes (switches + routers)
        |
        v
  src/engine/build    -> Design (devices, links, subnets, addresses, routes, hardware notes, messages)
        |
        +--> src/generators  -> IOS configs (with a reason per line), cabling table, ping matrix, ping explanations
        +--> src/components  -> drawing (React Flow), tables, builder, export menu
        +--> src/exports     -> PNG, PDF, ZIP, PKT (beta), JSON, CSV
```

`src/hooks/useDesign.ts` runs the whole pipeline for one project. `src/pages/Home.tsx` holds the screen state: the project, what is drawn, undo and redo, autosave and Open saved design.

| Folder | Role |
| --- | --- |
| `src/types` | Shared TypeScript models (`project.ts`: Project and Design) |
| `src/engine` | Device catalog (the Packet Tracer models), validation, placing devices, cabling and ports, VLSM addressing, routes, hardware notes, manual cables |
| `src/generators` | Cisco IOS configs, cabling table, ping matrix, "why will it ping" |
| `src/components` | Builder, drawing, device icons, tabs, export menu |
| `src/pages` | The single screen |
| `src/hooks` | `useDesign` |
| `src/exports` | File exporters. `pkt/` writes Packet Tracer files from data in `public/pkt` |
| `src/utils` | IPv4 math, network rule (`autonets`), layout, moving devices, examples, autosave and JSON import (`persist`), Arabic explanations |
| `tests` | Vitest unit and property tests |
| `e2e` | Playwright browser tests (the drawing must stay in frame after a resize) |

## Limits
The ping matrix is static analysis, not a simulation. Generated configs are templates: check them in Packet Tracer, GNS3 or CML before real use. The PKT export is a beta and was not opened in real Packet Tracer for every model.
