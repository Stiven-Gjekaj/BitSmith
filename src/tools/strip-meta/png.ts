import { type MetadataKind, readExifKinds } from "../../lib/image/exif";
import { addKinds, type StripResult, untouched } from "./jpeg";
import { readXmpKinds } from "./xmp";

/**
 * Removes the metadata from a PNG without touching the picture.
 *
 * A PNG is a signature followed by chunks. Each chunk is a four byte length,
 * a four byte name, that many bytes, and a four byte checksum of its own.
 *
 * The checksums do not need recomputing, and that is the useful part of the
 * format here: every chunk carries its own, so a chunk that is copied
 * unchanged stays valid whatever happened to its neighbours. Nothing is
 * rewritten, so the image data is identical.
 */

const SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * What gets dropped.
 *
 * The three text chunks hold anything a program chose to write, which in
 * practice is the software name, the author, and sometimes a comment. eXIf is
 * the same Exif block a JPEG carries, so the camera, the time and the place.
 * tIME is when the picture was last changed.
 *
 * iCCP is not here. It is the colour profile, and it stays, for the same
 * reason the JPEG colour profile stays: dropping it changes how the picture
 * looks, and it says nothing about the person.
 */
const DROPPED = new Set(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);

/** Names what one dropped chunk holds. */
function readChunkKinds(name: string, body: Uint8Array): Set<MetadataKind> {
  if (name === "eXIf") {
    return readExifKinds(body);
  }
  if (name === "tIME") {
    return new Set(["date"]);
  }
  // A text chunk starts with a keyword and a zero byte. The PNG specification
  // gives the names for the software and the date, and XMP has its own. It
  // allows 79 bytes for a keyword, so a longer one is not looked at.
  const head = body.subarray(0, 80);
  const keyword = String.fromCharCode(
    ...head.subarray(0, Math.max(0, head.indexOf(0))),
  );
  if (keyword === "XML:com.adobe.xmp") {
    return readXmpKinds(body);
  }
  if (keyword === "Software") {
    return new Set(["software"]);
  }
  return new Set(keyword === "Creation Time" ? ["date"] : []);
}

export function stripPng(input: Uint8Array): StripResult {
  const signed =
    input.length > 8 && SIGNATURE.every((byte, at) => input[at] === byte);
  if (!signed) {
    throw new Error("This is not a PNG.");
  }

  const keep: Array<[number, number]> = [[0, 8]];
  let at = 8;
  let removed = 0;
  const kinds = new Set<MetadataKind>();

  while (at + 8 <= input.length) {
    const length =
      (input[at] << 24) |
      (input[at + 1] << 16) |
      (input[at + 2] << 8) |
      input[at + 3];
    const name = String.fromCharCode(...input.subarray(at + 4, at + 8));
    const end = at + 12 + length;

    // A length that runs past the end means the file is damaged. Give it back
    // untouched rather than write half of it.
    if (length < 0 || end > input.length) {
      return untouched(input);
    }

    if (DROPPED.has(name)) {
      removed += end - at;
      addKinds(kinds, readChunkKinds(name, input.subarray(at + 8, end - 4)));
    } else {
      keep.push([at, end]);
    }

    at = end;
    if (name === "IEND") {
      break;
    }
  }

  let size = 0;
  for (const [from, to] of keep) {
    size += to - from;
  }
  const bytes = new Uint8Array(size);
  let written = 0;
  for (const [from, to] of keep) {
    bytes.set(input.subarray(from, to), written);
    written += to - from;
  }

  return { bytes, removed, kinds };
}
