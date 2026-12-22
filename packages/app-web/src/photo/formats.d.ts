// The parts that are used here of two libraries without types for these files.
declare module 'libheif-js/libheif-wasm/libheif-bundle.mjs' {
  interface HeifImage {
    is_primary(): boolean;
    get_width(): number;
    get_height(): number;
    display(into: ImageData, done: (shown: ImageData | null) => void): void;
    free(): void;
  }
  interface HeifDecoder {
    decode(file: ArrayBuffer): HeifImage[];
  }
  export default function libheif(): { HeifDecoder: new () => HeifDecoder };
}
declare module 'exifr/dist/lite.esm.mjs' {
  export function parse(
    file: ArrayBuffer,
    options: Record<string, boolean>,
  ): Promise<Record<string, unknown> | undefined>;
}
