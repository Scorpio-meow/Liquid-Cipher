const CELL_BITS = 4;
const CELL_MASK = 15;
const CODE_BITS = 16;
const LENGTH_MASK = 7;
const RUN_SHIFT = 3;
const TOP_SHIFT = 6;
const COMPLETE_FLAG = 1 << 10;
const INITIAL_NODE_CAPACITY = 4096;
const tubeInfoByCapacity = new Map();
function describeCode(code, capacity) {
    if (code === 0) return 0;
    let length = 0;
    while (length * CELL_BITS < CODE_BITS && (code >>> (length * CELL_BITS)) !== 0) length++;
    const top = (code >>> ((length - 1) * CELL_BITS)) & CELL_MASK;
    let run = 1;
    while (run < length && ((code >>> ((length - 1 - run) * CELL_BITS)) & CELL_MASK) === top) run++;
    const complete = run === capacity ? COMPLETE_FLAG : 0;
    return length | (run << RUN_SHIFT) | (top << TOP_SHIFT) | complete;
}
function getTubeInfo(capacity) {
    let info = tubeInfoByCapacity.get(capacity);
    if (!info) {
        info = new Uint16Array(1 << CODE_BITS);
        for (let code = 1; code < info.length; code++) info[code] = describeCode(code, capacity);
        tubeInfoByCapacity.set(capacity, info);
    }
    return info;
}
function encodeBoard(board, capacity) {
    if (capacity * CELL_BITS > CODE_BITS) throw new Error(`求解器不支援容量 ${capacity} 的試管`);
    const colorIds = [];
    const codes = new Uint16Array(board.length);
    board.forEach((tube, i) => {
        tube.forEach((color, depth) => {
            let index = colorIds.indexOf(color);
            if (index === -1) index = colorIds.push(color) - 1;
            codes[i] |= (index + 1) << (depth * CELL_BITS);
        });
    });
    if (colorIds.length > CELL_MASK) throw new Error(`求解器最多支援 ${CELL_MASK} 種顏色`);
    return { codes, colorIds };
}
function countCompleted(codes, info) {
    let completed = 0;
    for (let i = 0; i < codes.length; i++) {
        if (info[codes[i]] & COMPLETE_FLAG) completed++;
    }
    return completed;
}
function isSolvedCodes(codes, info) {
    for (let i = 0; i < codes.length; i++) {
        if (codes[i] !== 0 && !(info[codes[i]] & COMPLETE_FLAG)) return false;
    }
    return true;
}
function collectMoves(codes, info, capacity, unlockAt, completed, out) {
    const tubeCount = codes.length;
    let count = 0;
    for (let from = 0; from < tubeCount; from++) {
        const source = info[codes[from]];
        if (source === 0 || (source & COMPLETE_FLAG) || unlockAt[from] > completed) continue;
        const run = (source >>> RUN_SHIFT) & LENGTH_MASK;
        const top = (source >>> TOP_SHIFT) & CELL_MASK;
        const isMonochrome = run === (source & LENGTH_MASK);
        let seenEmptyTarget = false;
        for (let to = 0; to < tubeCount; to++) {
            if (from === to || unlockAt[to] > completed) continue;
            const target = info[codes[to]];
            const space = capacity - (target & LENGTH_MASK);
            if (space === 0) continue;
            if (target === 0) {
                if (isMonochrome || seenEmptyTarget) continue;
                seenEmptyTarget = true;
            } else if (((target >>> TOP_SHIFT) & CELL_MASK) !== top) {
                continue;
            }
            out[count++] = from | (to << 8) | (Math.min(run, space) << 16) | (top << 20);
        }
    }
    return count;
}
function unpackMove(packed, colorIds) {
    return {
        from: packed & 255,
        to: (packed >>> 8) & 255,
        amount: (packed >>> 16) & CELL_MASK,
        colorId: colorIds[(packed >>> 20) - 1]
    };
}
function applyPackedMove(codes, info, packed) {
    const from = packed & 255;
    const to = (packed >>> 8) & 255;
    const amount = (packed >>> 16) & CELL_MASK;
    const color = packed >>> 20;
    const fromLength = info[codes[from]] & LENGTH_MASK;
    const toLength = info[codes[to]] & LENGTH_MASK;
    codes[from] &= (1 << ((fromLength - amount) * CELL_BITS)) - 1;
    for (let i = 0; i < amount; i++) codes[to] |= color << ((toLength + i) * CELL_BITS);
}
function createStateKey(codes, unlockAt, completed, buffer) {
    let size = 0;
    for (let i = 0; i < codes.length; i++) {
        if (unlockAt[i] > completed) continue;
        const code = codes[i];
        let slot = size++;
        while (slot > 0 && buffer[slot - 1] > code) {
            buffer[slot] = buffer[slot - 1];
            slot--;
        }
        buffer[slot] = code;
    }
    return String.fromCharCode.apply(null, buffer.subarray(0, size));
}
function toUnlockThresholds(locks, tubeCount) {
    return locks ? Uint8Array.from(locks) : new Uint8Array(tubeCount);
}
export function getValidMoves(board, capacity, locks = null) {
    const info = getTubeInfo(capacity);
    const { codes, colorIds } = encodeBoard(board, capacity);
    const out = new Int32Array(board.length * board.length);
    const count = collectMoves(codes, info, capacity, toUnlockThresholds(locks, board.length), countCompleted(codes, info), out);
    return Array.from(out.subarray(0, count), packed => unpackMove(packed, colorIds));
}
export function solveExact(initialBoard, capacity, policy, locks = null) {
    const startTime = Date.now();
    const result = (status, path, exploredNodes) => ({
        status,
        optimalityProven: status === 'solved',
        steps: status === 'solved' ? path.length : -1,
        path,
        exploredNodes,
        elapsedMs: Date.now() - startTime
    });
    const info = getTubeInfo(capacity);
    const { codes: initialCodes, colorIds } = encodeBoard(initialBoard, capacity);
    if (isSolvedCodes(initialCodes, info)) {
        return result('solved', [], 1);
    }
    const tubeCount = initialCodes.length;
    const unlockAt = toUnlockThresholds(locks, tubeCount);
    const keyBuffer = new Uint16Array(tubeCount);
    const moveBuffer = new Int32Array(tubeCount * tubeCount);
    const current = new Uint16Array(tubeCount);
    const next = new Uint16Array(tubeCount);
    const parents = [-1];
    const moves = [0];
    const depths = [0];
    let boards = new Uint16Array(INITIAL_NODE_CAPACITY * tubeCount);
    boards.set(initialCodes, 0);
    const visited = new Set([createStateKey(initialCodes, unlockAt, countCompleted(initialCodes, info), keyBuffer)]);
    const tracePath = (index, lastMove) => {
        const path = [unpackMove(lastMove, colorIds)];
        for (let i = index; parents[i] !== -1; i = parents[i]) path.push(unpackMove(moves[i], colorIds));
        return path.reverse();
    };
    let depthLimited = false;
    for (let head = 0; head < parents.length; head++) {
        if (head >= policy.maxNodesPerAttempt) {
            return result('node_limit_exceeded', [], head);
        }
        if (depths[head] >= policy.maxDepth) {
            depthLimited = true;
            continue;
        }
        const offset = head * tubeCount;
        for (let i = 0; i < tubeCount; i++) current[i] = boards[offset + i];
        const moveCount = collectMoves(current, info, capacity, unlockAt, countCompleted(current, info), moveBuffer);
        for (let m = 0; m < moveCount; m++) {
            const move = moveBuffer[m];
            next.set(current);
            applyPackedMove(next, info, move);
            if (isSolvedCodes(next, info)) {
                return result('solved', tracePath(head, move), head + 1);
            }
            const key = createStateKey(next, unlockAt, countCompleted(next, info), keyBuffer);
            if (visited.has(key)) continue;
            visited.add(key);
            const slot = parents.length * tubeCount;
            if (slot + tubeCount > boards.length) {
                const grown = new Uint16Array(boards.length * 2);
                grown.set(boards);
                boards = grown;
            }
            boards.set(next, slot);
            parents.push(head);
            moves.push(move);
            depths.push(depths[head] + 1);
        }
    }
    return result(depthLimited ? 'depth_exceeded' : 'unsolvable', [], parents.length);
}
export function solveHint(board, capacity, policy, locks = null) {
    const res = solveExact(board, capacity, policy, locks);
    return {
        status: res.status,
        move: res.path.length > 0 ? res.path[0] : null,
        remainingSteps: res.steps
    };
}
