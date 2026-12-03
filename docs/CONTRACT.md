# Module contract

What the code promises today. If you change one of these, change the tests with it.

- Everything the user sees comes from one `Design` (see `src/types/project.ts`), built by `buildDesign(project)` in `src/engine/build.ts`. It is pure and deterministic: no DOM, no network, no randomness.
- `buildDesign` never throws for a normal project. Problems come back as `design.messages` with level `error`, `warning` or `info`. A project with an error message has no configs, matrix or cabling.
- Network rule (`src/utils/autonets.ts`): each switch with its end devices is one network, and each router counts as one more, so networks = switches + routers. With 5 or more routers the routers are joined in a tree. A router that cannot take more direct cables gets a meeting-point network.
- Addressing: the base block must be between /8 and /29. Each LAN needs `ceil(devices * (1 + growth / 100))` hosts (growth defaults to 25 percent, minimum 2) and gets the smallest prefix that fits. Subnets are placed largest first, each aligned to its size. WAN links are /30. If the block is too small, an error message says which network did not fit.
- Passwords in every generated config are the placeholder `CHANGE_ME`. Every config starts with a warning line saying so.
- Every line in a generated config carries a short reason (`ConfigLine.why`).
- The ping matrix reads the same data the config generator writes, so the two cannot disagree.
- Every model in the catalog (`src/engine/catalog.ts`) must build with zero errors. `tests/builder.test.ts` loops over the whole catalog to pin this.
- Autosave (`src/utils/persist.ts`) stores only the project, under one key, and ignores damaged or unbuildable data. Importing a JSON file accepts only a file that `parseBundleJson` accepts and whose project builds without errors.

## Public functions
- `src/engine/build.ts`: `buildDesign(project): Design`
- `src/utils/autonets.ts`: `autoNetworks(project): { project, notes, networkCount }`
- `src/generators/configs.ts`: `generateConfigs(design): DeviceConfig[]`
- `src/generators/matrix.ts`: `buildMatrix(design): MatrixRow[]`
- `src/generators/cabling.ts`: `buildCablingTable(design): CablingRow[]`
- `src/generators/why.ts`: `explainPing(design, matrix, from, to)`
- `src/hooks/useDesign.ts`: `buildAll(project): DesignResult` (design, configs, matrix, cabling, errors)
- `src/exports`: `exportJson`, `parseBundleJson`, `exportZip`, `exportPdf`, `exportPng`, `exportPkt`, `cablingToCsv`, `matrixToCsv`
- `src/utils/persist.ts`: `saveDesign`, `loadDesign`, `projectFromJson`
