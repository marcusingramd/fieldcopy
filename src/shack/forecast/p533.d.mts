interface Module {
  HEAPF32: Float32Array
  FS: { mkdir(path: string): void; writeFile(path: string, data: Uint8Array): void }
  _ionosphere(): number
  _load(month: number): number
  _station(sunspots: number, power: number, needed: number): void
  _chance(lat: number, lon: number, toLat: number, toLon: number, hour: number, mhz: number): number
}
declare const create: (options: { wasmBinary?: Uint8Array }) => Promise<Module>
export default create
export type { Module }
