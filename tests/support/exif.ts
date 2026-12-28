/** The tags to write in each directory of the block. */
export interface ExifTags {
  first?: number[];
  photo?: number[];
  place?: number[];
}

/** Two bytes for the count, twelve for each entry, and four for the link. */
const sizeOf = (entries: number) => 2 + entries * 12 + 4;

/**
 * Builds a TIFF block that holds the tags a test names.
 *
 * Each value is a text of three letters, because the reader looks at which
 * tags are present and not at what they say. The two inner directories get a
 * pointer in the first directory only when a test asks for them, which is how
 * a camera writes them.
 */
export function exifBlock(tags: ExifTags, little = true): Uint8Array {
  const first = tags.first ?? [];
  const inner = [
    { pointer: 0x8769, tags: tags.photo },
    { pointer: 0x8825, tags: tags.place },
  ].filter((one) => one.tags !== undefined);

  const firstSize = sizeOf(first.length + inner.length);
  const innerSize = inner.reduce(
    (total, one) => total + sizeOf(one.tags?.length ?? 0),
    0,
  );
  const block = new Uint8Array(8 + firstSize + innerSize);
  const view = new DataView(block.buffer);
  block.fill(little ? 0x49 : 0x4d, 0, 2);
  view.setUint16(2, 42, little);
  view.setUint32(4, 8, little);

  const text = (at: number, tag: number) => {
    view.setUint16(at, tag, little);
    view.setUint16(at + 2, 2, little);
    view.setUint32(at + 4, 4, little);
    block.set(new TextEncoder().encode("abc\0"), at + 8);
  };

  view.setUint16(8, first.length + inner.length, little);
  let at = 10;
  for (const tag of first) {
    text(at, tag);
    at += 12;
  }

  let directory = 8 + firstSize;
  for (const one of inner) {
    view.setUint16(at, one.pointer, little);
    view.setUint16(at + 2, 4, little);
    view.setUint32(at + 4, 1, little);
    view.setUint32(at + 8, directory, little);
    at += 12;

    const held = one.tags ?? [];
    view.setUint16(directory, held.length, little);
    held.forEach((tag, index) => {
      text(directory + 2 + index * 12, tag);
    });
    directory += sizeOf(held.length);
  }
  return block;
}
