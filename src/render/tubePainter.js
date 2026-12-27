import { defineTubePath, mouthWidth } from './shapes.js';
import { usableHeight } from './layout.js';
import { chordCenter, lipDepth, liquidDepth } from './pourMotion.js';
import { getAccessibleTextColor, getReagentGlyph, getReagentRgbaStr } from '../core/color.js';
export function toBands(layers, hiddenCount) {
    const bands = [];
    layers.forEach((c, i) => {
        if (i < hiddenCount) {
            bands.push({ colorId: null, units: 1 });
            return;
        }
        const last = bands[bands.length - 1];
        if (last && last.colorId === c) last.units++;
        else bands.push({ colorId: c, units: 1 });
    });
    return bands;
}
function paintHiddenCell(ctx, w, reach, center, top, cellH, state, palette) {
    ctx.save();
    ctx.fillStyle = palette.hidden;
    ctx.fillRect(-reach, top, reach * 2, cellH + 0.6);
    ctx.beginPath();
    ctx.rect(-reach, top, reach * 2, cellH);
    ctx.clip();
    ctx.strokeStyle = palette.hiddenHatch;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let x = -reach - cellH; x < reach; x += 7) {
        ctx.moveTo(x, top + cellH);
        ctx.lineTo(x + cellH, top);
    }
    ctx.stroke();
    ctx.fillStyle = palette.hiddenEdge;
    ctx.fillRect(-reach, top, reach * 2, 1);
    ctx.fillStyle = state.colorBlind ? palette.text : palette.textMuted;
    ctx.font = `600 ${Math.round(Math.min(w * 0.42, cellH * 0.62))}px ${palette.fontMono}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('?', center, top + cellH * 0.53);
    ctx.restore();
}
export function drawGlyph(ctx, glyph, cx, cy, r) {
    ctx.beginPath();
    const poly = (pts) => {
        pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(cx + px * r, cy + py * r) : ctx.lineTo(cx + px * r, cy + py * r)));
        ctx.closePath();
    };
    switch (glyph) {
        case 'circle':
            ctx.arc(cx, cy, r * 0.8, 0, Math.PI * 2);
            ctx.fill();
            return;
        case 'triangle':
            poly([[0, -0.95], [0.9, 0.7], [-0.9, 0.7]]);
            ctx.fill();
            return;
        case 'square':
            ctx.rect(cx - r * 0.72, cy - r * 0.72, r * 1.44, r * 1.44);
            ctx.fill();
            return;
        case 'diamond':
            poly([[0, -1], [0.8, 0], [0, 1], [-0.8, 0]]);
            ctx.fill();
            return;
        case 'star': {
            const pts = [];
            for (let i = 0; i < 10; i++) {
                const a = -Math.PI / 2 + (i * Math.PI) / 5;
                const rr = i % 2 === 0 ? 1 : 0.45;
                pts.push([Math.cos(a) * rr, Math.sin(a) * rr]);
            }
            poly(pts);
            ctx.fill();
            return;
        }
        case 'plus':
            ctx.rect(cx - r * 0.28, cy - r * 0.85, r * 0.56, r * 1.7);
            ctx.rect(cx - r * 0.85, cy - r * 0.28, r * 1.7, r * 0.56);
            ctx.fill();
            return;
        case 'hexagon': {
            const pts = [];
            for (let i = 0; i < 6; i++) {
                const a = (i * Math.PI) / 3;
                pts.push([Math.cos(a) * 0.85, Math.sin(a) * 0.85]);
            }
            poly(pts);
            ctx.fill();
            return;
        }
        case 'ring':
            ctx.lineWidth = r * 0.36;
            ctx.arc(cx, cy, r * 0.62, 0, Math.PI * 2);
            ctx.stroke();
            return;
        case 'cross':
            ctx.lineWidth = r * 0.42;
            ctx.lineCap = 'round';
            ctx.moveTo(cx - r * 0.65, cy - r * 0.65);
            ctx.lineTo(cx + r * 0.65, cy + r * 0.65);
            ctx.moveTo(cx + r * 0.65, cy - r * 0.65);
            ctx.lineTo(cx - r * 0.65, cy + r * 0.65);
            ctx.stroke();
            return;
        case 'bar':
            ctx.rect(cx - r * 0.9, cy - r * 0.3, r * 1.8, r * 0.6);
            ctx.fill();
            return;
        case 'chevron':
            ctx.lineWidth = r * 0.4;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.moveTo(cx - r * 0.75, cy + r * 0.35);
            ctx.lineTo(cx, cy - r * 0.4);
            ctx.lineTo(cx + r * 0.75, cy + r * 0.35);
            ctx.stroke();
            return;
        case 'moon':
            ctx.arc(cx, cy, r * 0.85, 0, Math.PI * 2);
            ctx.arc(cx + r * 0.45, cy - r * 0.2, r * 0.62, 0, Math.PI * 2);
            ctx.fill('evenodd');
            return;
        default:
            throw new Error(`未知的符號: ${glyph}`);
    }
}
function paintLiquid(ctx, w, h, shape, bands, capacity, state, palette) {
    const segH = usableHeight(h) / capacity;
    const tilt = state.tilt ?? 0;
    const reach = tilt === 0 ? w : w + h;
    const brim = lipDepth(w, shape, tilt);
    const depthOf = (units) => Math.max(brim, liquidDepth(w, h, tilt, (units * segH) / h));
    ctx.save();
    defineTubePath(ctx, 0, h, w - 3, h - 1.5, shape);
    ctx.clip();
    ctx.fillStyle = 'rgba(214, 232, 226, 0.035)';
    ctx.fillRect(-w, 0, w * 2, h);
    ctx.save();
    ctx.rotate(-tilt);
    let filled = 0;
    bands.forEach((band, i) => {
        if (band.units <= 0) return;
        const bottom = depthOf(filled);
        const top = depthOf(filled + band.units);
        if (band.colorId === null) {
            paintHiddenCell(ctx, w, reach, chordCenter(w, h, tilt, (top + bottom) / 2), top, bottom - top, state, palette);
            filled += band.units;
            return;
        }
        ctx.fillStyle = getReagentRgbaStr(band.colorId, 1);
        ctx.fillRect(-reach, top, reach * 2, bottom - top + 0.6);
        if (i === bands.length - 1) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.22)';
            ctx.fillRect(-reach, top, reach * 2, Math.max(1.5, segH * 0.07));
        }
        if (state.colorBlind) {
            const ink = getAccessibleTextColor(band.colorId) === '#FFFFFF' ? 'rgba(255,255,255,0.88)' : 'rgba(12,18,16,0.78)';
            ctx.fillStyle = ink;
            ctx.strokeStyle = ink;
            const r = Math.min(w * 0.17, segH * 0.26);
            const whole = Math.floor(band.units + 1e-6);
            for (let u = 0; u < whole; u++) {
                const cy = (depthOf(filled + u) + depthOf(filled + u + 1)) / 2;
                ctx.save();
                drawGlyph(ctx, getReagentGlyph(band.colorId), chordCenter(w, h, tilt, cy), cy, r);
                ctx.restore();
            }
        }
        filled += band.units;
    });
    ctx.restore();
    if (state.reveal) {
        ctx.save();
        ctx.globalAlpha = state.reveal.alpha;
        for (let u = state.reveal.from; u < state.reveal.to; u++) {
            paintHiddenCell(ctx, w, w, 0, h - (u + 1) * segH, segH, state, palette);
        }
        ctx.restore();
    }
    const shade = ctx.createLinearGradient(-w / 2, 0, w / 2, 0);
    shade.addColorStop(0, 'rgba(255, 255, 255, 0.16)');
    shade.addColorStop(0.35, 'rgba(255, 255, 255, 0.0)');
    shade.addColorStop(0.75, 'rgba(0, 0, 0, 0.0)');
    shade.addColorStop(1, 'rgba(0, 0, 0, 0.22)');
    ctx.save();
    ctx.rotate(-tilt);
    ctx.beginPath();
    ctx.rect(-reach, depthOf(filled), reach * 2, reach + h);
    ctx.rotate(tilt);
    ctx.clip();
    ctx.fillStyle = shade;
    ctx.fillRect(-w, 0, w * 2, h);
    ctx.restore();
    if (state.lock > 0) {
        ctx.fillStyle = state.colorBlind ? palette.lockVeilLight : palette.lockVeil;
        ctx.fillRect(-w, 0, w * 2, h);
    }
    ctx.restore();
}
const OUTLINES = {
    idle: { color: 'glass' },
    hover: { color: 'glassHover' },
    selected: { color: 'accent', isStrong: true, isGlowing: true },
    'hint-from': { color: 'accent', isStrong: true, isGlowing: true },
    'hint-to': { color: 'accent', isStrong: true, isGlowing: true },
    changed: { color: 'accent', isStrong: true },
    error: { color: 'danger', isStrong: true, isGlowing: true }
};
export function paintTube(ctx, tube, bands, capacity, state, palette) {
    const { width: w, height: h, shape } = tube;
    paintLiquid(ctx, w, h, shape, bands, capacity, state, palette);
    const outline = OUTLINES[state.emphasis];
    const emphasized = outline.isStrong;
    ctx.save();
    ctx.strokeStyle = palette[outline.color];
    if (outline.isGlowing) {
        ctx.shadowColor = palette[outline.color];
        ctx.shadowBlur = 14;
    }
    ctx.lineWidth = emphasized ? 2 : 1.5;
    if (state.emphasis === 'hint-to') ctx.setLineDash([5, 4]);
    defineTubePath(ctx, 0, h, w, h, shape);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.shadowBlur = 0;
    ctx.lineWidth = emphasized ? 2 : 1.5;
    ctx.beginPath();
    const lipW = mouthWidth(w, shape);
    ctx.ellipse(0, 0, lipW / 2 + 2, 2.5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    const hx = shape === 'cylinder' ? -w / 2 + 5 : -w * 0.12;
    ctx.moveTo(hx, h * 0.08);
    ctx.lineTo(hx, h * (shape === 'cylinder' ? 0.82 : 0.3));
    ctx.stroke();
    ctx.restore();
    if (state.complete && bands.length === 1) {
        paintStopper(ctx, lipW, h, bands[0].colorId, state.seal);
    }
    if (state.lock > 0) paintLock(ctx, w, state.lock, 1, palette);
    else if (state.unlockFade > 0) paintLock(ctx, w, 0, state.unlockFade, palette);
}
function paintLock(ctx, w, remaining, alpha, palette) {
    const plateW = w * 0.98;
    const plateH = w * 0.54;
    const isOpen = remaining === 0;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(0, isOpen ? -w * 0.02 - (1 - alpha) * w * 0.3 : -w * 0.02);
    ctx.fillStyle = palette.surface;
    ctx.strokeStyle = isOpen ? palette.accent : palette.glassStrong;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(-plateW / 2, -plateH / 2, plateW, plateH, Math.min(8, plateH * 0.35));
    ctx.fill();
    ctx.stroke();
    const bodyW = plateH * 0.52;
    const bodyH = plateH * 0.4;
    const iconX = isOpen ? 0 : -plateW * 0.2;
    const bodyTop = -bodyH * 0.18;
    ctx.fillStyle = isOpen ? palette.accent : palette.text;
    ctx.strokeStyle = ctx.fillStyle;
    ctx.lineWidth = Math.max(1.5, plateH * 0.09);
    ctx.beginPath();
    ctx.arc(iconX, bodyTop - (isOpen ? bodyH * 0.35 : 0), bodyW * 0.32, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.roundRect(iconX - bodyW / 2, bodyTop, bodyW, bodyH, 2);
    ctx.fill();
    if (!isOpen) {
        ctx.font = `600 ${Math.round(plateH * 0.62)}px ${palette.fontMono}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(remaining), plateW * 0.22, plateH * 0.04);
    }
    ctx.restore();
}
function paintStopper(ctx, lipW, h, colorId, seal) {
    const sw = lipW * 0.78;
    const sh = Math.max(6, h * 0.06);
    ctx.save();
    if (seal > 0) {
        ctx.shadowColor = getReagentRgbaStr(colorId, 0.9);
        ctx.shadowBlur = 24 * seal;
    }
    ctx.fillStyle = getReagentRgbaStr(colorId, 1);
    ctx.beginPath();
    ctx.roundRect(-sw / 2, -sh * 0.75, sw, sh, Math.min(4, sh / 2));
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(0, 0, 0, 0.25)';
    ctx.fillRect(-sw / 2, -sh * 0.75 + sh * 0.62, sw, sh * 0.38);
    ctx.restore();
}