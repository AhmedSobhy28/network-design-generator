# Network Design Generator

Enter how many devices you have and what the network is for. The app builds the design in front of you: topology, VLANs, a VLSM IP plan, Cisco IOS configs with a line-by-line explanation, a connectivity matrix, a cabling table, recommended hardware, and exports.

The logic is a rule-based engine in TypeScript. No AI is used to decide the design, so the same input always gives the same output.

**Status:** skeleton. Engine and UI are being built in phases.

## Planned features
- Purpose presets: office, school, cafe, clinic
- Automatic VLANs and VLSM addressing
- Interactive topology (React Flow) with Packet Tracer style device icons
- Per-device Cisco IOS configs (VLAN, DHCP, inter-VLAN routing, ACL, NAT, OSPF) with explanations
- Static connectivity matrix and cabling table
- Recommended hardware with reasons
- Export: PNG, PDF, configs ZIP, JSON

## Develop
```
npm install
npm run dev
npm test
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) and [CONTRIBUTING.md](CONTRIBUTING.md).

## Limits
Generated configs are templates. Verify them in Packet Tracer, GNS3 or CML before real use. The connectivity matrix is static analysis, not a simulation.

License: MIT
