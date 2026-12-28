import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { exifBlock } from "../../../tests/support/exif";
import { decode, encode } from "../../lib/image/codecs";
import { describeRemoval, run } from "./engine";

const png = new Uint8Array(readFileSync("tests/fixtures/gradient.png"));
const jpg = new Uint8Array(readFileSync("tests/fixtures/gradient.jpg"));
const heic = new Uint8Array(readFileSync("tests/fixtures/gradient.heic"));

const file = (name: string, bytes: Uint8Array) => ({
  name,
  bytes,
  type: "application/octet-stream",
});

describe("the strip metadata engine", () => {
  it("refuses an empty list", async () => {
    await expect(run([], {}, () => {})).rejects.toThrow(/Choose a picture/);
  });

  it("sends a JPEG and a PNG to the right stripper", async () => {
    const results = await run(
      [file("a.jpg", jpg), file("b.png", png)],
      {},
      () => {},
    );
    expect(results.map((result) => result.type)).toEqual([
      "image/jpeg",
      "image/png",
    ]);
  });

  it("keeps the name it was given", async () => {
    const [result] = await run([file("holiday.jpg", jpg)], {}, () => {});
    expect(result.name).toBe("holiday.jpg");
  });

  /**
   * The formats that are refused, and the message that says so.
   *
   * Silence would be worse than a refusal here. A visitor who handed this a
   * HEIC and got the file back unchanged would reasonably believe the
   * metadata had gone.
   */
  it("says plainly that it will not do a HEIC", async () => {
    await expect(run([file("IMG.heic", heic)], {}, () => {})).rejects.toThrow(
      /HEIC.*JPEG, PNG and WebP/s,
    );
  });

  it("does a WebP now, which it used to refuse", async () => {
    const webp = await encode(await decode(png), "webp", 80);
    const [result] = await run([file("a.webp", webp)], {}, () => {});
    expect(result.type).toBe("image/webp");
    expect(result.name).toBe("a.webp");
  });

  it("refuses something that is not a picture at all", async () => {
    const notAPicture = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    await expect(
      run([file("x.bin", notAPicture)], {}, () => {}),
    ).rejects.toThrow(/not a picture/);
  });

  /**
   * The note is the only way a visitor can tell an untouched file from a
   * cleaned one, because both come back looking the same and the size alone
   * cannot say which happened.
   */
  it("says when a file carried no metadata", async () => {
    const [result] = await run([file("clean.png", png)], {}, () => {});
    expect(result.note).toMatch(/carried no metadata/);
  });

  it("says how much it removed when it removed something", async () => {
    const marked = new Uint8Array(jpg.length + 24);
    const body = new TextEncoder().encode("Exif\0\0GPS 51.5074N");
    marked.set(jpg.subarray(0, 2), 0);
    marked[2] = 0xff;
    marked[3] = 0xe1;
    marked[4] = 0;
    marked[5] = body.length + 2;
    marked.set(body, 6);
    marked.set(jpg.subarray(2), 6 + body.length);

    const [result] = await run(
      [
        file(
          "holiday.jpg",
          marked.subarray(0, 6 + body.length + jpg.length - 2),
        ),
      ],
      {},
      () => {},
    );
    expect(result.note).toMatch(/Removed \d+ bytes/);
    expect(result.bytes.length).toBeLessThan(marked.length);
  });

  /**
   * A file with only a date must not tell the visitor that a location went.
   * The whole sentence is compared, so a kind too many also fails.
   */
  it("names what it removed, and nothing more", async () => {
    const block = exifBlock({ first: [0x0132] });
    const body = [...Buffer.from("Exif\0\0"), ...block];
    const dated = new Uint8Array([
      ...jpg.subarray(0, 2),
      ...[0xff, 0xe1, 0, body.length + 2],
      ...body,
      ...jpg.subarray(2),
    ]);
    const [result] = await run([file("dated.jpg", dated)], {}, () => {});
    expect(result.note).toBe("Removed the date. The picture is untouched.");
  });

  it("reports progress that ends at one", async () => {
    const seen: number[] = [];
    await run([file("a.jpg", jpg), file("b.png", png)], {}, (value) =>
      seen.push(value),
    );
    expect(seen[seen.length - 1]).toBe(1);
    expect([...seen].sort((a, b) => a - b)).toEqual(seen);
  });
});

describe("describeRemoval", () => {
  it.each([
    [["place"], "the place"],
    [["camera"], "the camera"],
    [["date"], "the date"],
    [["software"], "the name of the software"],
    [["date", "place"], "the place and the date"],
    [["date", "camera", "place"], "the place, the camera and the date"],
  ] as const)("names %s as %s", (kinds, words) => {
    expect(describeRemoval(4182, new Set(kinds))).toBe(
      `Removed ${words}. The picture is untouched.`,
    );
  });

  /** A comment can hold anything, so only its size is known. */
  it("gives the size when it cannot name what went", () => {
    expect(describeRemoval(4182, new Set())).toBe(
      "Removed 4182 bytes of metadata. The picture is untouched.",
    );
  });

  it("says that a file carried nothing", () => {
    expect(describeRemoval(0, new Set())).toBe(
      "This file carried no metadata. It is unchanged.",
    );
  });
});
