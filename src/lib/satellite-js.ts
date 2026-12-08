/**
 * JS-only re-exports from satellite.js.
 * The package main entry also pulls WASM pthread workers that this demo does not use.
 */
export { twoline2satrec } from '../../node_modules/satellite.js/dist/io.js'
export { propagate, gstime } from '../../node_modules/satellite.js/dist/propagation.js'
export {
  degreesLat,
  degreesLong,
  eciToGeodetic,
} from '../../node_modules/satellite.js/dist/transforms.js'
export type { SatRec } from '../../node_modules/satellite.js/dist/propagation/SatRec.js'
