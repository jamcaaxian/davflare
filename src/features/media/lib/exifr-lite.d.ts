// exifr ships one declaration file for all of its builds; the lite build has the same API.
declare module "exifr/dist/lite.esm.mjs" {
  import exifr from "exifr"
  export default exifr
}
