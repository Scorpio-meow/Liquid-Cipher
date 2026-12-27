import { RENDER_CONFIG } from '../core/constants.js';
import { isTubeComplete } from '../core/board.js';
import { getReagentRgbaStr, getReagentById } from '../core/color.js';
import { computeStageLayout, hitTestLayout } from './layout.js';
import { easeInOut, flowFraction, lerp, poseAt } from './pourMotion.js';
import { paintTube, toBands } from './tubePainter.js';
const LIFT_SETTLED_PX = 0.1;
function drainBands(bands, units) {
    let left = units;
    for (let i = bands.length - 1; i >= 0 && left > 0; i--) {
        const take = Math.min(bands[i].units, left);
        bands[i].units -= take;
        left -= take;
    }
    return bands.filter(b => b.units > 1e-4);
}
function countShared(a, b) {
    let n = 0;
    while (n < a.length && n < b.length && a[n] === b[n]) n++;
    return n;
}
export function interpolateLevel(from, layers, k) {
    const shared = countShared(from.layers, layers);
    const base = Math.min(from.units, shared);
    const drained = from.units - base;
    const travelled = k * (drained + layers.length - base);
    if (travelled < drained) return { layers: from.layers, units: from.units - travelled };
    return { layers, units: base + travelled - drained };
}
export class StageRenderer {
    constructor(canvas, source, { reducedMotion }) {
        this.canvas = canvas;
        this.ctx = canvas.getContext('2d');
        this.source = source;
        this.reducedMotion = reducedMotion;
        this.width = 0;
        this.height = 0;
        this.dpr = 1;
        this.shapes = [];
        this.layout = { tubes: [], lift: 0, segmentHeight: 0, width: 0 };
        this.selectedId = null;
        this.hoverId = null;
        this.focusId = null;
        this.showFocus = false;
        this.queuedIds = [];
        this.queuedLiftId = null;
        this.hint = null;
        this.hintTimer = 0;
        this.lifts = new Map();
        this.levels = new Map();
        this.outlines = new Map();
        this.shakes = new Map();
        this.seals = new Map();
        this.unlocks = new Map();
        this.reveals = new Map();
        this.pour = null;
        this.particles = [];
        this.frameRequest = 0;
        this.lastFrame = 0;
        this.isLifting = false;
        this.palette = this.readPalette();
    }
    readPalette() {
        const css = getComputedStyle(document.documentElement);
        const v = (name) => css.getPropertyValue(name).trim();
        return {
            accent: v('--accent'),
            danger: v('--danger'),
            glass: v('--glass'),
            glassHover: v('--glass-hover'),
            glassStrong: v('--glass-strong'),
            label: v('--text-3'),
            floor: v('--floor-shadow'),
            fontMono: v('--font-mono'),
            text: v('--text'),
            textMuted: v('--text-2'),
            surface: v('--surface-2'),
            hidden: v('--layer-hidden'),
            hiddenHatch: v('--layer-hidden-hatch'),
            hiddenEdge: v('--layer-hidden-edge'),
            lockVeil: v('--lock-veil'),
            lockVeilLight: v('--lock-veil-light')
        };
    }
    get isBusy() {
        return this.pour !== null;
    }
    get pourTiming() {
        const { duration, start, isInPlace } = this.pour;
        const elapsed = performance.now() - start;
        if (isInPlace) return { delayMs: -elapsed, lengthMs: duration };
        return {
            delayMs: RENDER_CONFIG.pourFlowStart * duration - elapsed,
            lengthMs: RENDER_CONFIG.pourFlowSpan * duration
        };
    }
    update(patch) {
        const isChanged = Object.entries(patch).some(([key, value]) => this[key] !== value);
        if (!isChanged) return;
        Object.assign(this, patch);
        this.invalidate();
    }
    setReducedMotion(reducedMotion) {
        this.reducedMotion = reducedMotion;
        if (reducedMotion) {
            this.particles = [];
            this.hurryPour();
        }
        this.invalidate();
    }
    resize(width, height) {
        this.dpr = window.devicePixelRatio || 1;
        this.width = Math.max(1, Math.floor(width));
        this.height = Math.max(1, Math.floor(height));
        this.canvas.width = Math.round(this.width * this.dpr);
        this.canvas.height = Math.round(this.height * this.dpr);
        this.canvas.style.width = `${this.width}px`;
        this.canvas.style.height = `${this.height}px`;
        this.relayout();
        this.draw(performance.now());
    }
    setLevel(shapes) {
        this.shapes = shapes;
        this.selectedId = null;
        this.hoverId = null;
        this.focusId = null;
        this.queuedIds = [];
        this.queuedLiftId = null;
        this.clearHint();
        for (const entries of [this.lifts, this.levels, this.outlines, this.shakes, this.seals, this.unlocks, this.reveals]) entries.clear();
        this.relayout();
        this.invalidate();
    }
    relayout() {
        this.layout = computeStageLayout(this.shapes.length, this.shapes, this.width, this.height, this.source.getCapacity());
    }
    hitTest(clientX, clientY) {
        const rect = this.canvas.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return null;
        const x = (clientX - rect.left) * (this.width / rect.width);
        const y = (clientY - rect.top) * (this.height / rect.height);
        return hitTestLayout(this.layout, x, y);
    }
    playPour(move, before) {
        this.clearHint();
        const isInPlace = this.reducedMotion;
        if (isInPlace) this.animateLevels(before.board);
        return new Promise((resolve) => {
            this.pour = {
                move,
                before,
                isInPlace,
                isHurried: false,
                startLift: this.lifts.get(move.from) ?? 0,
                start: performance.now(),
                duration: isInPlace ? RENDER_CONFIG.levelChangeMs : RENDER_CONFIG.pourDurationMs,
                resolve
            };
            this.invalidate();
        });
    }
    hurryPour() {
        const { pour } = this;
        if (!pour || pour.isInPlace || pour.isHurried) return false;
        const now = performance.now();
        const progress = Math.max(0, now - pour.start) / pour.duration;
        pour.isHurried = true;
        pour.duration *= RENDER_CONFIG.pourHurryFactor;
        pour.start = now - progress * pour.duration;
        return true;
    }
    animateLevels(boardBefore) {
        const now = performance.now();
        this.source.getBoard().forEach((layers, id) => {
            const before = boardBefore[id];
            if (before.length === layers.length && countShared(before, layers) === layers.length) return;
            this.levels.set(id, { from: this.levelAt(id, before, now), start: now });
            this.outlines.set(id, { tone: 'changed', start: now });
        });
        this.invalidate();
    }
    levelAt(id, layers, now) {
        const entry = this.levels.get(id);
        if (!entry) return { layers, units: layers.length };
        const k = Math.max(0, now - entry.start) / RENDER_CONFIG.levelChangeMs;
        return interpolateLevel(entry.from, layers, easeInOut(Math.min(1, k)));
    }
    showError(id) {
        const now = performance.now();
        if (this.reducedMotion) this.outlines.set(id, { tone: 'error', start: now });
        else this.shakes.set(id, now);
        this.invalidate();
    }
    flashSeal(id) {
        this.seals.set(id, performance.now());
        this.invalidate();
    }
    revealLayers(before, after) {
        if (this.reducedMotion) return;
        after.forEach((count, id) => {
            if (count < before[id]) this.reveals.set(id, { from: count, to: before[id], start: performance.now() });
        });
        this.invalidate();
    }
    flashUnlock(id) {
        if (!this.reducedMotion) this.unlocks.set(id, performance.now());
        this.invalidate();
    }
    showHint(move) {
        clearTimeout(this.hintTimer);
        this.hintTimer = setTimeout(() => this.clearHint(), RENDER_CONFIG.hintDurationMs);
        this.update({ hint: { from: move.from, to: move.to } });
    }
    clearHint() {
        clearTimeout(this.hintTimer);
        this.update({ hint: null });
    }
    celebrate() {
        if (this.reducedMotion) return;
        const board = this.source.getBoard();
        const tubes = this.layout.tubes.filter(t => board[t.id] && board[t.id].length > 0);
        const perTube = Math.ceil(RENDER_CONFIG.confettiParticleCount / Math.max(1, tubes.length));
        for (const t of tubes) {
            const color = getReagentById(board[t.id][0]).hex;
            for (let i = 0; i < perTube; i++) {
                const a = -Math.PI / 2 + (Math.random() - 0.5) * 1.3;
                const speed = 3 + Math.random() * 5;
                this.particles.push({
                    x: t.x + (Math.random() - 0.5) * t.width * 0.4,
                    y: t.y - t.height,
                    vx: Math.cos(a) * speed,
                    vy: Math.sin(a) * speed,
                    r: 1.5 + Math.random() * 2.8,
                    color,
                    life: 1
                });
            }
        }
        this.invalidate();
    }
    invalidate() {
        if (this.frameRequest) return;
        this.frameRequest = requestAnimationFrame((now) => this.draw(now));
    }
    draw(now) {
        cancelAnimationFrame(this.frameRequest);
        this.frameRequest = 0;
        let isMoving = this.isBusy;
        try {
            isMoving = this.frame(now);
        } catch (err) {
            console.error('渲染影格失敗:', err);
        }
        if (isMoving) this.invalidate();
        else this.lastFrame = 0;
    }
    frame(now) {
        const dt = Math.min(0.05, Math.max(0, now - (this.lastFrame || now)) / 1000);
        this.lastFrame = now;
        this.isLifting = false;
        const ctx = this.ctx;
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
        ctx.clearRect(0, 0, this.width, this.height);
        const board = this.source.getBoard();
        const capacity = this.source.getCapacity();
        const pourState = this.advancePour(now);
        const flying = pourState && !pourState.isInPlace ? pourState : null;
        const hiddenLayers = pourState ? pourState.before.hiddenLayers : this.source.getHiddenLayers();
        const lockRemaining = pourState ? pourState.before.lockRemaining : this.source.getLockRemaining();
        for (const t of this.layout.tubes) this.paintFloor(ctx, t);
        if (this.hint) this.paintHint(ctx, now);
        for (const t of this.layout.tubes) {
            if (flying?.move.from === t.id) continue;
            this.paintRestingTube(ctx, t, { board, capacity, hiddenLayers, lockRemaining, pourState, now, dt });
        }
        if (flying) this.paintPouring(ctx, flying, capacity);
        this.paintParticles(ctx, dt);
        return pourState !== null || this.isAnimating;
    }
    get isAnimating() {
        const entries = [this.levels, this.outlines, this.shakes, this.seals, this.unlocks, this.reveals];
        return this.isLifting || this.particles.length > 0 || (this.hint !== null && !this.reducedMotion)
            || entries.some(map => map.size > 0);
    }
    advancePour(now) {
        if (!this.pour) return null;
        const p = Math.min(1, Math.max(0, now - this.pour.start) / this.pour.duration);
        const state = { ...this.pour, p };
        if (p >= 1) {
            const { resolve } = this.pour;
            this.pour = null;
            resolve();
        }
        return state;
    }
    paintFloor(ctx, t) {
        ctx.save();
        ctx.fillStyle = this.palette.floor;
        ctx.beginPath();
        ctx.ellipse(t.x, t.y + 2, t.width * 0.42, 3, 0, 0, Math.PI * 2);
        ctx.fill();
        const focused = this.showFocus && this.focusId === t.id;
        ctx.font = `500 11px ${this.palette.fontMono}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        const ly = t.y + RENDER_CONFIG.labelSpace * 0.62;
        if (focused) {
            ctx.fillStyle = this.palette.accent;
            ctx.beginPath();
            ctx.roundRect(t.x - 11, ly - 8, 22, 16, 5);
            ctx.fill();
            ctx.fillStyle = '#0c1412';
        } else {
            ctx.fillStyle = this.palette.label;
        }
        ctx.fillText(String(t.id + 1), t.x, ly + 0.5);
        ctx.restore();
    }
    emphasisOf(id, outline) {
        if (outline === 'error') return 'error';
        if (this.selectedId === id || this.queuedIds.includes(id)) return 'selected';
        if (outline) return outline;
        if (this.hint && this.hint.from === id) return 'hint-from';
        if (this.hint && this.hint.to === id) return 'hint-to';
        if (this.hoverId === id) return 'hover';
        return 'idle';
    }
    fadeOf(entries, id, durationMs, now) {
        const entry = entries.get(id);
        if (entry === undefined) return 0;
        const k = (now - (entry.start ?? entry)) / durationMs;
        if (k < 1) return 1 - Math.max(0, k);
        entries.delete(id);
        return 0;
    }
    liftOf(id, dt) {
        const target = this.selectedId === id || this.queuedLiftId === id ? this.layout.lift : 0;
        const eased = lerp(this.lifts.get(id) ?? 0, target, Math.min(1, dt * 16));
        const isSettled = this.reducedMotion || Math.abs(target - eased) < LIFT_SETTLED_PX;
        const lift = isSettled ? target : eased;
        if (!isSettled) this.isLifting = true;
        this.lifts.set(id, lift);
        return lift;
    }
    paintRestingTube(ctx, t, view) {
        const { board, capacity, hiddenLayers, lockRemaining, pourState, now, dt } = view;
        const isReceiving = pourState?.move.to === t.id;
        const outline = this.outlines.get(t.id)?.tone;
        const revealing = this.reveals.get(t.id);
        let level = this.levelAt(t.id, board[t.id], now);
        if (isReceiving && !pourState.isInPlace) {
            const { before, move, p } = pourState;
            level = { layers: board[t.id], units: before.board[t.id].length + move.amount * flowFraction(p) };
        }
        const bands = drainBands(toBands(level.layers, hiddenLayers[t.id]), level.layers.length - level.units);
        const isSettled = level.units === board[t.id].length && !(isReceiving && pourState.p < 1);
        const revealAlpha = this.fadeOf(this.reveals, t.id, RENDER_CONFIG.revealFadeMs, now);
        const shake = this.fadeOf(this.shakes, t.id, RENDER_CONFIG.shakeDurationMs, now);
        const shakeX = Math.sin((1 - shake) * Math.PI * 6) * shake * t.width * 0.12;
        this.fadeOf(this.levels, t.id, RENDER_CONFIG.levelChangeMs, now);
        const isOutlined = this.fadeOf(this.outlines, t.id, RENDER_CONFIG.outlineFlashMs, now) > 0;
        ctx.save();
        ctx.translate(t.x + shakeX, t.y - t.height - this.liftOf(t.id, dt));
        paintTube(ctx, t, bands, capacity, {
            emphasis: this.emphasisOf(t.id, isOutlined ? outline : null),
            complete: isSettled && isTubeComplete(board[t.id], capacity),
            seal: this.fadeOf(this.seals, t.id, RENDER_CONFIG.sealFlashMs, now),
            lock: lockRemaining[t.id],
            unlockFade: this.fadeOf(this.unlocks, t.id, RENDER_CONFIG.unlockFadeMs, now),
            reveal: revealAlpha > 0 ? { from: revealing.from, to: revealing.to, alpha: revealAlpha } : null,
            colorBlind: this.source.getColorBlind()
        }, this.palette);
        ctx.restore();
    }
    paintPouring(ctx, state, capacity) {
        const { move, before, p, startLift } = state;
        const src = this.layout.tubes[move.from];
        const tgt = this.layout.tubes[move.to];
        if (!src || !tgt) return;
        const layers = before.board[move.from];
        const pose = poseAt(this.layout, { ...move, sourceUnits: layers.length, capacity, startLift }, p);
        if (pose.isFlowing) this.paintStream(ctx, state, pose, src, tgt);
        ctx.save();
        ctx.translate(pose.x, pose.y);
        ctx.rotate(pose.angle);
        paintTube(ctx, src, drainBands(toBands(layers, before.hiddenLayers[move.from]), move.amount * pose.flow), capacity, {
            emphasis: 'selected',
            complete: false,
            seal: 0,
            lock: 0,
            unlockFade: 0,
            reveal: null,
            tilt: pose.angle,
            colorBlind: this.source.getColorBlind()
        }, this.palette);
        ctx.restore();
        this.lifts.set(src.id, pose.lift);
    }
    paintStream(ctx, { move, before, p }, { lip, side, flow }, src, tgt) {
        const { pourFlowStart, pourFlowSpan } = RENDER_CONFIG;
        const units = before.board[move.to].length + move.amount * flow;
        const taper = Math.min(1, (p - pourFlowStart) / 0.06, (pourFlowStart + pourFlowSpan - p) / 0.06);
        ctx.save();
        ctx.strokeStyle = getReagentRgbaStr(move.colorId, 1);
        ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(2, src.width * 0.13) * taper;
        ctx.beginPath();
        ctx.moveTo(lip.x, lip.y);
        ctx.lineTo(lip.x + side * 1.5, tgt.y - units * this.layout.segmentHeight);
        ctx.stroke();
        ctx.restore();
    }
    paintHint(ctx, now) {
        const src = this.layout.tubes[this.hint.from];
        const tgt = this.layout.tubes[this.hint.to];
        if (!src || !tgt) return;
        const sx = src.x;
        const sy = src.y - src.height - 12;
        const tx = tgt.x;
        const ty = tgt.y - tgt.height - 12;
        const mx = (sx + tx) / 2;
        const my = Math.min(sy, ty) - Math.max(36, Math.abs(tx - sx) * 0.25);
        ctx.save();
        ctx.strokeStyle = this.palette.accent;
        ctx.fillStyle = this.palette.accent;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 7]);
        ctx.lineDashOffset = this.reducedMotion ? 0 : -now * 0.03;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.quadraticCurveTo(mx, my, tx, ty - 6);
        ctx.stroke();
        ctx.setLineDash([]);
        const ang = Math.atan2(ty - 6 - my, tx - mx);
        ctx.translate(tx, ty - 4);
        ctx.rotate(ang);
        ctx.beginPath();
        ctx.moveTo(2, 0);
        ctx.lineTo(-9, -5.5);
        ctx.lineTo(-9, 5.5);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
    }
    paintParticles(ctx, dt) {
        if (this.particles.length === 0) return;
        const step = dt * 60;
        ctx.save();
        for (let i = this.particles.length - 1; i >= 0; i--) {
            const q = this.particles[i];
            q.x += q.vx * step;
            q.y += q.vy * step;
            q.vy += 0.16 * step;
            q.life -= 0.012 * step;
            if (q.life <= 0 || q.y > this.height + 20) {
                this.particles.splice(i, 1);
                continue;
            }
            ctx.globalAlpha = Math.min(1, q.life * 1.6);
            ctx.fillStyle = q.color;
            ctx.beginPath();
            ctx.arc(q.x, q.y, q.r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.restore();
    }
}