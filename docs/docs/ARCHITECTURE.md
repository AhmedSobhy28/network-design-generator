# Architecture

```
Requirements (purpose, device counts, departments)
        |
        v
  src/engine        -> NetworkDesign (VLANs, subnets, devices, links, ACLs, hardware picks)
        |
        +--> src/generators  -> IOS configs (with line explanations), cabling table, connectivity matrix
        +--> src/components  -> React Flow topology, tables, inspector
        +--> src/exports     -> PNG, PDF, ZIP of configs, JSON
```

| Folder | Role |
| --- | --- |
| `src/types` | Shared TypeScript models |
| `src/engine` | IPv4 math, VLAN sizing, VLSM, topology rules, hardware recommendation |
| `src/generators` | Cisco IOS config, cabling, connectivity analysis |
| `src/components` | UI building blocks, device icons, topology canvas |
| `src/pages` | Screens (wizard + workspace) |
| `src/hooks` | React hooks (design state, reduced motion) |
| `src/exports` | File exporters |
| `src/utils` | Small helpers |
| `tests` | Vitest unit and property tests |

## Limits
The connectivity matrix is static reachability analysis, not a simulation. Generated configs are templates: verify them in Packet Tracer, GNS3 or CML before using them anywhere real.
