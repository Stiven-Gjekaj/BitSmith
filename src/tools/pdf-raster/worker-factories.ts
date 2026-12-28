/**
 * The two parts of pdfjs that a worker cannot use as they are.
 *
 * pdfjs draws a transparency group, a tiling pattern or a soft mask on a
 * second canvas first. It makes that canvas with `document.createElement`,
 * and it makes its filters as SVG elements in the page. A worker has no
 * document, so one such object stopped the full conversion. pdfjs takes a
 * replacement for both, and these are the replacements.
 */

interface CanvasAndContext {
  canvas: OffscreenCanvas | null;
  context: OffscreenCanvasRenderingContext2D | null;
}

/** Gives pdfjs canvases that a worker can make. */
export class WorkerCanvasFactory {
  readonly #willReadFrequently: boolean;

  constructor({ enableHWA = false }: { enableHWA?: boolean }) {
    this.#willReadFrequently = !enableHWA;
  }

  create(width: number, height: number): CanvasAndContext {
    refuseEmpty(width, height);
    const canvas = new OffscreenCanvas(width, height);
    const context = canvas.getContext("2d", {
      willReadFrequently: this.#willReadFrequently,
    });
    return { canvas, context };
  }

  reset({ canvas }: CanvasAndContext, width: number, height: number): void {
    refuseEmpty(width, height);
    if (!canvas) throw new Error("There is no canvas to change.");
    canvas.width = width;
    canvas.height = height;
  }

  /** A canvas of no size gives its memory back at once. */
  destroy(held: CanvasAndContext): void {
    if (held.canvas) {
      held.canvas.width = 0;
      held.canvas.height = 0;
    }
    held.canvas = null;
    held.context = null;
  }
}

function refuseEmpty(width: number, height: number): void {
  if (width <= 0 || height <= 0) {
    throw new Error("A canvas must have a width and a height.");
  }
}

/**
 * Tells pdfjs that there are no SVG filters.
 *
 * "none" is the answer that pdfjs itself gives outside a browser. pdfjs then
 * works a soft mask out from the pixels. The one thing that is lost is a
 * transfer function, which a file for a printing press can hold. The page
 * then keeps the colours that it has without the function.
 *
 * pdfjs also has filters for high contrast and for selected text. Those are
 * for a viewer on a screen, and drawing a page to a picture asks for none.
 */
export class WorkerFilterFactory {
  addFilter = none;
  addAlphaFilter = none;
  addLuminosityFilter = none;
  addKnockoutFilter = none;

  destroy(): void {}
}

function none(): string {
  return "none";
}
