import { APP_CONFIG, EXACT_SOLVER_POLICY, REAGENTS } from './constants.js';
import { getDailyParams, getLevelParams, assignTubeShapes } from './difficulty.js';
import { deriveDailySeed, deriveLevelSeed } from './hash.js';
import { createPRNG } from './prng.js';
import { solveExact } from './solver.js';
import { countBuriedLayers, countCompletedTubes, isBoardSolved } from './board.js';
import { deriveFallbackDefinition, deriveInfiniteFallbackLevel } from './fallbackLevels.js';
export function validateBoardStructure(board, params) {
    if (board.length !== params.tubeCount) return false;
    const colorCounts = new Map();
    let emptyCount = 0;
    for (const tube of board) {
        if (tube.length === 0) {
            emptyCount++;
            continue;
        }
        if (tube.length > params.capacity) return false;
        for (const c of tube) {
            colorCounts.set(c, (colorCounts.get(c) || 0) + 1);
        }
    }
    if (emptyCount !== params.emptyTubeCount) return false;
    if (colorCounts.size !== params.colorCount) return false;
    for (const [, count] of colorCounts) {
        if (count !== params.capacity) return false;
    }
    if (isBoardSolved(board, params.capacity)) return false;
    return true;
}
export function generateCandidateBoard(params, prng) {
    const selectedColorIds = REAGENTS.slice(0, params.colorCount).map(r => r.id);
    const pool = [];
    for (const id of selectedColorIds) {
        for (let i = 0; i < params.capacity; i++) {
            pool.push(id);
        }
    }
    prng.shuffle(pool);
    const board = [];
    for (let i = 0; i < params.colorCount; i++) {
        const tube = [];
        for (let j = 0; j < params.capacity; j++) {
            tube.push(pool.pop());
        }
        board.push(tube);
    }
    for (let i = 0; i < params.emptyTubeCount; i++) {
        board.push([]);
    }
    return board;
}
function pickFilledTubes(board, count, prng) {
    const filled = board.map((_, i) => i).filter(i => board[i].length > 0);
    return prng.shuffle(filled).slice(0, count);
}
function assignLocks(board, params, prng) {
    if (params.lockThresholds.length === 0) return null;
    const locks = board.map(() => 0);
    pickFilledTubes(board, params.lockThresholds.length, prng).forEach((tubeId, i) => {
        locks[tubeId] = params.lockThresholds[i];
    });
    return locks;
}
function assignHiddenLayers(board, params, prng) {
    if (params.hiddenTubeCount === 0) return null;
    const hiddenLayers = board.map(() => 0);
    for (const tubeId of pickFilledTubes(board, params.hiddenTubeCount, prng)) {
        hiddenLayers[tubeId] = countBuriedLayers(board[tubeId]);
    }
    return hiddenLayers;
}
function searchDefinition(identity, params, policy, deriveSeed) {
    for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
        const derivedSeed = deriveSeed(attempt);
        const prng = createPRNG(derivedSeed);
        const candidateBoard = generateCandidateBoard(params, prng);
        if (!validateBoardStructure(candidateBoard, params)) {
            continue;
        }
        const locks = assignLocks(candidateBoard, params, prng);
        if (locks && countCompletedTubes(candidateBoard, params.capacity) > 0) {
            continue;
        }
        const solveRes = solveExact(candidateBoard, params.capacity, policy, locks);
        if (solveRes.status !== 'solved' || !solveRes.optimalityProven) {
            continue;
        }
        if (solveRes.steps < params.minSteps || solveRes.steps > params.maxSteps) {
            continue;
        }
        const tubeShapes = assignTubeShapes(params, prng);
        return {
            schemaVersion: APP_CONFIG.schemaVersion,
            generatorVersion: APP_CONFIG.generatorVersion,
            ...identity,
            attempt,
            derivedSeed,
            capacity: params.capacity,
            colorCount: params.colorCount,
            tubeCount: params.tubeCount,
            initialBoard: candidateBoard,
            tubeShapes,
            locks,
            hiddenLayers: assignHiddenLayers(candidateBoard, params, prng),
            knownOptimalSteps: solveRes.steps,
            solverProof: {
                algorithm: 'bfs',
                optimalityProven: true,
                exploredNodes: solveRes.exploredNodes,
                maxNodesPolicy: policy.maxNodesPerAttempt
            },
            optimalPath: solveRes.path
        };
    }
    return null;
}
export function generateLevel(level, customPolicy = {}, generatorVersion = APP_CONFIG.generatorVersion) {
    const params = getLevelParams(level, generatorVersion);
    const policy = { ...EXACT_SOLVER_POLICY, ...customPolicy };
    const deriveSeed = attempt => deriveLevelSeed(APP_CONFIG.rootSeedPrefix, level, attempt);
    return searchDefinition({ generatorVersion, level }, params, policy, deriveSeed)
        ?? deriveInfiniteFallbackLevel(level);
}
export function generateDailyLevel(date, customPolicy = {}) {
    const params = getDailyParams(date);
    const policy = { ...EXACT_SOLVER_POLICY, ...customPolicy };
    const identity = { level: params.level, date };
    const deriveSeed = attempt => deriveDailySeed(APP_CONFIG.dailySeedPrefix, date, attempt);
    return searchDefinition(identity, params, policy, deriveSeed)
        ?? deriveFallbackDefinition(identity, params, deriveSeed(0));
}
