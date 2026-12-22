// The self-contained ESM build avoids the native/web Metro tslib interop shim.
declare module 'pdf-lib/dist/pdf-lib.esm.min.js' {
  export { PDFDocument, StandardFonts } from 'pdf-lib'
}
