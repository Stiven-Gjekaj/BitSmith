import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exifBlock } from "../../../tests/support/exif";
import { withOrientation } from "../../../tests/support/orientation";
import { readExifKinds, readJpegOrientation } from "./exif";

const plain = new Uint8Array(readFileSync("tests/fixtures/gradient.jpg"));
const png = new Uint8Array(readFileSync("tests/fixtures/gradient.png"));

describe("readJpegOrientation", () => {
  it("reads a tag written least significant byte first", () => {
    expect(readJpegOrientation(withOrientation(6))).toBe(6);
  });

  it("reads a tag written the other way round", () => {
    expect(readJpegOrientation(withOrientation(6, false))).toBe(6);
  });

  it("reads every value the format defines", () => {
    for (const value of [1, 2, 3, 4, 5, 6, 7, 8]) {
      expect(readJpegOrientation(withOrientation(value))).toBe(value);
    }
  });

  /**
   * No tag is the common answer and is not a fault. A screenshot or a drawing
   * carries none and is already the right way up.
   */
  it("says nothing for a JPEG that carries no tag", () => {
    expect(readJpegOrientation(plain)).toBeNull();
  });

  it("says nothing for a file that is not a JPEG", () => {
    expect(readJpegOrientation(png)).toBeNull();
  });

  /**
   * APP1 carries two different things. XMP uses the same marker and starts
   * with a web address, and reading it as a TIFF would give nonsense.
   */
  it("ignores an APP1 that is XMP rather than Exif", () => {
    const xmp = withOrientation(6, true, "http://ns.adobe.com/xap/1.0/\0");
    expect(readJpegOrientation(xmp)).toBeNull();
  });

  it("says nothing for a value outside the eight", () => {
    expect(readJpegOrientation(withOrientation(9))).toBeNull();
    expect(readJpegOrientation(withOrientation(0))).toBeNull();
  });

  it("says nothing rather than reading past a damaged block", () => {
    const broken = withOrientation(6);
    // Point the first directory far beyond the end of the segment.
    const tiffAt = 2 + 4 + 6;
    new DataView(broken.buffer).setUint32(tiffAt + 4, 0x7000, true);
    expect(readJpegOrientation(broken)).toBeNull();
  });

  it("does not look for the tag after the picture data starts", () => {
    // A file whose scan begins immediately has nowhere legal to keep a tag.
    const truncated = new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]);
    expect(readJpegOrientation(truncated)).toBeNull();
  });
});

describe("readExifKinds", () => {
  const kinds = (...args: Parameters<typeof exifBlock>) => [
    ...readExifKinds(exifBlock(...args)),
  ];

  it.each([
    ["the latitude", 0x0002],
    ["the longitude", 0x0004],
    ["the altitude", 0x0006],
    ["the name of the area", 0x001c],
  ])("finds the place from %s", (_name, tag) => {
    expect(kinds({ place: [tag] })).toEqual(["place"]);
  });

  it.each([
    ["the make", { first: [0x010f] }],
    ["the model", { first: [0x0110] }],
    ["the serial number of the body", { photo: [0xa431] }],
    ["the lens model", { photo: [0xa434] }],
  ])("finds the camera from %s", (_name, tags) => {
    expect(kinds(tags)).toEqual(["camera"]);
  });

  it.each([
    ["the last change", { first: [0x0132] }],
    ["the moment of the photograph", { photo: [0x9003] }],
    ["the moment of the scan", { photo: [0x9004] }],
    ["the satellite clock", { place: [0x001d] }],
  ])("finds the date from %s", (_name, tags) => {
    expect(kinds(tags)).toEqual(["date"]);
  });

  it("finds the software", () => {
    expect(kinds({ first: [0x0131] })).toEqual(["software"]);
  });

  it("finds every kind, in either byte order", () => {
    const tags = { first: [0x010f, 0x0131], photo: [0x9003], place: [0x0002] };
    for (const little of [true, false]) {
      expect(kinds(tags, little).sort()).toEqual([
        "camera",
        "date",
        "place",
        "software",
      ]);
    }
  });

  /**
   * Some cameras write a GPS directory that holds only the version of the
   * format. No location was in the file, so nobody must read that one was.
   */
  it("does not find a place in a GPS directory that holds no location", () => {
    expect(kinds({ place: [0x0000] })).toEqual([]);
    expect(kinds({ place: [] })).toEqual([]);
  });

  /** The number 2 is the latitude in one directory and nothing in another. */
  it("does not mix up the directories", () => {
    expect(kinds({ first: [0x0002, 0x9003], photo: [0x010f] })).toEqual([]);
  });

  it("finds nothing in a tag that says nothing about a person", () => {
    expect(kinds({ first: [0x0112] })).toEqual([]);
  });

  /** Some programs keep the JPEG name in front of the block in a WebP. */
  it("reads a block that still carries the Exif name", () => {
    const block = exifBlock({ first: [0x010f] });
    const named = new Uint8Array([...Buffer.from("Exif\0\0"), ...block]);
    expect([...readExifKinds(named)]).toEqual(["camera"]);
  });

  it("finds nothing rather than reading past a damaged block", () => {
    const block = exifBlock({ first: [0x010f], place: [0x0002] });
    for (let length = 0; length < block.length; length += 1) {
      expect(() => readExifKinds(block.subarray(0, length))).not.toThrow();
    }
    // The pointer to the GPS directory is the second entry. Point it away.
    new DataView(block.buffer).setUint32(10 + 12 + 8, 0xfffffff0, true);
    expect([...readExifKinds(block)]).toEqual(["camera"]);
  });
});
