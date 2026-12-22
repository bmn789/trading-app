import type {
  IChartApi,
  IPrimitivePaneRenderer,
  IPrimitivePaneView,
  ISeriesApi,
  ISeriesPrimitive,
  ISeriesPrimitiveAxisView,
  Logical,
  PrimitiveHoveredItem,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts';
import type { Drawing, Pt } from './chartValidate';

/**
 * One drawing (horizontal line, trend line, 3-point line) as a lightweight-charts series primitive.
 * It is drawn by the chart itself, so it follows zoom, pan and price-scale changes with no extra work.
 * A drawing is stored as (timestamp, price) points, the same format as before the migration.
 */

type Px = { x: number; y: number };
type Target = Parameters<IPrimitivePaneRenderer['draw']>[0];

export type DrawingPaint = {
  selected: boolean;
  hidden: boolean;
  /** Half-drawn shape: dashed, with the pointer as its last point. */
  preview: boolean;
  cursor: Px | null;
  surface: string; // fill of the point handles
  formatPrice: (p: number) => string;
};

const HANDLE_R = 5;
const HANDLE_HIT = 10;
const LINE_HIT = 7;

const distToSegment = (p: Px, a: Px, b: Px) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = dx || dy ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
};

export class DrawingPrimitive implements ISeriesPrimitive<Time> {
  private chart: IChartApi | null = null;
  private series: ISeriesApi<SeriesType> | null = null;
  private request: (() => void) | null = null;
  paint: DrawingPaint;

  /** `slotOf` maps a timestamp to a (fractional) candle index, also past both ends of the data. */
  constructor(public drawing: Drawing, private slotOf: (ts: number) => number, paint: DrawingPaint) {
    this.paint = paint;
  }

  attached(p: SeriesAttachedParameter<Time>) {
    this.chart = p.chart;
    this.series = p.series;
    this.request = p.requestUpdate;
  }
  detached() {
    this.chart = null;
    this.series = null;
    this.request = null;
  }
  set(drawing: Drawing, paint: Partial<DrawingPaint>) {
    this.drawing = drawing;
    this.paint = { ...this.paint, ...paint };
    this.request?.();
  }

  private px(pt: Pt): Px | null {
    if (!this.chart || !this.series) return null;
    const x = this.chart.timeScale().logicalToCoordinate(this.slotOf(pt.ts) as Logical);
    const y = this.series.priceToCoordinate(pt.price);
    return x == null || y == null ? null : { x, y };
  }
  private paneWidth() {
    return this.chart?.paneSize(0).width ?? 0;
  }

  /** Points in pixels (relative to the plot), `null` for any that cannot be placed. */
  pixels(): (Px | null)[] {
    return this.drawing.pts.map((p) => this.px(p));
  }

  /** The point handles of a selected shape that sit under (x, y), as an index into `pts`. */
  handleAt(x: number, y: number): number | null {
    if (this.drawing.kind === 'h') return null;
    const px = this.pixels();
    for (let i = 0; i < px.length; i++) {
      const q = px[i];
      if (q && Math.hypot(x - q.x, y - q.y) < HANDLE_HIT) return i;
    }
    return null;
  }

  /** Is (x, y) on the line itself? */
  onLine(x: number, y: number): boolean {
    const px = this.pixels();
    if (this.drawing.kind === 'h') return !!px[0] && Math.abs(y - px[0].y) < LINE_HIT;
    for (let i = 1; i < px.length; i++) {
      const a = px[i - 1], b = px[i];
      if (a && b && distToSegment({ x, y }, a, b) < LINE_HIT) return true;
    }
    return false;
  }

  /** Lets the chart show a "move" cursor over the shape (and report it as the hovered object). */
  hitTest(x: number, y: number): PrimitiveHoveredItem | null {
    if (this.paint.hidden || this.paint.preview) return null;
    if (x < 0 || x > this.paneWidth()) return null;
    const hit = this.handleAt(x, y) != null || this.onLine(x, y);
    return hit ? { cursorStyle: 'move', externalId: `draw-${this.drawing.id}`, zOrder: 'top' } : null;
  }

  paneViews(): readonly IPrimitivePaneView[] {
    const self = this;
    const renderer: IPrimitivePaneRenderer = {
      draw(target: Target) {
        const { paint, drawing } = self;
        if (paint.hidden) return;
        const px = self.pixels();
        const pts = px.filter((q): q is Px => !!q);
        if (paint.preview && paint.cursor) pts.push(paint.cursor);
        if (!pts.length) return;
        target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
          ctx.save();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          ctx.strokeStyle = drawing.style.color;
          ctx.lineWidth = drawing.style.width + (paint.selected ? 1 : 0);
          if (paint.preview) ctx.setLineDash([5, 4]);
          ctx.beginPath();
          if (drawing.kind === 'h') {
            ctx.moveTo(0, pts[0].y);
            ctx.lineTo(mediaSize.width, pts[0].y);
          } else {
            pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
          }
          ctx.stroke();
          if (drawing.kind !== 'h' && (paint.selected || paint.preview)) {
            ctx.setLineDash([]);
            ctx.fillStyle = paint.surface;
            ctx.lineWidth = 2;
            for (const q of paint.preview ? pts.slice(0, px.length) : pts) {
              ctx.beginPath();
              ctx.arc(q.x, q.y, HANDLE_R, 0, Math.PI * 2);
              ctx.fill();
              ctx.stroke();
            }
          }
          ctx.restore();
        });
      },
    };
    return [{ zOrder: () => 'top', renderer: () => renderer }];
  }

  /** A horizontal line also gets its price on the price axis. */
  priceAxisViews(): readonly ISeriesPrimitiveAxisView[] {
    const self = this;
    if (this.drawing.kind !== 'h' || this.paint.preview) return [];
    return [
      {
        coordinate: () => self.series?.priceToCoordinate(self.drawing.pts[0].price) ?? -1000,
        text: () => self.paint.formatPrice(self.drawing.pts[0].price),
        textColor: () => '#ffffff',
        backColor: () => self.drawing.style.color,
        visible: () => !self.paint.hidden,
      },
    ];
  }
}
