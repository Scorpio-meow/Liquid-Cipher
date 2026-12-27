import { RENDER_CONFIG } from '../core/constants.js';
import { usableHeight } from './layout.js';
import { mouthWidth } from './shapes.js';
const LIP_INSET = 0.06;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = (t) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
export function flowFraction(p) {
    return clamp((p - RENDER_CONFIG.pourFlowStart) / RENDER_CONFIG.pourFlowSpan, 0, 1);
}
export function liquidDepth(width, height, tilt, fraction) {
    const across = width * Math.abs(Math.sin(tilt));
    const along = height * Math.cos(tilt);
    const long = Math.max(across, along);
    const short = Math.min(across, along);
    const wedge = short / (2 * long);
    let rise;
    if (fraction < wedge) rise = Math.sqrt(2 * long * short * fraction);
    else if (fraction <= 1 - wedge) rise = fraction * long + short / 2;
    else rise = long + short - Math.sqrt(2 * long * short * (1 - fraction));
    return across / 2 + along - rise;
}
export function lipDepth(width, shape, tilt) {
    return (mouthWidth(width, shape) / 2) * Math.abs(Math.sin(tilt));
}
export function chordCenter(width, height, tilt, depth) {
    const sin = Math.sin(tilt);
    const cos = Math.cos(tilt);
    let left = (-width / 2 - depth * sin) / cos;
    let right = (width / 2 - depth * sin) / cos;
    if (Math.abs(sin) > 1e-6) {
        const ends = [(depth * cos) / sin, (depth * cos - height) / sin];
        left = Math.max(left, Math.min(...ends));
        right = Math.min(right, Math.max(...ends));
    }
    return (left + right) / 2;
}
function tiltForFraction(tube, fraction) {
    const air = 1 - fraction;
    const slope = air <= 0.5
        ? (2 * air * tube.height) / tube.width
        : tube.height / (2 * fraction * tube.width);
    return clamp(Math.atan(slope), RENDER_CONFIG.pourMinTiltRad, RENDER_CONFIG.pourMaxTiltRad);
}
function pourSide(layout, source, target) {
    const roomBySide = { 1: target.x, [-1]: layout.width - target.x };
    const nearSide = target.x > source.x ? 1 : -1;
    const isAcross = Math.abs(target.x - source.x) > 1;
    const roomNeeded = Math.hypot(source.width, source.height) + target.width * LIP_INSET;
    if (isAcross && roomBySide[nearSide] >= roomNeeded) return nearSide;
    return roomBySide[1] >= roomBySide[-1] ? 1 : -1;
}
export function poseAt(layout, { from, to, amount, sourceUnits, capacity, startLift }, p) {
    const source = layout.tubes[from];
    const target = layout.tubes[to];
    const { pourFlowStart, pourFlowSpan, pourGapRatio, pourMinGapRatio, edgePadding } = RENDER_CONFIG;
    const flowEnd = pourFlowStart + pourFlowSpan;
    const flow = flowFraction(p);
    const arriving = easeInOut(clamp(p / pourFlowStart, 0, 1));
    const leaving = easeInOut(clamp((p - flowEnd) / (1 - flowEnd), 0, 1));
    const reach = arriving - leaving;
    const side = pourSide(layout, source, target);
    const mouth = mouthWidth(source.width, source.shape) / 2;
    const targetTop = target.y - target.height;
    const gap = clamp(
        targetTop - mouth - source.width / 2 - edgePadding,
        target.height * pourMinGapRatio,
        target.height * pourGapRatio
    );
    const lip = { x: target.x - side * target.width * LIP_INSET, y: targetTop - gap };
    const fraction = ((sourceUnits - amount * flow) / capacity) * (usableHeight(source.height) / source.height);
    const tilt = tiltForFraction(source, fraction);
    const lift = p < flowEnd ? lerp(startLift, layout.lift, arriving) : lerp(layout.lift, 0, leaving);
    return {
        x: lerp(source.x, lip.x - side * mouth * Math.cos(tilt), reach),
        y: lerp(source.y - source.height - lift, lip.y - mouth * Math.sin(tilt), reach),
        angle: side * tilt * reach,
        lift,
        lip,
        side,
        flow,
        isFlowing: p >= pourFlowStart && p < flowEnd
    };
}
