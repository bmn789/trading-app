import { useEffect, useLayoutEffect, useRef, useState } from 'react';

type Off = { x: number; y: number };
const KEY = (id: string) => `stocks.toolpos.${id}`;

/**
 * Wraps a floating toolbar so it can be dragged by the grip box (✥) along its bottom edge. It keeps its CSS position and only
 * adds a translate offset, kept inside the parent. Double-click the grip to put it back. The offset is
 * remembered in localStorage per `id`.
 */
export default function Movable({
  id,
  className,
  children,
}: {
  id: string;
  className: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState<Off>(() => {
    try {
      return JSON.parse(localStorage.getItem(KEY(id)) ?? '') as Off;
    } catch {
      return { x: 0, y: 0 };
    }
  });
  const drag = useRef<{ px: number; py: number; ox: number; oy: number; minX: number; maxX: number; minY: number; maxY: number } | null>(null);

  // Allowed offset range so the whole element stays inside its positioned parent.
  const bounds = (cur: Off) => {
    const el = ref.current!;
    const parent = (el.offsetParent as HTMLElement | null)?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (!parent) return { minX: -1e9, maxX: 1e9, minY: -1e9, maxY: 1e9 };
    const baseL = r.left - cur.x;
    const baseT = r.top - cur.y;
    return {
      minX: parent.left - baseL,
      maxX: parent.right - baseL - r.width,
      minY: parent.top - baseT,
      maxY: parent.bottom - baseT - r.height,
    };
  };
  const clampOff = (o: Off, b: ReturnType<typeof bounds>): Off => ({
    x: Math.min(b.maxX, Math.max(b.minX, o.x)),
    y: Math.min(b.maxY, Math.max(b.minY, o.y)),
  });

  // Pull a saved position back on screen (e.g. the window is smaller than last time).
  useLayoutEffect(() => {
    if (!ref.current) return;
    setOff((o) => clampOff(o, bounds(o)));
    const onResize = () => setOff((o) => (ref.current ? clampOff(o, bounds(o)) : o));
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (drag.current) return;
    try {
      localStorage.setItem(KEY(id), JSON.stringify(off));
    } catch { /* storage unavailable: position just isn't remembered */ }
  }, [off, id]);

  const onDown = (e: React.PointerEvent) => {
    e.preventDefault();
    e.stopPropagation(); // don't start a chart pan / drawing click underneath
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { px: e.clientX, py: e.clientY, ox: off.x, oy: off.y, ...bounds(off) };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    setOff(clampOff({ x: d.ox + e.clientX - d.px, y: d.oy + e.clientY - d.py }, d));
  };
  const onUp = () => {
    drag.current = null;
    setOff((o) => ({ ...o })); // trigger the save effect now that dragging is over
  };

  return (
    <div ref={ref} className={`${className} mv`} style={{ transform: `translate(${off.x}px, ${off.y}px)` }}>
      <div className="mv-body">{children}</div>
      <div className="grip" title="Drag to move · double-click to reset" aria-label="Move toolbar"
        onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}
        onDoubleClick={() => setOff({ x: 0, y: 0 })}>✥</div>
    </div>
  );
}
