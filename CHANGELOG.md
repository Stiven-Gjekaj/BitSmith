<div align="center">
  <a href="README.md"><b>Bitsmith</b></a>
</div>

# Changelog

All notable changes to Bitsmith are recorded here.
The format is based on Keep a Changelog (https://keepachangelog.com), and the
project aims to follow semantic versioning.

A commit carries no version prefix and changes no version.
A version moves only when something is released.

## Unreleased

### The metadata and PDF text update

**Changed**

- **The metadata remover names what it removed**: the place, the camera, the
  date and the software. It reads Exif, XMP and the PNG text chunks. When it
  cannot name what went, it gives the number of bytes as before.

**Fixed**

- **PDF to image draws the letters of an embedded font.** They came out as
  empty boxes, because pdfjs looks for the font set of a page and a worker has
  none.
- **PDF to image draws Japanese, Chinese and Korean text in a font that is not
  embedded.** The page came out blank, because pdfjs never fetched the
  character maps. The measurements are in `docs/milestones.md`.
- **PDF to image draws transparency groups, tiling patterns and soft masks.**
  One of them on a page stopped the tool with an error, because pdfjs makes a
  second canvas through `document` and a worker has none.
- **PDF to image draws JPEG 2000 and JBIG2 images.** Scanners write both. The
  page came out white, because the site did not serve the two decoders. It now
  serves them, and the reader of colour profiles, in 453 KB that a visitor
  downloads only when a document needs them.

---

### The GIF update

Twenty conversion pages instead of fourteen, which is every pair the six
readable formats allow, with none left over.

**Added**

- **GIF reading**, through `omggif`: MIT, no dependencies, 38 KB of plain
  JavaScript, so it runs in Node as well as a browser and the engine tests
  stay where they are. Reading only, enforced by the type split that already
  covers HEIC.
- **Six conversion pages**: `gif-to-png`, `gif-to-jpg`, `gif-to-webp` and
  `gif-to-avif`, then `heic-to-webp` and `heic-to-avif`, which finish the set.
  Measured across all 190 comparisons, the worst vocabulary overlap is 0.255
  between two pages that were already there, against a threshold of 0.6.
- The converter, the compressor, the rotator, the cropper and the PDF builder
  all take a GIF. The metadata remover refuses one, with a reason.

**Changed**

- **One list of the formats a tool can write, where there were five.** They
  had drifted: WebP was called four different things depending on which tool
  you looked at. The worse half was silence, because a format missing from
  one of those lists was never offered and nothing said so.
- **A tool missing from the engine or interface map now fails a test.** Both
  used to fail quietly, and the interface one was the quietest fault in the
  project: the build passed, the page said the tool was not available, and
  the console error test saw nothing because nothing was logged.
- **The refused list in the metadata remover is keyed to the format union**,
  so adding a format now demands a decision at compile time. It asked for one
  immediately, about GIF.

**Decided**

- **Only the first frame of an animated GIF is read.** Every format this
  project writes holds one picture, so there is nowhere for the rest to go.
  The conversion pages say so.
- **SVG is not read, and the measurements are in `docs/milestones.md`.** It
  cannot join the same way: rasterising one needs an `<img>` element, which
  exists only on the main thread, and `decode()` also runs in Node for the
  engine tests.

---

### The formats and tools update

Ten tools instead of five, and fourteen conversion pages instead of twelve.

**Added**

- **HEIC reading.** The format an iPhone writes by default, which almost
  nothing outside Apple opens. Decoding only: writing one needs an HEVC
  encoder that is patent encumbered, and nobody searches for a way to make a
  HEIC. `EncodableFormat` and `DecodableFormat` are separate types, so asking
  for a HEIC to be written does not compile.
- **Five tools.** Compress to a target size, remove photo metadata, rotate and
  mirror, PDF to image, and image to PDF.
- **Two conversion pages**, `heic-to-jpg` and `heic-to-png`.
- **WebP metadata stripping.** The tool takes JPEG, PNG and WebP. AVIF and
  HEIC are refused with a sentence saying why.
- **A note on a result**, for the tools where the size cannot say what
  happened. A file that carried no metadata and one that was cleaned come back
  at almost the same size.

**Fixed**

- **A photograph taken sideways came out sideways.** Measured: a JPEG carrying
  orientation 6 decoded to the same pixels as one with no tag, and the encoder
  wrote no tag back, so every tool turned portrait photographs onto their
  side. Decoding now turns the pixels to match the tag. The metadata remover
  never decodes, so it writes back a 36 byte block carrying only the
  orientation.
- **An AVIF whose major brand is `mif1` was refused at the door**, although it
  decodes perfectly well. Only the major brand was read; the whole brand list
  is read now.
- **The browser suite timed out on a different test every few runs.** The
  cause turned out to explain two faults that had looked unrelated. Astro
  renders the controls on the server, so they are in the page before React has
  mounted anything, and the tool sits behind a lazy import that arrives later
  still. Measured gap between a control appearing and React mounting: 45ms on
  an idle machine, 1060ms at twenty times slower. A test typing inside that
  gap got a box that held its text and a run button that never enabled,
  because the button is disabled on React's own idea of whether the box is
  empty. The page now says when React has taken over, using an effect, which
  cannot run on the server. This also explains the older failure that forced a
  PDF page picking test to be deleted as unexplainable; that test is back.
- **The site broke when the repository was renamed.** GitHub Pages paths are
  case sensitive, so bitsmith to BitSmith moved the site while the built pages
  still asked for assets under the old path. Every asset returned 404 and the
  site loaded with no styles and no working tool. The check meant to catch
  this compared the build against a name written out in the workflow, so
  renaming the repository changed neither and it stayed green. It now reads
  the name from the repository itself.
- **The test server never closed a file that a browser stopped reading.**
  Measured: 30 downloads cut off part way left 30 open handles. Not the cause
  of the timeouts above, because the open file limit on the machine measured
  is over a million, but it would matter on a host with the usual 1024.
- **The worker carried every engine at once.** Vite writes a worker as one
  self contained script by default, and that format cannot split, so the
  824,346 byte worker became 2,284,316 bytes when the HEIC decoder arrived and
  a QR code paid for it. Building the worker as a module made it 927 bytes,
  with each engine and the decoder fetched only when used.

**Changed**

- The suite reads the tool and page lists from the registries. It counted five
  tools and twelve pages as written numbers, so the first addition turned it
  red before any new code was wrong.
- The vocabulary gate compares every conversion page rather than two chosen
  ones. Measured worst overlap across the 91 comparisons is 0.255, against a
  threshold of 0.6.
- A missing tool icon stops the build. It used to fall back to a single dash,
  so a forgotten icon shipped looking almost right.

---

### Version 1

Version 1 is built. All five tools work, and the site is live on GitHub Pages
at https://stiven-gjekaj.github.io/BitSmith/.

### Added

- **The shell.** A drop area with a real file input beside it, a size limit
  with a message, progress in a live region, a result list with downloads, and
  focus that moves to the result when the work finishes.
- **The tool registry.** One entry generates the route, the home page card,
  the sitemap, the structured data, and the related links.
- **Five tools.** A QR code generator, an image converter for PNG, JPEG, WebP
  and AVIF, a cropper and resizer, a PDF merge and split, and a background
  remover that runs u2netp in the browser.
- **55 tests** across 6 files, run in Node with no browser.
- **Two workflows.** CI checks the links, the lint, the types, the tests, and
  the build. A second one deploys to GitHub Pages.

### Changed

- **The interface is rebuilt on ShadCN.** Buttons, cards, badges, inputs,
  alerts, and the select, slider and progress bar now come from Radix with
  ShadCN styling. The select is the one that matters beyond appearance: Radix
  manages focus, announces the chosen option, and handles arrow keys the same
  way in every browser, which the hand-written control only approximated.
- **The backdrop is three dimensional and drawn on the graphics card.** A field
  of points with perspective and parallax, in about a hundred lines of WebGL
  and two shaders. It is written here rather than embedded from a 3D service,
  because an embed would fetch a runtime and a scene from another company on
  every page load and every tool page promises that nothing does.
- **The crop can be dragged.** The tool asked for four numbers and showed the
  picture nowhere near them, which on a phone is close to unusable. The numbers
  remain, and the two stay in step.

### Added

- **Twelve conversion pages**, at addresses people actually search for, such as
  `/png-to-jpg`. Each opens the converter already pointed the right way and
  carries its own writing: why somebody wants that conversion, what it costs,
  and when to do something else. Measured vocabulary overlap between them is
  0.52, and a test fails if two pages ever pass 0.6.
- **Browser tests.** 66 across desktop and a phone, run in CI against the built
  site. This is the check that was missing when a background remover that hung
  for ever shipped with a green build.
- **Cookieless analytics**, off until somebody sets a token. Both choices avoid
  a consent banner, and the built page carries no third-party script while the
  settings are empty.

- **The background remover runs on the graphics card.** About six seconds
  becomes about one, with the same result. onnxruntime has two builds and
  neither is imported at the top: the engine picks one at run time, so a
  visitor fetches the 12.9 MB processor build or the 23.1 MB WebGPU build and
  never both. A browser with no adapter, or a card that refuses the model,
  falls back to the processor and says so on the page and in the console.
- **The plan is gone.** Every decision it recorded has shipped or now sits in
  a comment beside the thing it explains. What had not happened moved to
  `docs/milestones.md`: video, office documents, the money plan, the address,
  and the open questions. No source file references it, by design.
- **A new mark**, the anvil from Lucide under the ISC licence, with the text
  in `LICENSES/lucide.txt`. The header, the favicon, and `public/logo.svg` all
  use it.
- **Three stack badges** in place of one, and the title above them is gone
  because the mark carries the name.

- **The background model is half precision.** 4.36 MB becomes 2.26 MB with no
  loss: the mask separates subject from ground by 0.995 either way. Int8 was
  measured first and refused. It is smaller again and it does run faster, and
  it returns a mask that calls every pixel foreground, because U-2-Net nests
  encoders and the activations cover a range that int8 cannot hold.
  `scripts/make-model.py` does the conversion and records the numbers.
- **A logo.** `public/logo.svg`, drawn in the repository. The header mark and
  the favicon use the same geometry.
- **Fewer badges.** The tool count, the home page script size, and the server
  cost are gone. The stack and its versions are there instead, and the deploy
  badge reads "deployed".

- **A new look.** Dark by default, with a light palette for a visitor whose
  system asks for one. One token file holds every colour, so no component
  writes a hex value.
- **Movement.** A drifting pair of gradient orbs, a grid that fades at the
  edges, a light that follows the pointer, headings that carry the accent
  through them, and content that arrives in order. Everything except the
  pointer light is CSS, and all of it stops for a visitor who asks the system
  for less motion.
- **The home page now ships 216 bytes of JavaScript** rather than none. That
  is the pointer effect and nothing else. The readme badge and section 5 of
  the plan carried the old number and now carry the measured one.
- **Icons and a mark**, drawn in the repository rather than pulled from an
  icon set. Five icons is less code than a dependency, and each one inherits
  the accent colour and the stroke weight of the design.

### Fixed

- A broken model could pass the tests. The background remover was checked for
  a mask that is not flat, and a mask of pure noise is not flat either. The
  int8 model passed that check while being useless. There is now a test that
  compares the subject against the ground, and it was confirmed by putting the
  broken model back and watching it fail.
- Content that waited for a scroll observer could stay invisible if that
  observer never fired, which happened. The reveal is gone, and the entrance
  is now a CSS animation that cannot leave anything hidden.
- The main button failed contrast on the light palette, because dark text sat
  on a mid-tone gradient. It has its own pair of colours now.
- The AVIF encoder was given its quality under the name `cqLevel`, which this
  version of the encoder ignores in silence. Every AVIF came out at the default
  quality and the slider did nothing. The type checker found it, and a test now
  guards it.

### Decided

- The name is Bitsmith. The launch address is
  `stiven-gjekaj.github.io/BitSmith`, on GitHub Pages. The domain
  `bitsmith.tools` is not registered, and section 4 of the plan records that
  risk.
- The host is GitHub Pages and not Cloudflare Pages. Section 6 of the plan
  records what that costs.
- Version 1 runs fully in the browser and holds five tools: a QR code
  generator, an image converter, a cropper and resizer, a PDF page tool, and a
  background remover.
- Version 1 costs nothing to build and nothing to run.
- Version 1 shows no advertisements and takes donations instead.
