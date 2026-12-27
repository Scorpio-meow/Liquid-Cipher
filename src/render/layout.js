import { RENDER_CONFIG } from '../core/constants.js';
export function splitRows(n, rows) {
    const base = Math.floor(n / rows);
    const extra = n % rows;
    return Array.from({ length: rows }, (_, r) => base + (r < extra ? 1 : 0));
}
export function usableHeight(tubeHeight) {
    return tubeHeight * 0.9;
}
export function computeStageLayout(count, shapes, width, height, capacity) {
    const cfg = RENDER_CONFIG;
    if (count === 0 || width <= 0 || height <= 0) {
        return { tubes: [], lift: 0, segmentHeight: 0, width };
    }
    const gapRatio = cfg.tubeAspect * cfg.liftRatio + 0.25;
    let best = { rows: 1, tubeW: 0, byHeight: 0 };
    for (let rows = 1; rows <= Math.min(cfg.maxRows, count); rows++) {
        const cols = Math.ceil(count / rows);
        const byWidth = (width / cols) * cfg.cellFill;
        const verticalFactor = cfg.headroomRatio + rows * cfg.tubeAspect + (rows - 1) * gapRatio;
        const byHeight = (height - cfg.edgePadding - rows * cfg.labelSpace) / verticalFactor;
        const tubeW = Math.min(cfg.tubeMaxWidth, byWidth, byHeight);
        if (tubeW > best.tubeW + 0.5) best = { rows, tubeW, byHeight };
    }
    const tubeW = Math.max(cfg.tubeFloorWidth, best.tubeW, Math.min(cfg.tubeMinWidth, best.byHeight));
    const tubeH = tubeW * cfg.tubeAspect;
    const lift = tubeH * cfg.liftRatio;
    const headroom = tubeW * cfg.headroomRatio + cfg.edgePadding;
    const rowInner = tubeH + cfg.labelSpace;
    const minGap = tubeW * gapRatio;
    const slack = Math.max(0, height - headroom - best.rows * rowInner - (best.rows - 1) * minGap);
    const rowGap = minGap + Math.min(tubeW * 0.9, slack / best.rows);
    const blockH = best.rows * rowInner + (best.rows - 1) * rowGap;
    const firstTop = Math.max(headroom, minGap + (height - blockH - minGap) / 2);
    const rowCounts = splitRows(count, best.rows);
    const maxCols = rowCounts[0];
    const spacing = Math.min(width / maxCols, tubeW * 2.3);
    const tubes = [];
    let id = 0;
    rowCounts.forEach((n, row) => {
        const top = firstTop + row * (rowInner + rowGap);
        const startX = width / 2 - ((n - 1) * spacing) / 2;
        for (let i = 0; i < n; i++, id++) {
            const x = startX + i * spacing;
            tubes.push({
                id,
                x,
                y: top + tubeH,
                width: tubeW,
                height: tubeH,
                row,
                shape: shapes[id],
                cell: { left: x - spacing / 2, right: x + spacing / 2, top: top - rowGap, bottom: top + rowInner }
            });
        }
    });
    return { tubes, lift, segmentHeight: usableHeight(tubeH) / capacity, width };
}
export function hitTestLayout(layout, x, y) {
    for (const t of layout.tubes) {
        const c = t.cell;
        if (x >= c.left && x < c.right && y >= c.top && y < c.bottom) return t.id;
    }
    let nearest = null;
    let bestDist = Infinity;
    for (const t of layout.tubes) {
        const c = t.cell;
        if (y < c.top || y >= c.bottom) continue;
        const d = Math.abs(x - t.x);
        if (d < bestDist && d <= (c.right - c.left)) {
            bestDist = d;
            nearest = t.id;
        }
    }
    return nearest;
}