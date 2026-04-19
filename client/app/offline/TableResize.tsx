import React, { useState, useCallback } from 'react';

const MIN_COL_WIDTH = 36;

export function useColResize(initial: Record<string, number>) {
  const [widths, setWidths] = useState<Record<string, number>>(initial);

  const onResizeStart = useCallback((colKey: string, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();

    const th = (e.currentTarget as HTMLElement).closest('th') as HTMLTableCellElement | null;
    const startX = e.clientX;
    const startW = th ? th.getBoundingClientRect().width : (initial[colKey] ?? MIN_COL_WIDTH);

    const onMove = (ev: MouseEvent) => {
      const next = Math.max(MIN_COL_WIDTH, startW + (ev.clientX - startX));
      setWidths(prev => ({ ...prev, [colKey]: next }));
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }, [initial]);

  return { widths, onResizeStart };
}

export function ResizeHandle({ colKey, onResizeStart, className }: { colKey: string, onResizeStart: any, className: string }) {
  return (
    <span
      className={className}
      onMouseDown={e => onResizeStart(colKey, e)}
      onClick={e => e.stopPropagation()}
      aria-hidden="true"
    />
  );
}
