# Module contract

All modules are pure TypeScript, strict mode, no runtime dependencies, deterministic output. Types live in `src/types/network.ts`.

## Conventions
- VLAN ids: departments 10, 20, 30... (step 10, in the order entered); SERVERS = 100, PRINTERS = 110 (only if any), GUEST = 200 (only if guestWifi), MGMT = 99. VLAN 1 and 1002-1005 are never used.
- Growth: requiredHosts = ceil(devices * 1.3) + 1 (gateway). Subnet size = smallest power of two that holds requiredHosts + 2 (network and broadcast). Minimum prefix /30 for VLANs.
- VLSM: sort VLAN subnets by size, largest first (ties by VLAN id), align each block to its size, uint32 math only. Router links get /30 from the same base block after the VLAN subnets. Loopback /32 for router and core. The gateway is the first usable address.
- Device ids and names: `R1` (edge router), `FW1` (firewall, only if purpose is clinic or school), `CORE` (core switch), `SW1..SWn` (access switches, 24-port), `SRV1..SRVn` (servers, one node each), `PCS-<vlanId>` (grouped PCs of one VLAN, `count` = number), `PRN-<vlanId>` (printers of one VLAN).
- Mode: `roas` when total end devices <= 60 and redundancy is false: R1 gets one sub-interface per VLAN on the trunk to CORE (a layer-2 switch). Otherwise `l3core`: CORE is an L3 switch holding the SVIs, linked to R1 by a routed /30.
- Ports: R1 `Gi0/0` WAN, `Gi0/1` LAN (trunk in roas, routed in l3core). CORE uses `Gi1/0/<n>` ports: `Gi1/0/1` uplink to R1, then access-switch uplinks. Access switches use `Gi0/1` as uplink and `Fa0/<n>` for hosts. Servers attach to CORE. Every link has both ports named.
- ACL policy (`AclRule[]`, evaluated top-down, implicit deny at the end): guest can reach only the internet; each department can reach SERVERS and the internet but not other departments; the IT department (if named "IT") can reach everything; SERVERS can reply (return traffic is modeled by the matrix); MGMT reachable only from IT.
- Config lines: every `ConfigLine` has `cmd` and a short `why`. Exported passwords are placeholders (`CHANGE_ME`).
- Disclaimer: configs are templates, to be verified in Packet Tracer, GNS3 or CML.

## Public API (file: function)
- `src/utils/ipv4.ts`: `ipToInt`, `intToIp`, `prefixToMask`, `maskToWildcard`, `subnetInfo(network, prefix)`, `isValidIp`, `parseCidr`.
- `src/engine/sizing.ts`: `sizeVlans(req: Requirements): Vlan[]`.
- `src/engine/vlsm.ts`: `allocate(base: string, vlans: Vlan[], p2pCount: number, loopbacks: number): Subnet[]` (throws a clear error when the block is too small).
- `src/engine/topology.ts`: `buildTopology(req, vlans, subnets): { mode, devices, links }`.
- `src/engine/hardware.ts`: `recommendHardware(req, devices, mode): HardwareRecommendation[]`.
- `src/engine/design.ts`: `generateDesign(req: Requirements): NetworkDesign` (composes everything, builds `acls` and `messages`).
- `src/generators/ios.ts`: `generateConfigs(design): DeviceConfig[]`.
- `src/generators/connectivity.ts`: `buildMatrix(design)` returning rows `{ from, to, allowed, reason, pingCommand }`.
- `src/generators/cabling.ts`: `buildCablingTable(design)` returning `{ from, fromPort, to, toPort, cable, vlans }[]`.
- `src/exports/*`: `exportPng`, `exportPdf`, `exportZip`, `exportJson`.
- `src/components/icons/DeviceIcons.tsx`: `DeviceIcon({ kind, size })`, Packet Tracer look-alike SVGs (own drawings, no Cisco assets).

## Amendments after cross-review (these override the text above)
- Firewall (clinic, school) is inline: `R1 Gi0/1 <-> FW1 Gi0/0`, `FW1 Gi0/1 <-> CORE Gi1/0/1`, both routed /30 links. R1 `Gi0/0` is WAN only. A firewall forces `l3core`.
- p2p link count: roas 0, l3core 1, l3core with firewall 2. Loopbacks: roas 1, l3core 2.
- Models: ISR 4331, Catalyst 2960-24TT (access and roas core), Catalyst 3650-24PS (L3 core), ASA 5506-X, Server-PT, PC-PT, Printer-PT.
- Grouped end devices keep one link with a port range label such as `Fa0/1-14`; split groups are named `PCS-30-2`. Access switches use `Fa0/1..22` for hosts.
- Department VLAN ids skip 99, 100, 110 and 200. Growth uses integer math. Loopbacks never use the last address of the base block.
- ACL policy is explicit: guest to internet only; departments reach servers, printers and the internet; printers reach servers; servers get explicit permits back; MGMT only from IT.
- Models in `hardware.ts` use the same 22-host rule as the topology.
