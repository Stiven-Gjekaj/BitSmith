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
 * What this does not prove is worth writing down, because it was written to
 * prove it and does not. Pointing standardFontDataUrl at a folder that does
 * not exist was measured and this test still passed: pdfjs draws the fourteen
 * standard fonts without fetching anything. So the copied font folder is not
 * what keeps this page readable, and its value is for documents this test
 * does not cover, such as text that is not Latin.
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
 * Naming the font without embedding it is what a word processor does, and it
 * is why the folder has to be served.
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
  const content = `BT /F1 48 Tf 20 90 Td ${text} Tj ET\n`;
  const objects = [
    "<</Type/Catalog/Pages 2 0 R>>",
    "<</Type/Pages/Kids[3 0 R]/Count 1>>",
    "<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]" +
      "/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>",
    `<</Length ${content.length}>>stream\n${content}endstream`,
    ...fontObjects,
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
