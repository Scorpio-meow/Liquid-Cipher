import { cloneBoard, getTopColorBlock, isTubeComplete } from './board.js';
import { getReagentById } from './color.js';
function toRuns(tube, hiddenCount) {
    const runs = [];
    for (let i = tube.length - 1; i >= 0; i--) {
        const name = i < hiddenCount ? '未知' : getReagentById(tube[i]).name;
        const last = runs[runs.length - 1];
        if (last && last.name === name) last.units++;
        else runs.push({ name, units: 1 });
    }
    return runs;
}
export function describeTube(session, id) {
    const tube = session.board[id];
    const remaining = session.lockRemaining[id];
    const label = `第 ${id + 1} 管`;
    if (tube.length === 0) return `${label}，空的`;
    if (isTubeComplete(tube, session.capacity)) return `${label}，${getReagentById(tube[0]).name}，已完成`;
    const parts = [label];
    if (remaining > 0) parts.push(`鎖定中，再完成 ${remaining} 支試管解鎖`);
    const runs = toRuns(tube, session.hiddenLayers[id]).map(r => `${r.name} ${r.units} 格`);
    parts.push(`由上到下：${runs.join('、')}`);
    const space = session.capacity - tube.length;
    if (space > 0) parts.push(`還有 ${space} 格空間`);
    return parts.join('，');
}
export function describeMechanics(session) {
    const parts = [];
    const hiddenTubes = session.hiddenLayers.filter(count => count > 0).length;
    if (hiddenTubes > 0) parts.push(`${hiddenTubes} 支試管有隱藏液層`);
    session.lockRemaining.forEach((remaining, id) => {
        if (remaining > 0) parts.push(`第 ${id + 1} 管鎖定，再完成 ${remaining} 支試管解鎖`);
    });
    return parts;
}
export function captureMechanics(session) {
    return { board: cloneBoard(session.board), hiddenLayers: [...session.hiddenLayers], lockRemaining: session.lockRemaining };
}
export function describeMechanicChanges(before, session) {
    const parts = [];
    const remaining = session.lockRemaining;
    session.hiddenLayers.forEach((count, id) => {
        if (count >= before.hiddenLayers[id]) return;
        const top = getTopColorBlock(session.board[id]);
        parts.push(`第 ${id + 1} 管露出${getReagentById(top.color).name} ${top.count} 格`);
    });
    remaining.forEach((count, id) => {
        if (before.lockRemaining[id] > 0 && count === 0) parts.push(`第 ${id + 1} 管已解鎖`);
        else if (before.lockRemaining[id] === 0 && count > 0) parts.push(`第 ${id + 1} 管重新鎖定`);
    });
    return parts;
}
