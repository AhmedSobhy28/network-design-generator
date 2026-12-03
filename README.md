# Network Design Generator

Enter how many devices you have and what the network is for. The app builds the design in front of you: topology, VLANs, a VLSM IP plan, Cisco IOS configs with a line-by-line explanation, a ping (connectivity) matrix, a cabling table, recommended hardware, and exports.

**Live app:** https://ahmedsobhy28.github.io/network-design-generator/

The logic is a rule-based engine in TypeScript. No AI decides the design at run time, so the same input always gives the same output.

## What it does
- Presets (small office, clinic, school) and purposes: office, school, cafe, clinic
- Departments, printers, servers, guest Wi-Fi, redundancy, and your own base block
- Automatic VLANs (departments 10, 20, 30..., SERVERS 100, PRINTERS 110, GUEST 200, MGMT 99) and a VLSM plan with 30% growth
- Two designs: router on a stick (small) or a layer 3 core switch with SVIs (larger, or with a firewall or redundancy); clinics and schools get an inline firewall
- Interactive topology (React Flow) with Packet Tracer style device icons, drawn as our own SVGs
- Per-device Cisco IOS configs with a reason for every line (VLANs, trunks, DHCP, ACLs, NAT, routing, SSH)
- Ping matrix generated from the same ACL rules as the configs
- Cabling table, recommended hardware with reasons
- Export: ZIP (configs, JSON, CSVs, README), PDF report, PNG of the topology, JSON, CSV

## Limits (read these)
- Configs are templates. They are checked by unit tests and by reading, not by running them in Packet Tracer, GNS3 or CML. Verify before real use.
- The ping matrix is static analysis of the ACLs, not a simulation.
- Port names are generic (Gi0/0, Gi1/0/1). Map them to the interfaces of the model you buy.
- Some hardware throughput figures are marked unverified in the app because no official datasheet was read for them.

## Develop
```
npm install
npm run dev
npm test        # unit tests (engine, generators, exports, layout)
npm run lint
npm run build
```

Layout: `src/engine` (sizing, VLSM, topology, hardware, design), `src/generators` (IOS, matrix, cabling), `src/components`, `src/pages`, `src/hooks`, `src/exports`, `src/utils`, `tests/`, `docs/`.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/CONTRACT.md](docs/CONTRACT.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## How it was built
Different AI tools wrote different modules from a shared contract, then reviewed each other's work: ChatGPT (IPv4, sizing, VLSM), Gemini (topology, design), Claude (IOS configs, matrix, cabling), Perplexity (hardware), Muse (device icons), Bolt (exports). Integration, the UI, fixes and tests were done by the project owner's assistant. Every module has unit tests.

License: MIT
