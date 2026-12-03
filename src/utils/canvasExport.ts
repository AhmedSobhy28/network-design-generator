/** Lets the topology canvas hand the export bar a "render the whole graph" function. */
type FullRender = (scale?: number) => Promise<Blob>;

let handler: FullRender | null = null;

export function setFullGraphExporter(fn: FullRender | null): void {
  handler = fn;
}

export function getFullGraphExporter(): FullRender | null {
  return handler;
}
