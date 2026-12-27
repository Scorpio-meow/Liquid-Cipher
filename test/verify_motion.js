import { RENDER_CONFIG } from '../src/core/constants.js';
import { computeStageLayout } from '../src/render/layout.js';
import { chordCenter, liquidDepth, poseAt } from '../src/render/pourMotion.js';
import { StageRenderer, interpolateLevel } from '../src/render/stage.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const near = (a, b, tolerance) => Math.abs(a - b) <= tolerance;
const SHAPES = ['cylinder', 'erlenmeyer', 'bulb', 'funnel', 'hourglass'];
const VIEWS = [[1064, 535], [944, 440], [343, 562], [288, 319], [812, 215], [536, 145], [288, 240]];
console.log('--- 正在執行倒液動畫與重畫測試 ---');
{
    for (const [width, height] of VIEWS) {
        for (const count of [5, 9, 14]) {
            const shapes = Array.from({ length: count }, (_, i) => SHAPES[i % SHAPES.length]);
            const layout = computeStageLayout(count, shapes, width, height, 4);
            for (let from = 0; from < count; from++) {
                for (let to = 0; to < count; to++) {
                    if (from === to) continue;
                    const pour = { from, to, amount: 2, sourceUnits: 3, capacity: 4, startLift: layout.lift * 0.4 };
                    const tube = layout.tubes[from];
                    const target = layout.tubes[to];
                    const hasSideRoom = Math.max(target.x, width - target.x) >= Math.hypot(tube.width, tube.height) + target.width * 0.06;
                    const start = poseAt(layout, pour, 0);
                    assert(near(start.y, tube.y - tube.height - pour.startLift, 0.01) && start.angle === 0, '動畫起點必須接續目前的抬升量');
                    const end = poseAt(layout, pour, 1);
                    assert(near(end.x, tube.x, 0.01) && near(end.y, tube.y - tube.height, 0.01) && near(end.angle, 0, 1e-6), '動畫結束必須回到原位');
                    for (let step = 0; step <= 25; step++) {
                        const pose = poseAt(layout, pour, step / 25);
                        for (const [dx, dy] of [[-0.5, 0], [0.5, 0], [-0.5, 1], [0.5, 1]]) {
                            const top = pose.y + dx * tube.width * Math.sin(pose.angle) + dy * tube.height * Math.cos(pose.angle);
                            assert(top >= -0.5, `${width}x${height} 第 ${from + 1} 管倒入第 ${to + 1} 管時超出上緣`);
                            const side = pose.x + dx * tube.width * Math.cos(pose.angle) - dy * tube.height * Math.sin(pose.angle);
                            assert(!hasSideRoom || !pose.isFlowing || (side >= -0.5 && side <= width + 0.5), `${width}x${height} 第 ${from + 1} 管倒入第 ${to + 1} 管時，有足夠空間，倒液途中卻超出左右邊緣`);
                        }
                    }
                }
            }
        }
    }
    console.log(`✓ ${VIEWS.length} 種舞台尺寸的傾斜試管都在上緣之內，左右有空間時也不超出，起點與終點連續`);
}
{
    const [w, h] = [40, 128];
    for (const tilt of [-1.3, -0.9, -0.4, 0, 0.4, 0.9, 1.3]) {
        for (const fraction of [0.05, 0.225, 0.45, 0.675, 0.9]) {
            const depth = liquidDepth(w, h, tilt, fraction);
            let filled = 0;
            const n = 200;
            for (let i = 0; i < n; i++) {
                for (let j = 0; j < n; j++) {
                    const x = ((i + 0.5) / n - 0.5) * w;
                    const y = ((j + 0.5) / n) * h;
                    if (x * Math.sin(tilt) + y * Math.cos(tilt) >= depth) filled++;
                }
            }
            assert(near(filled / (n * n), fraction, 0.01), `傾角 ${tilt} 時液體體積必須維持 ${fraction}`);
        }
    }
    assert(near(chordCenter(w, h, 0, 30), 0, 1e-6), '直立時符號必須置中');
    console.log('✓ 傾斜時液面水平且體積不變');
}
{
    const drain = interpolateLevel({ layers: ['a', 'b', 'b'], units: 3 }, ['a'], 0.5);
    assert(near(drain.units, 2, 1e-9) && drain.layers.length === 3, '液體減少時逐漸下降');
    const fill = interpolateLevel({ layers: ['a'], units: 1 }, ['a', 'b', 'b'], 0.5);
    assert(near(fill.units, 2, 1e-9) && fill.layers.length === 3, '液體增加時逐漸上升');
    const swap = { layers: ['a', 'c'], units: 2 };
    assert(interpolateLevel(swap, ['a', 'b'], 0.25).layers[1] === 'c' && interpolateLevel(swap, ['a', 'b'], 0.75).layers[1] === 'b', '內容不同時先排空再注入');
    console.log('✓ 原地升降的液面變化正確');
}
function createStage({ reducedMotion = false } = {}) {
    let pending = null;
    let clock = 0;
    let drawn = 0;
    const rotations = [];
    const ctx = new Proxy({}, {
        get: (target, key) => {
            if (key in target) return target[key];
            if (key === 'createLinearGradient') return () => ({ addColorStop() {} });
            if (key === 'clearRect') return () => { drawn++; };
            if (key === 'rotate') return (angle) => rotations.push(Math.abs(angle));
            return () => {};
        },
        set: (target, key, value) => { target[key] = value; return true; }
    });
    globalThis.document = { documentElement: {} };
    globalThis.window = { devicePixelRatio: 1 };
    globalThis.getComputedStyle = () => ({ getPropertyValue: () => '#ffffff' });
    globalThis.requestAnimationFrame = (fn) => { pending = fn; return 1; };
    globalThis.cancelAnimationFrame = () => { pending = null; };
    performance.now = () => clock;
    const board = [['crimson', 'cobalt', 'cobalt'], ['cobalt'], []];
    const source = {
        getBoard: () => board,
        getCapacity: () => 4,
        getHiddenLayers: () => [0, 0, 0],
        getLockRemaining: () => [0, 0, 0],
        getColorBlind: () => false
    };
    const stage = new StageRenderer({ getContext: () => ctx, style: {} }, source, { reducedMotion });
    const run = (ms) => {
        const end = clock + ms;
        const before = drawn;
        while (pending && clock < end) {
            const fn = pending;
            pending = null;
            clock += 16;
            fn(clock);
        }
        clock = Math.max(clock, end);
        return drawn - before;
    };
    const pour = (from = 0, to = 1) => {
        const before = { board: board.map(t => [...t]), hiddenLayers: [0, 0, 0], lockRemaining: [0, 0, 0] };
        board[to].push(board[from].pop(), board[from].pop());
        return stage.playPour({ from, to, amount: 2, colorId: 'cobalt' }, before);
    };
    stage.resize(400, 400);
    stage.setLevel(['cylinder', 'cylinder', 'cylinder']);
    run(1000);
    return { stage, run, pour, rotations, isIdle: () => pending === null };
}
const realNow = performance.now;
{
    const { stage, run, isIdle } = createStage();
    assert(isIdle() && run(3000) === 0, '靜止時不可重畫');
    stage.update({ hoverId: null });
    assert(isIdle(), '狀態沒有改變時不可重畫');
    for (const [label, change] of [
        ['選取', () => stage.update({ selectedId: 0 })],
        ['放下', () => stage.update({ selectedId: null })],
        ['游標', () => stage.update({ showFocus: true, focusId: 1 })],
        ['錯誤', () => stage.showError(1)],
        ['封管', () => stage.flashSeal(1)],
        ['提示', () => stage.showHint({ from: 0, to: 1 })],
        ['提示結束', () => stage.clearHint()],
        ['色盲符號與字型', () => stage.invalidate()]
    ]) {
        change();
        assert(run(1500) > 0, `${label}必須重畫`);
        if (label !== '提示') assert(isIdle(), `${label}的動畫結束後必須停止重畫`);
    }
    console.log('✓ 只在有變化時重畫，動畫結束後停止');
}
{
    const { stage, run, pour, isIdle } = createStage();
    pour();
    run(200);
    const { delayMs, lengthMs } = stage.pourTiming;
    assert(near(delayMs, RENDER_CONFIG.pourDurationMs * RENDER_CONFIG.pourFlowStart - 200, 20), '倒液聲起點必須對準液體開始流動');
    assert(near(lengthMs, RENDER_CONFIG.pourDurationMs * RENDER_CONFIG.pourFlowSpan, 0.01), '倒液聲長度必須等於液體流動時間');
    assert(stage.hurryPour() && !stage.hurryPour(), '同一次倒液只加速一次');
    assert(near(stage.pourTiming.lengthMs, lengthMs * RENDER_CONFIG.pourHurryFactor, 0.01), '加速後聲音長度跟著縮短');
    run((RENDER_CONFIG.pourDurationMs - 200) * RENDER_CONFIG.pourHurryFactor + 40);
    assert(!stage.isBusy, '加速後必須提早完成');
    run(1000);
    assert(isIdle(), '倒液結束後必須停止重畫');
    console.log('✓ 倒液可以加速，聲音時間點跟著動畫');
}
{
    const { stage, run, pour, rotations } = createStage({ reducedMotion: true });
    rotations.length = 0;
    pour();
    assert(near(stage.pourTiming.delayMs, 0, 0.01) && stage.pourTiming.lengthMs === RENDER_CONFIG.levelChangeMs, '減少動態時聲音跟著縮短');
    run(RENDER_CONFIG.levelChangeMs + 40);
    assert(!stage.isBusy && Math.max(0, ...rotations) === 0, '減少動態時試管必須留在原地');
    stage.setReducedMotion(false);
    run(1000);
    pour(1, 0);
    run(1000);
    assert(Math.max(...rotations) > 0.5, '關閉減少動態後必須立即恢復傾倒動畫');
    console.log('✓ 減少動態時原地升降，切換設定即時生效');
}
performance.now = realNow;
console.log('所有倒液動畫與重畫測試全部成功！');
