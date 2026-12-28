import type { MetadataKind } from "../../lib/image/exif";

/**
 * Names the kinds of information that an XMP packet holds.
 *
 * XMP is a second copy of much of the Exif block, and an editor often keeps
 * it when it drops the first. A location that is only here is still a
 * location, so a sentence that read the Exif alone would leave it out.
 *
 * XMP is XML, and this does not parse it. A worker has no XML parser, and the
 * only question is whether a property is present and not empty. These are the
 * prefixes that the XMP specification gives and that programs write.
 */
const PROPERTIES: Record<MetadataKind, string> = {
  place:
    "exif:GPS(?:Dest)?(?:Latitude|Longitude)|exif:GPSAltitude|" +
    "photoshop:(?:City|State|Country)|Iptc4xmpCore:Location",
  camera:
    "tiff:(?:Make|Model)|aux:(?:Lens|SerialNumber|LensSerialNumber)|" +
    "exifEX:(?:LensMake|LensModel|BodySerialNumber|LensSerialNumber)",
  date:
    "xmp:(?:CreateDate|ModifyDate|MetadataDate)|photoshop:DateCreated|" +
    "exif:(?:DateTimeOriginal|DateTimeDigitized)",
  software: "xmp:CreatorTool|tiff:Software",
};

/**
 * A property is an attribute with a value, or an element with a content.
 * The character in front must not be part of a longer name, and must not be
 * the slash of a closing element.
 */
const PATTERNS = Object.entries(PROPERTIES).map(
  ([kind, names]) =>
    [
      kind as MetadataKind,
      new RegExp(`[\\s<](?:${names})(?:\\s*=\\s*(?:"[^"]|'[^'])|>(?!</))`),
    ] as const,
);

export function readXmpKinds(packet: Uint8Array): Set<MetadataKind> {
  const text = new TextDecoder().decode(packet);
  return new Set(
    PATTERNS.filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind),
  );
}
