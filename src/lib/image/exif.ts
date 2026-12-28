/**
 * Finds the one EXIF field that changes what a picture looks like, and names
 * the kinds of private information that sit beside it.
 *
 * A camera that is held sideways does not usually turn the pixels. It writes
 * them the way the sensor read them and records the rotation in a tag, and
 * every viewer turns the picture as it draws it. So the file and the
 * photograph disagree on purpose, and a program that reads the pixels and
 * ignores the tag gets a picture lying on its side.
 *
 * The orientation is the only value read here. Everything else in an EXIF
 * block is information about the picture; this is the only part that is
 * instructions for drawing it. For the rest, only the presence of a tag is
 * read, so that the metadata remover can say what it took out.
 */

/** The orientation tag, in the range the format defines. */
export type Orientation = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8;

const TAG_ORIENTATION = 0x0112;

/** The kinds of information that a visitor worries about. */
export type MetadataKind = "place" | "camera" | "date" | "software";

const TAG_PHOTO_DIRECTORY = 0x8769;
const TAG_PLACE_DIRECTORY = 0x8825;

/**
 * The tags that prove each kind, one table for each directory.
 *
 * The directories need separate tables because the numbers are not unique:
 * 2 is the latitude in the GPS directory only.
 *
 * The GPS version, tag 0, is absent on purpose. Some cameras write a GPS
 * directory with nothing else in it, and such a file never held a location.
 */
const FIRST_KINDS: Record<number, MetadataKind> = {
  271: "camera", // Make
  272: "camera", // Model
  305: "software", // Software
  306: "date", // DateTime
};
const PHOTO_KINDS: Record<number, MetadataKind> = {
  36867: "date", // DateTimeOriginal
  36868: "date", // DateTimeDigitized
  42033: "camera", // BodySerialNumber
  42034: "camera", // LensSpecification
  42035: "camera", // LensMake
  42036: "camera", // LensModel
  42037: "camera", // LensSerialNumber
};
const PLACE_KINDS: Record<number, MetadataKind> = {
  2: "place", // GPSLatitude
  4: "place", // GPSLongitude
  6: "place", // GPSAltitude
  20: "place", // GPSDestLatitude
  22: "place", // GPSDestLongitude
  28: "place", // GPSAreaInformation
  29: "date", // GPSDateStamp
};

/**
 * Reads the orientation from a JPEG, or null when there is not one.
 *
 * Null is the common answer and is not a fault. A screenshot, a drawing, and
 * anything a program wrote rather than a camera all carry no tag, and they
 * are all already the right way up.
 */
export function readJpegOrientation(bytes: Uint8Array): Orientation | null {
  const app1 = findExifSegment(bytes);
  if (!app1) {
    return null;
  }
  return readOrientationFromTiff(bytes, app1.start, app1.end);
}

/** Walks the segments to the Exif block, stopping where the picture begins. */
function findExifSegment(
  bytes: Uint8Array,
): { start: number; end: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return null;
  }

  let at = 2;
  while (at + 4 <= bytes.length) {
    if (bytes[at] !== 0xff) {
      return null;
    }
    let markerAt = at + 1;
    while (markerAt < bytes.length && bytes[markerAt] === 0xff) {
      markerAt += 1;
    }
    const marker = bytes[markerAt];

    // Start of scan, or end of image. The tag cannot be after this.
    if (marker === 0xda || marker === 0xd9) {
      return null;
    }
    if (
      marker === 0xd8 ||
      marker === 0x01 ||
      (marker >= 0xd0 && marker <= 0xd7)
    ) {
      at = markerAt + 1;
      continue;
    }

    if (markerAt + 2 >= bytes.length) {
      return null;
    }
    const length = (bytes[markerAt + 1] << 8) | bytes[markerAt + 2];
    const end = markerAt + 1 + length;
    if (length < 2 || end > bytes.length) {
      return null;
    }

    if (marker === 0xe1) {
      const head = markerAt + 3;
      const named =
        bytes[head] === 0x45 && // E
        bytes[head + 1] === 0x78 && // x
        bytes[head + 2] === 0x69 && // i
        bytes[head + 3] === 0x66 && // f
        bytes[head + 4] === 0x00;
      // APP1 also carries XMP, which is a different thing that starts with a
      // web address. Only the block that names itself Exif is read.
      if (named) {
        return { start: head + 6, end };
      }
    }

    at = end;
  }
  return null;
}

/** Where a TIFF block sits, and which way round its numbers are. */
interface Tiff {
  view: DataView;
  base: number;
  end: number;
  little: boolean;
}

/**
 * Checks the header of a TIFF block, or gives null when there is not one.
 *
 * Offsets inside a TIFF are counted from the start of its own header rather
 * than from the start of the file, which is why `base` is carried through
 * instead of using absolute positions.
 */
function openTiff(bytes: Uint8Array, base: number, end: number): Tiff | null {
  if (base + 8 > end) {
    return null;
  }

  // "II" is least significant byte first, "MM" is the other way. Both are
  // used in the wild: phones tend to write one and cameras the other.
  const little = bytes[base] === 0x49 && bytes[base + 1] === 0x49;
  const big = bytes[base] === 0x4d && bytes[base + 1] === 0x4d;
  if (!little && !big) {
    return null;
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint16(base + 2, little) !== 42) {
    return null;
  }
  return { view, base, end, little };
}

/**
 * Walks one directory, giving each tag and the position of its value.
 *
 * `pointer` is the position of the four bytes that say where the directory
 * is. The walk stops at the end of the block, whatever the directory claims.
 */
function* entriesOf(
  tiff: Tiff,
  pointer: number,
): Generator<{ tag: number; valueAt: number }> {
  const { view, base, end, little } = tiff;
  const directory = base + view.getUint32(pointer, little);
  if (directory + 2 > end) {
    return;
  }
  const count = view.getUint16(directory, little);
  for (let index = 0; index < count; index += 1) {
    const entry = directory + 2 + index * 12;
    if (entry + 12 > end) {
      return;
    }
    yield { tag: view.getUint16(entry, little), valueAt: entry + 8 };
  }
}

/** Reads the orientation out of the TIFF block inside an Exif segment. */
function readOrientationFromTiff(
  bytes: Uint8Array,
  base: number,
  end: number,
): Orientation | null {
  const tiff = openTiff(bytes, base, end);
  if (!tiff) {
    return null;
  }
  for (const { tag, valueAt } of entriesOf(tiff, base + 4)) {
    if (tag === TAG_ORIENTATION) {
      // A SHORT sits in the first two bytes of the value field, and the other
      // two are padding rather than part of the number.
      const value = tiff.view.getUint16(valueAt, tiff.little);
      return value >= 1 && value <= 8 ? (value as Orientation) : null;
    }
  }
  return null;
}

/**
 * Names the kinds of information that an Exif block holds.
 *
 * The block is the TIFF part. A PNG and a WebP hold it bare, a JPEG puts the
 * name "Exif" in front of it, and some programs keep that name in a WebP too,
 * so the name is stepped over when it is there.
 */
export function readExifKinds(block: Uint8Array): Set<MetadataKind> {
  const found = new Set<MetadataKind>();
  const named = String.fromCharCode(...block.subarray(0, 6)) === "Exif\0\0";
  const base = named ? 6 : 0;
  const tiff = openTiff(block, base, block.length);
  if (!tiff) {
    return found;
  }

  const collect = (pointer: number, kinds: Record<number, MetadataKind>) => {
    for (const { tag } of entriesOf(tiff, pointer)) {
      if (kinds[tag]) {
        found.add(kinds[tag]);
      }
    }
  };

  collect(base + 4, FIRST_KINDS);
  for (const { tag, valueAt } of entriesOf(tiff, base + 4)) {
    if (tag === TAG_PHOTO_DIRECTORY) {
      collect(valueAt, PHOTO_KINDS);
    } else if (tag === TAG_PLACE_DIRECTORY) {
      collect(valueAt, PLACE_KINDS);
    }
  }
  return found;
}

/**
 * Builds the smallest Exif segment that can carry an orientation.
 *
 * This exists so that the metadata remover can throw an Exif block away and
 * still keep the picture the right way up. Everything private goes with the
 * old block: the place, the time, the camera, its serial number. What is
 * written back is a single instruction for drawing the picture, and nothing
 * about the person who took it.
 *
 * 36 bytes, whatever the block it replaces held.
 */
export function buildOrientationSegment(value: Orientation): Uint8Array {
  const tiff = new Uint8Array(26);
  const view = new DataView(tiff.buffer);
  // Least significant byte first, then the magic 42 the format asks for.
  tiff[0] = 0x49;
  tiff[1] = 0x49;
  view.setUint16(2, 42, true);
  // The one directory sits straight after this 8 byte header.
  view.setUint32(4, 8, true);
  view.setUint16(8, 1, true);
  view.setUint16(10, TAG_ORIENTATION, true);
  // Type 3 is SHORT, and there is one of them.
  view.setUint16(12, 3, true);
  view.setUint32(14, 1, true);
  view.setUint16(18, value, true);
  // No directory follows this one.
  view.setUint32(22, 0, true);

  const name = new TextEncoder().encode("Exif\0\0");
  const payload = new Uint8Array(name.length + tiff.length);
  payload.set(name, 0);
  payload.set(tiff, name.length);

  const segment = new Uint8Array(payload.length + 4);
  segment[0] = 0xff;
  segment[1] = 0xe1;
  // The length counts itself but not the two marker bytes.
  segment[2] = (payload.length + 2) >> 8;
  segment[3] = (payload.length + 2) & 0xff;
  segment.set(payload, 4);
  return segment;
}
