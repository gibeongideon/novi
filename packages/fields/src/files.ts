/** A binary value as Odoo 20 reads it (`{size, checksum}`), or a new upload (base64), or none. */
export type BinaryValue = { size?: number; checksum?: string } | string | false | null | undefined;

/** A file chosen by the user, as Odoo saves binaries: base64 without the data-URL prefix. */
export function readAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^;]*;base64,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

/** What changes when the stored file changes (cache key for Odoo's `/web/image` and `/web/content`). */
export function binaryStamp(value: BinaryValue): string {
  return value && typeof value === "object" ? String(value.checksum ?? value.size ?? "") : "";
}
