import { describe, expect, it } from "vitest";
import { readXmpKinds } from "./xmp";

const kinds = (text: string) => [
  ...readXmpKinds(new TextEncoder().encode(text)),
];

describe("readXmpKinds", () => {
  it.each([
    ["exif:GPSLatitude", "place"],
    ["photoshop:City", "place"],
    ["tiff:Model", "camera"],
    ["aux:SerialNumber", "camera"],
    ["xmp:CreateDate", "date"],
    ["photoshop:DateCreated", "date"],
    ["xmp:CreatorTool", "software"],
  ])("reads %s as the %s, in both ways to write it", (name, kind) => {
    expect(kinds(`<rdf:Description ${name}="abc"/>`)).toEqual([kind]);
    expect(kinds(`<${name}>abc</${name}>`)).toEqual([kind]);
  });

  it("finds nothing in a property that is empty", () => {
    expect(kinds('<rdf:Description tiff:Make=""/>')).toEqual([]);
    expect(kinds("<tiff:Make></tiff:Make>\n<tiff:Make/>")).toEqual([]);
  });

  it("finds nothing in the name of a namespace or in plain text", () => {
    expect(
      kinds('<x xmlns:exif="http://ns.adobe.com/exif/1.0/">tiff:Make</x>'),
    ).toEqual([]);
  });

  it("does not take a longer name for a shorter one", () => {
    expect(kinds('<x tiff:MakeUp="abc" my-tiff:Make="abc"/>')).toEqual([]);
  });
});
