import { readFileSync } from "node:fs";
import { PDFDocument, rgb } from "pdf-lib";
import { expect, test } from "@playwright/test";
import { resultBytes, runAndWait, sniff, toolReady } from "./helpers";

test.beforeEach(async ({ page }) => {
  await page.goto("./pdf-to-image/");
});

test("will not run without a document", async ({ page }) => {
  await expect(
    page.getByRole("button", { name: /Turn the pages into pictures/ }),
  ).toBeDisabled();
});

test("gives one picture for each page, numbered in order", async ({ page }) => {
  test.setTimeout(120_000);
  await give(page, await madeOf(3));

  await runAndWait(page, /Turn the pages into pictures/);

  const links = page.locator("a[download]");
  await expect(links).toHaveCount(3);
  await expect(links.nth(0)).toHaveAttribute("download", "report-page-1.png");
  await expect(links.nth(2)).toHaveAttribute("download", "report-page-3.png");
  expect(sniff(await resultBytes(page))).toBe("png");
});


test("converts only the pages in the requested range", async ({ page }) => {
  test.setTimeout(120_000);
  await give(page, await madeOf(6));

  await page.getByLabel("Pages").fill("2-4");

  await runAndWait(page, /Turn the pages into pictures/);

  const links = page.locator("a[download]");

  await expect(links).toHaveCount(3);
  await expect(links.nth(0)).toHaveAttribute(
    "download",
    "report-page-2.png",
  );
  await expect(links.nth(1)).toHaveAttribute(
    "download",
    "report-page-3.png",
  );
  await expect(links.nth(2)).toHaveAttribute(
    "download",
    "report-page-4.png",
  );
});

/**
 * Proves that a page of text really arrives as a page of text.
 *
 * A rasteriser that produced a blank white picture would pass every other
 * test here: the file count, the names, and the format would all be right,
 * and nothing on the page would look wrong. Counting the dark pixels is the
 * only assertion a blank page cannot pass.
 *
 * This does not prove that the copied font folder is necessary. pdfjs takes
 * Helvetica from the computer of the visitor, so this page is readable with
 * the folder and without it. The tests for other fonts are further down.
 */
test("really draws the text on the page", async ({ page }) => {
  test.setTimeout(120_000);
  await give(page, withUnembeddedFont());

  await runAndWait(page, /Turn the pages into pictures/);

  const bytes = await resultBytes(page);
  const dark = await countDarkPixels(page, bytes);
  // A page of large black text covers a good deal more than a handful of
  // pixels. A blank page covers none.
  expect(dark).toBeGreaterThan(500);
});

/**
 * Proves that a font inside the document is the font that draws its text.
 *
 * Counting dark pixels alone does not prove it. A glyph that is missing draws
 * as an empty box, and a box has dark pixels too. But every box is the same,
 * so a row of M and a row of I then give the same count. With the real font
 * an M holds far more ink than an I.
 */
test("draws the letters of a font that the document carries", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const ink: number[] = [];
  for (const text of ["IIIII", "MMMMM"]) {
    await page.goto("./pdf-to-image/");
    await give(page, withEmbeddedFont(text));
    await runAndWait(page, /Turn the pages into pictures/);
    ink.push(await countDarkPixels(page, await resultBytes(page)));
  }
  expect(ink[0]).toBeGreaterThan(500);
  expect(ink[1]).toBeGreaterThan(ink[0] * 1.5);
});

/**
 * The text that needs the copied character maps.
 *
 * Each document names a font for Japanese, Chinese or Korean and does not
 * carry it. The bytes of the text are numbers in an old encoding, and only a
 * character map says which letter a number means. Without the maps the page
 * comes out white, and nothing reports an error.
 */
for (const [language, font, ordering, encoding, text] of [
  ["Japanese", "HeiseiMin-W3", "Japan1", "90ms-RKSJ-H", "93FA967B8CEA"],
  ["Chinese", "STSong-Light", "GB1", "GBK-EUC-H", "D6D0CEC4"],
  ["Korean", "HYSMyeongJo-Medium", "Korea1", "KSCms-UHC-H", "C7D1B1DB"],
]) {
  test(`draws ${language} text in a font that is not embedded`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await give(page, withCharacterMap(font, ordering, encoding, text));

    await runAndWait(page, /Turn the pages into pictures/);

    const dark = await countDarkPixels(page, await resultBytes(page));
    expect(dark).toBeGreaterThan(500);
  });
}

/**
 * pdfjs asks the site for the Symbol font, and takes most others from the
 * computer of the visitor. A computer that has a Symbol font hides a missing
 * file, so this test looks at the request and not at the picture.
 */
test("gets the Symbol font from this site", async ({ page }) => {
  test.setTimeout(120_000);
  const asked = page.waitForResponse(
    /standard_fonts\/FoxitSymbol\.pfb$/,
    { timeout: 30_000 },
  );
  await give(page, withUnembeddedFont("Symbol"));

  await runAndWait(page, /Turn the pages into pictures/);

  expect((await asked).status()).toBe(200);
});

/**
 * The objects that pdfjs draws on a second canvas first.
 *
 * pdfjs makes that canvas through `document`, and a worker has none, so each
 * of these stopped the tool. Each test reads colours at fixed places. A page
 * that only arrives without an error does not pass.
 */
test("draws a transparency group as one object", async ({ page }) => {
  test.setTimeout(120_000);
  // Two black squares overlap inside a group that is half transparent. The
  // group is one object, so the overlap is as grey as the rest. Without the
  // group, the overlap is darker.
  const squares = "0 g 0 0 200 200 re f 100 0 200 200 re f";
  await give(
    page,
    pageOf("/G gs /X Do", "/ExtGState<</G<</ca 0.5>>>>/XObject<</X 5 0 R>>", [
      streamOf(
        "/Type/XObject/Subtype/Form/BBox[0 0 300 200]/Resources<<>>" +
          "/Group<</S/Transparency/I true>>",
        squares,
      ),
    ]),
  );

  await runAndWait(page, /Turn the pages into pictures/);

  const [alone, overlap] = await coloursAt(page, await resultBytes(page), [
    [0.1, 0.5],
    [0.5, 0.5],
  ]);
  expect(alone[0]).toBeGreaterThan(120);
  expect(alone[0]).toBeLessThan(135);
  expect(overlap).toEqual(alone);
});

test("draws a tiling pattern", async ({ page }) => {
  test.setTimeout(120_000);
  // Each cell is 100 points wide, and only its left half is red.
  await give(
    page,
    pageOf(
      "/Pattern cs /P scn 0 0 300 200 re f",
      "/Pattern<</P 5 0 R>>",
      [
        streamOf(
          "/Type/Pattern/PatternType 1/PaintType 1/TilingType 1" +
            "/BBox[0 0 100 100]/XStep 100/YStep 100/Resources<<>>",
          "1 0 0 rg 0 0 50 100 re f",
        ),
      ],
    ),
  );

  await runAndWait(page, /Turn the pages into pictures/);

  const colours = await coloursAt(page, await resultBytes(page), [
    [25 / 300, 0.25],
    [75 / 300, 0.25],
    [225 / 300, 0.75],
    [275 / 300, 0.75],
  ]);
  expect(colours).toEqual([RED, WHITE, RED, WHITE]);
});

test("hides what a soft mask hides", async ({ page }) => {
  test.setTimeout(120_000);
  // The mask is white on the left half only, so only that half shows.
  await give(
    page,
    pageOf(
      "/G gs 1 0 0 rg 0 0 300 200 re f",
      "/ExtGState<</G<</SMask<</S/Luminosity/G 5 0 R>>>>>>",
      [
        streamOf(
          "/Type/XObject/Subtype/Form/BBox[0 0 300 200]/Resources<<>>" +
            "/Group<</S/Transparency/CS/DeviceGray>>",
          "1 g 0 0 150 200 re f",
        ),
      ],
    ),
  );

  await runAndWait(page, /Turn the pages into pictures/);

  const colours = await coloursAt(page, await resultBytes(page), [
    [0.25, 0.5],
    [0.75, 0.5],
  ]);
  expect(colours).toEqual([RED, WHITE]);
});

/**
 * The two image formats that pdfjs reads with WebAssembly files of this site.
 *
 * Without the files the image is left out of the page, and nothing reports an
 * error. Scanners write both formats, so then the full page is white.
 */
test("draws a JPEG 2000 image", async ({ page }) => {
  test.setTimeout(120_000);
  // The picture that scripts/make-fixtures.mjs describes: red grows to the
  // right, green grows to the bottom, and blue stays at 128.
  const image = readFileSync("tests/fixtures/gradient.jp2");
  expect(image.subarray(4, 8).toString("latin1")).toBe("jP  ");
  await give(
    page,
    withImage(
      "/Width 64/Height 48/ColorSpace/DeviceRGB/BitsPerComponent 8" +
        "/Filter/JPXDecode",
      image,
    ),
  );

  await runAndWait(page, /Turn the pages into pictures/);

  const [topLeft, topRight, bottomLeft] = await coloursAt(
    page,
    await resultBytes(page),
    [
      [0.02, 0.02],
      [0.98, 0.02],
      [0.02, 0.98],
    ],
  );
  expectNear(topLeft, [0, 0, 128]);
  expectNear(topRight, [255, 0, 128]);
  expectNear(bottomLeft, [0, 255, 128]);
});

test("draws a JBIG2 image", async ({ page }) => {
  test.setTimeout(120_000);
  await give(
    page,
    withImage(
      "/Width 64/Height 56/ColorSpace/DeviceGray/BitsPerComponent 1" +
        "/Filter/JBIG2Decode",
      halfBlackJbig2(),
    ),
  );

  await runAndWait(page, /Turn the pages into pictures/);

  const colours = await coloursAt(page, await resultBytes(page), [
    [0.25, 0.5],
    [0.75, 0.5],
  ]);
  expect(colours).toEqual([[0, 0, 0], WHITE]);
});

test("refuses something that is not a PDF", async ({ page }) => {
  await toolReady(page);
  await page.setInputFiles('input[type="file"]', {
    name: "notes.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("this is not a document"),
  });
  await page.getByRole("button", { name: /Turn the pages/ }).click();
  await expect(page.getByText(/is not a PDF/)).toBeVisible();
});

async function give(page: import("@playwright/test").Page, bytes: Uint8Array) {
  await toolReady(page);
  await page.setInputFiles('input[type="file"]', {
    name: "report.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from(bytes),
  });
}

/** A document of the given length, each page carrying a drawn shape. */
async function madeOf(pages: number): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  for (let at = 0; at < pages; at += 1) {
    const page = pdf.addPage([300, 400]);
    page.drawRectangle({
      x: 40,
      y: 40,
      width: 220,
      height: 320,
      color: rgb(0.1, 0.1, 0.1),
    });
  }
  return pdf.save();
}

/**
 * A document that names a standard font and does not embed it.
 *
 * Written by hand, and it has to be. pdf-lib embeds Helvetica when asked for
 * it, despite the name, so a document built with pdf-lib carries its own font
 * and never asks pdfjs for one. The first version of this test used pdf-lib
 * and passed with the font folder pointed at a directory that does not exist,
 * which is precisely the failure it was written to catch.
 *
 * Naming the font without embedding it is what a word processor does. pdfjs
 * asks this site for Symbol, and asks the computer of the visitor for
 * Helvetica.
 */
function withUnembeddedFont(name = "Helvetica"): Uint8Array {
  return documentOf("(HELLO)", [
    `<</Type/Font/Subtype/Type1/BaseFont/${name}>>`,
  ]);
}

/** A document that carries a whole TrueType font. */
function withEmbeddedFont(text: string): Uint8Array {
  const font = readFileSync(
    "node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf",
  ).toString("latin1");
  const widths = Array(26).fill(850).join(" ");
  return documentOf(`(${text})`, [
    "<</Type/Font/Subtype/TrueType/BaseFont/ABCDEF+Carried" +
      `/FirstChar 65/LastChar 90/Widths[${widths}]` +
      "/Encoding/WinAnsiEncoding/FontDescriptor 6 0 R>>",
    "<</Type/FontDescriptor/FontName/ABCDEF+Carried/Flags 32" +
      "/FontBBox[0 -200 1000 900]/ItalicAngle 0/Ascent 900/Descent -200" +
      "/CapHeight 700/StemV 80/FontFile2 7 0 R>>",
    `<</Length ${font.length}/Length1 ${font.length}>>` +
      `stream\n${font}\nendstream`,
  ]);
}

/** A document whose text means nothing without a named character map. */
function withCharacterMap(
  font: string,
  ordering: string,
  encoding: string,
  text: string,
): Uint8Array {
  return documentOf(`<${text}>`, [
    `<</Type/Font/Subtype/Type0/BaseFont/${font}/Encoding/${encoding}` +
      "/DescendantFonts[6 0 R]>>",
    `<</Type/Font/Subtype/CIDFontType0/BaseFont/${font}/DW 1000` +
      `/CIDSystemInfo<</Registry(Adobe)/Ordering(${ordering})/Supplement 2>>` +
      "/FontDescriptor 7 0 R>>",
    `<</Type/FontDescriptor/FontName/${font}/Flags 6` +
      "/FontBBox[0 -120 1000 880]/ItalicAngle 0/Ascent 880/Descent -120" +
      "/CapHeight 700/StemV 80>>",
  ]);
}

/** One page that shows a text in the first of the font objects given. */
function documentOf(text: string, fontObjects: string[]): Uint8Array {
  return pageOf(
    `BT /F1 48 Tf 20 90 Td ${text} Tj ET`,
    "/Font<</F1 5 0 R>>",
    fontObjects,
  );
}

/** One object that holds a stream, with the length worked out. */
function streamOf(entries: string, body: string): string {
  return `<<${entries}/Length ${body.length}>>stream\n${body}\nendstream`;
}

/**
 * One page of 300 by 200 points, written by hand.
 *
 * The first extra object is number 5, and the resources can point at it.
 */
function pageOf(
  content: string,
  resources: string,
  extraObjects: string[],
): Uint8Array {
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]" +
      `/Resources<<${resources}>>/Contents 4 0 R>>`,
    streamOf("", content),
    ...extraObjects,
  ];

  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj${body}endobj\n`;
  });

  const startxref = pdf.length;
  // Every entry in the table is exactly twenty bytes, which is what lets a
  // reader jump straight to the one it wants.
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) {
    pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  }
  pdf += `trailer<</Size ${objects.length + 1}/Root 1 0 R>>\n`;
  pdf += `startxref\n${startxref}\n%%EOF\n`;

  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

/** A page that one image fills. */
function withImage(entries: string, image: Uint8Array): Uint8Array {
  return pageOf("300 0 0 200 0 0 cm /I Do", "/XObject<</I 5 0 R>>", [
    streamOf(
      `/Type/XObject/Subtype/Image${entries}`,
      Buffer.from(image).toString("latin1"),
    ),
  ]);
}

/**
 * A JBIG2 image of 64 by 56 pixels, with the left half black.
 *
 * No tool in this project writes JBIG2, so the bits are written here. They
 * are the codes of a fax machine, which JBIG2 can hold as they are.
 */
function halfBlackJbig2(): Uint8Array {
  // No white, then 32 black pixels, then white to the end of the row.
  const firstRow = "001" + "00110101" + "000001101010" + "1";
  // Each row after it says three times that nothing changed.
  const bits = firstRow + "111".repeat(55) + "000000000001".repeat(2);
  const rows = (bits.match(/.{1,8}/g) ?? []).map((byte) =>
    Number.parseInt(byte.padEnd(8, "0"), 2),
  );
  const uint32 = (value: number) => [0, 0, value >> 8, value & 255];
  const segment = (index: number, type: number, data: number[]) => [
    ...uint32(index),
    type,
    0,
    1,
    ...uint32(data.length),
    ...data,
  ];
  const size = [...uint32(64), ...uint32(56)];
  const zeros = [...uint32(0), ...uint32(0)];
  return new Uint8Array([
    // The page, and then one area that covers it.
    ...segment(0, 48, [...size, ...zeros, 0, 0, 0]),
    ...segment(1, 38, [...size, ...zeros, 0, 1, ...rows]),
  ]);
}

type Colour = [number, number, number];

const RED: Colour = [255, 0, 0];
const WHITE: Colour = [255, 255, 255];

/**
 * Reads colours out of a PNG. Each place is a part of the width and a part of
 * the height, so a test does not depend on the size of the picture.
 */
async function coloursAt(
  page: import("@playwright/test").Page,
  bytes: Uint8Array,
  places: [number, number][],
): Promise<Colour[]> {
  return page.evaluate(
    async ({ data, places }) => {
      const blob = new Blob([new Uint8Array(data)], { type: "image/png" });
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("no drawing surface");
      context.drawImage(bitmap, 0, 0);
      return places.map(([x, y]) => {
        const [red, green, blue] = context.getImageData(
          Math.floor(x * bitmap.width),
          Math.floor(y * bitmap.height),
          1,
          1,
        ).data;
        return [red, green, blue] as [number, number, number];
      });
    },
    { data: Array.from(bytes), places },
  );
}

/** JPEG 2000 can lose detail, so its colours are near and not equal. */
function expectNear(actual: Colour, wanted: Colour): void {
  actual.forEach((value, at) => {
    expect(Math.abs(value - wanted[at])).toBeLessThan(20);
  });
}

/** Counts how many pixels are dark, by decoding the PNG in the browser. */
async function countDarkPixels(
  page: import("@playwright/test").Page,
  bytes: Uint8Array,
): Promise<number> {
  return page.evaluate(async (data) => {
    const blob = new Blob([new Uint8Array(data)], { type: "image/png" });
    const bitmap = await createImageBitmap(blob);
    const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
    const context = canvas.getContext("2d");
    if (!context) return 0;
    context.drawImage(bitmap, 0, 0);
    const pixels = context.getImageData(0, 0, bitmap.width, bitmap.height).data;
    let dark = 0;
    for (let at = 0; at < pixels.length; at += 4) {
      if (pixels[at] < 100 && pixels[at + 1] < 100 && pixels[at + 2] < 100) {
        dark += 1;
      }
    }
    return dark;
  }, Array.from(bytes));
}
