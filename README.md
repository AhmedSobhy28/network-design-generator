# Network Design Generator

Name your project, say how many networks you want, add your devices, press **Draw my network**. The app draws the topology and gives you the cables, the IP plan, Cisco IOS configs, ping tests and a shopping list for Packet Tracer.

**Live app:** https://ahmedsobhy28.github.io/network-design-generator/

The logic is a rule-based engine in TypeScript. No AI decides anything at run time, so the same input always gives the same output. Everything runs in your browser; nothing is sent anywhere.

## How it works
1. Give the project a name.
2. Say how many networks. Rule: each switch with its end devices is one network, and each router counts as one more. So networks = switches + routers.
3. Add devices (router, switch, PC, IP phone, printer, server, and so on) with the Packet Tracer model and the quantity.
4. Press Draw. Cables, IPs and configs are made for you. You can drag devices, draw extra cables by hand, and undo or redo. The drawing refits when the window changes size, and the Fit button brings it back after you move or zoom.

Your design is kept in this browser automatically (the design only, no passwords or keys). Download > JSON saves it as a file and "Open saved design (JSON)" opens it again. A bad file shows an error and changes nothing.

## What you get
- **Drawing**: a tree (internet or core router on top, then routers, switches, end devices) with port names on the cables. With 5 or more routers the routers form a tree.
- **Cables**: the full cable list with ports and cable type.
- **IP addresses**: VLSM plan with 25% growth room per LAN and /30 links between routers.
- **Configs**: per-device Cisco IOS configs with a reason for each line, plus an optional Arabic explanation. Every password is a `CHANGE_ME` placeholder and the app warns about it.
- **Ping tests**: which pings should work and why, from the ACL and routing rules.
- **Devices to buy**: the Packet Tracer model for each device and its port use.
- **Download**: ZIP, PDF (with the drawing), PNG of the whole drawing, PKT (beta), JSON, cabling CSV and matrix CSV.

## Limits (read these)
- Configs are templates. They are checked by unit tests and by reading, not by running them in real Packet Tracer, GNS3 or CML. Verify before real use.
- The PKT export is a beta and is not tested on every model.
- The ping tests are static analysis, not a simulation.
- Phones and tablets may be missing or approximate in the model catalog. The Arabic explanations are not reviewed.

## Develop
```
npm ci
npm run dev
npm test        # unit tests (engine, generators, exports, layout, autosave and import)
npm run build && npm run test:e2e   # browser tests (Playwright): the drawing stays in frame after resize
npm run lint
npm run build
```

Layout: `src/engine` (sizing, VLSM, topology, hardware, design), `src/generators` (IOS, matrix, cabling), `src/components`, `src/pages`, `src/hooks`, `src/exports`, `src/utils`, `tests/`, `docs/`, `public/pkt` (Packet Tracer model data made by `scripts/gen-pkt-data.py`).

Security: see [SECURITY.md](SECURITY.md). Dependabot keeps dependencies and workflows up to date.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/CONTRACT.md](docs/CONTRACT.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

Fonts (Inter, Space Grotesk, JetBrains Mono) are bundled with the app, so no request goes to Google Fonts. The page has a Content-Security-Policy that only allows its own files.

License: MIT
