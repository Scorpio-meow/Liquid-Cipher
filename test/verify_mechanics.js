import { readFileSync } from 'fs';
import { APP_CONFIG, EXACT_SOLVER_POLICY, HINT_SOLVER_POLICY, MECHANIC_POLICY } from '../src/core/constants.js';
import {
    applyMove,
    cloneBoard,
    countBuriedLayers,
    evaluatePour,
    getLockRemaining,
    hasAnyLegalMove,
    isBoardSolved
} from '../src/core/board.js';
import { getLevelParams } from '../src/core/difficulty.js';
import { generateLevel } from '../src/core/generator.js';
import { hash32 } from '../src/core/hash.js';
import { createPRNG } from '../src/core/prng.js';
import { GameSession, computeRank } from '../src/core/session.js';
import { getValidMoves, solveExact, solveHint } from '../src/core/solver.js';
import { captureMechanics, describeMechanicChanges, describeMechanics, describeTube } from '../src/core/describe.js';
import { runTask } from '../src/core/tasks.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
console.log('--- 正在執行隱藏液層、鎖定試管與公平評級測試 ---');
{
    const golden = JSON.parse(readFileSync(new URL('./fixtures/early_levels.json', import.meta.url), 'utf-8'));
    for (let level = 1; level < MECHANIC_POLICY.hiddenFromLevel; level++) {
        const def = generateLevel(level);
        const expected = golden[level];
        assert(def.derivedSeed === expected.seed, `第 ${level} 關種子必須與舊版相同`);
        assert(def.knownOptimalSteps === expected.steps, `第 ${level} 關最少步數必須與舊版相同`);
        const fingerprint = hash32(JSON.stringify([def.capacity, def.initialBoard, def.tubeShapes]));
        assert(fingerprint === expected.hash, `第 ${level} 關盤面與管型必須與舊版相同`);
        assert(def.locks === null && def.hiddenLayers === null, `第 ${level} 關不應出現新機制`);
    }
    console.log('✓ 第 1 ~ 29 關盤面、管型與最少步數與舊版完全相同');
}
{
    let previous = null;
    for (let level = 1; level <= 1000; level++) {
        const p = getLevelParams(level);
        assert(p.hiddenTubeCount <= p.colorCount, `第 ${level} 關隱藏試管數不可超過顏色數`);
        assert(p.lockThresholds.length < p.colorCount, `第 ${level} 關不可鎖住全部試管`);
        assert(p.lockThresholds.every(n => n >= 1 && n < p.colorCount), `第 ${level} 關解鎖門檻必須可達成`);
        if (previous) {
            assert(p.hiddenTubeCount >= previous.hiddenTubeCount, `第 ${level} 關隱藏試管數不可遞減`);
            assert(p.lockThresholds.length >= previous.lockThresholds.length, `第 ${level} 關鎖定試管數不可遞減`);
        }
        previous = p;
    }
    const at = level => getLevelParams(level);
    assert(at(29).hiddenTubeCount === 0 && at(30).hiddenTubeCount > 0, '隱藏液層必須從第 30 關開始');
    assert(at(59).lockThresholds.length === 0 && at(60).lockThresholds.length === 1, '鎖定試管必須從第 60 關開始');
    assert(at(149).colorCount === 12 && at(430).hiddenTubeCount > at(149).hiddenTubeCount, '顏色數到頂後隱藏液層必須繼續增加');
    assert(at(600).lockThresholds.length > at(149).lockThresholds.length, '顏色數到頂後鎖定試管必須繼續增加');
    assert(at(800).hiddenTubeCount > 0 && getLevelParams(800, 1).hiddenTubeCount === 0, '舊版生成器參數不含新機制');
    console.log('✓ 新機制隨關卡逐步引入且不遞減 (L = 1 ~ 1000)');
}
{
    const locks = [0, 0, 1, 0];
    const board = [['crimson', 'cobalt'], ['cobalt', 'crimson'], ['solar', 'solar'], []];
    assert(same(getLockRemaining([['crimson', 'crimson'], ['cobalt'], ['solar', 'cobalt'], []], 2, locks), [0, 0, 0, 0]), '完成 1 支後應解鎖');
    const mixed = [['crimson', 'cobalt'], ['cobalt', 'crimson'], ['solar', 'emerald'], ['emerald', 'solar'], []];
    const mixedLocks = [0, 0, 1, 0, 0];
    assert(same(getLockRemaining(mixed, 2, mixedLocks), [0, 0, 1, 0, 0]), '尚未完成時應維持鎖定');
    assert(evaluatePour(mixed, 2, 2, 4, mixedLocks).reason === 'source-locked', '不可從鎖定試管倒出');
    assert(evaluatePour(mixed, 2, 0, 2, mixedLocks).reason === 'target-locked', '不可倒入鎖定試管');
    assert(evaluatePour(mixed, 2, 0, 4, mixedLocks).ok, '未鎖定的試管照常操作');
    assert(evaluatePour(mixed, 2, 2, 4).ok, '沒有鎖定資料時規則不變');
    assert(getValidMoves(mixed, 2, mixedLocks).every(m => m.from !== 2 && m.to !== 2), '求解器不可使用鎖定試管');
    assert(getValidMoves(board, 2, null).length > 0, '沒有鎖定時可列舉合法步');
    const blocked = [['crimson', 'cobalt'], ['cobalt', 'crimson'], ['solar']];
    assert(hasAnyLegalMove([['crimson', 'cobalt'], ['cobalt', 'crimson'], []], 2, [0, 0, 0]), '有空管時不算卡關');
    assert(!hasAnyLegalMove([['crimson', 'cobalt'], ['cobalt', 'crimson'], []], 2, [0, 0, 1]), '唯一空管被鎖住時必須判定卡關');
    assert(!hasAnyLegalMove(blocked, 2, [0, 0, 1]), '鎖定試管不可被當成可用步');
    console.log('✓ 鎖定規則、合法步與卡關判定驗證通過');
}
function referenceSolve(board, capacity, locks) {
    const keyOf = b => JSON.stringify(b);
    let frontier = [board];
    const visited = new Set([keyOf(board)]);
    for (let depth = 0; frontier.length > 0; depth++) {
        const nextFrontier = [];
        for (const current of frontier) {
            if (isBoardSolved(current, capacity)) return depth;
            for (let from = 0; from < board.length; from++) {
                for (let to = 0; to < board.length; to++) {
                    const check = evaluatePour(current, capacity, from, to, locks);
                    if (!check.ok) continue;
                    const next = applyMove(current, check.move);
                    const key = keyOf(next);
                    if (visited.has(key)) continue;
                    visited.add(key);
                    nextFrontier.push(next);
                }
            }
        }
        frontier = nextFrontier;
    }
    return -1;
}
{
    const colors = ['crimson', 'cobalt', 'solar', 'emerald'];
    let solvable = 0;
    let unsolvable = 0;
    let harder = 0;
    for (let seed = 1; seed <= 60; seed++) {
        const prng = createPRNG(seed);
        const pool = prng.shuffle(colors.flatMap(c => [c, c, c]));
        const board = colors.map((_, i) => pool.slice(i * 3, i * 3 + 3));
        board.push([], []);
        if (seed % 3 === 0) board.pop();
        const locks = board.map(() => 0);
        locks[prng.nextInt(0, 3)] = prng.nextInt(1, 2);
        const expected = referenceSolve(board, 3, locks);
        const actual = solveExact(board, 3, EXACT_SOLVER_POLICY, locks);
        assert(actual.steps === expected, `種子 ${seed} 含鎖定的最少步數應為 ${expected}，求解器回報 ${actual.steps}`);
        if (expected === -1) {
            assert(actual.status === 'unsolvable', `種子 ${seed} 必須回報無解`);
            unsolvable++;
            continue;
        }
        solvable++;
        const free = solveExact(board, 3, EXACT_SOLVER_POLICY);
        assert(free.steps <= actual.steps, '加上鎖定後最少步數不可變少');
        if (free.steps < actual.steps) harder++;
    }
    assert(solvable > 0 && unsolvable > 0 && harder > 0, '樣本必須同時涵蓋可解、無解與步數增加的盤面');
    console.log(`✓ 含鎖定的 BFS 與獨立參考解一致 (可解 ${solvable}、無解 ${unsolvable}、因鎖定而增加步數 ${harder})`);
}
function playPath(def) {
    const session = new GameSession(() => 0);
    session.load(def, null);
    for (const move of def.optimalPath) {
        const before = session.lockRemaining;
        assert(before[move.from] === 0 && before[move.to] === 0, `第 ${def.level} 關最短路徑不可使用鎖定試管`);
        assert(session.pour(move.from, move.to).ok, `第 ${def.level} 關最短路徑每一步都必須合法`);
    }
    return session;
}
for (const level of [30, 60, 120, 200, 350, 600]) {
    const params = getLevelParams(level);
    const def = generateLevel(level);
    assert(same(def, generateLevel(level)), `第 ${level} 關重複生成必須完全相同`);
    assert(def.solverProof.optimalityProven, `第 ${level} 關必須具備最優性證明`);
    assert(def.hiddenLayers.filter(n => n > 0).length === params.hiddenTubeCount, `第 ${level} 關隱藏試管數不符`);
    def.hiddenLayers.forEach((count, i) => {
        assert(count === 0 || count === countBuriedLayers(def.initialBoard[i]), `第 ${level} 關頂層必須可見，其餘隱藏`);
    });
    const thresholds = (def.locks ?? []).filter(n => n > 0).sort((a, b) => a - b);
    assert(same(thresholds, params.lockThresholds), `第 ${level} 關鎖定門檻不符`);
    (def.locks ?? []).forEach((n, i) => assert(n === 0 || def.initialBoard[i].length > 0, '只鎖定裝有液體的試管'));
    const session = playPath(def);
    assert(session.isSolved && session.rank === 'S', `第 ${level} 關依最短路徑必須以 S 通關`);
    assert(session.hiddenLayers.every(n => n === 0), `第 ${level} 關通關後所有液層必須已揭曉`);
    assert(session.lockRemaining.every(n => n === 0), `第 ${level} 關通關後所有試管必須已解鎖`);
}
console.log('✓ 各階段關卡可重現、依最短路徑可通關且機制數量正確');
{
    const def = generateLevel(200);
    const path = def.optimalPath;
    const session = new GameSession(() => 0);
    session.load(def, null);
    let step = 0;
    while (same(session.hiddenLayers, def.hiddenLayers)) session.pour(path[step].from, path[step++].to);
    const revealed = [...session.hiddenLayers];
    assert(revealed.some((n, i) => n < def.hiddenLayers[i]), '倒走頂層後必須揭曉下一層');
    session.undo();
    assert(same(session.hiddenLayers, revealed), '復原後已揭曉的液層必須維持揭曉');
    const restored = new GameSession(() => 0);
    const snapshot = JSON.parse(JSON.stringify(session.snapshot()));
    assert(restored.load(def, snapshot), '含新機制的快照必須可還原');
    assert(same(restored.hiddenLayers, revealed), '還原後必須保留已復原步數揭曉的液層');
    const forged = { ...snapshot, hiddenLayers: snapshot.hiddenLayers.map(() => 9) };
    const guarded = new GameSession(() => 0);
    guarded.load(def, forged);
    assert(guarded.hiddenLayers.every((n, i) => n <= def.hiddenLayers[i]), '不合法的揭曉資料必須被忽略');
    session.restart();
    assert(same(session.hiddenLayers, revealed), '重置後已揭曉的液層必須維持揭曉');
    while (session.lockRemaining.some(n => n > 0)) {
        const done = session.moves;
        session.pour(path[done].from, path[done].to);
    }
    const unlockedAt = session.moves;
    const before = captureMechanics(session);
    session.undo();
    assert(session.lockRemaining.some(n => n > 0), '復原到完成前必須重新鎖定');
    assert(describeMechanicChanges(before, session).some(text => text.includes('重新鎖定')), '重新鎖定必須有播報文字');
    const lockedId = session.lockRemaining.findIndex(n => n > 0);
    const target = session.board.findIndex((_, i) => i !== lockedId);
    assert(session.pour(target, lockedId).reason === 'target-locked', '重新鎖定後不可倒入');
    session.redo();
    assert(session.moves === unlockedAt && session.lockRemaining[lockedId] === 0, '重做後必須再次解鎖');
    const locked = new GameSession(() => 0);
    const illegal = { from: def.locks.findIndex(n => n > 0), to: def.initialBoard.length - 1, amount: 1, colorId: 'crimson' };
    assert(!locked.load(def, { ...snapshot, history: [illegal], redo: [] }), '使用鎖定試管的快照必須被拒絕');
    console.log('✓ 揭曉不可逆、復原重新鎖定與快照還原驗證通過');
}
{
    const def = generateLevel(200);
    let board = cloneBoard(def.initialBoard);
    for (let i = 0; i < 3; i++) {
        const hint = runTask('SOLVE_HINT', { board, capacity: def.capacity, locks: def.locks });
        assert(hint.status === 'solved', '提示必須在鎖定規則下有解');
        assert(hint.remainingSteps === def.knownOptimalSteps - i, '依提示操作時剩餘步數必須逐步遞減');
        assert(evaluatePour(board, def.capacity, hint.move.from, hint.move.to, def.locks).ok, '提示步必須合法');
        board = applyMove(board, hint.move);
    }
    const trapped = [['crimson', 'cobalt'], ['cobalt', 'crimson'], ['solar', 'solar'], []];
    assert(solveHint(trapped, 2, HINT_SOLVER_POLICY, [0, 0, 0, 2]).status === 'unsolvable', '唯一空管鎖死時提示必須回報無解');
    assert(solveHint(trapped, 2, HINT_SOLVER_POLICY).status === 'solved', '同盤面沒有鎖定時可解');
    console.log('✓ 提示納入鎖定狀態並以真實盤面計算');
}
{
    const def = generateLevel(200);
    const session = new GameSession(() => 0);
    session.load(def, null);
    const hiddenId = def.hiddenLayers.findIndex((n, i) => n > 0 && def.locks[i] === 0);
    const text = describeTube(session, hiddenId);
    assert(text.includes(`未知 ${def.hiddenLayers[hiddenId]} 格`), '隱藏液層只能播報為未知');
    const lockedId = def.locks.findIndex(n => n > 0);
    assert(describeTube(session, lockedId).includes(`再完成 ${def.locks[lockedId]} 支試管解鎖`), '鎖定試管必須播報解鎖條件');
    assert(describeTube(session, def.initialBoard.length - 1).includes('空的'), '空管必須播報為空');
    assert(describeMechanics(session).length === 1 + def.locks.filter(n => n > 0).length, '開局必須播報隱藏與鎖定資訊');
    const before = captureMechanics(session);
    while (same(session.hiddenLayers, before.hiddenLayers)) {
        const move = def.optimalPath[session.moves];
        session.pour(move.from, move.to);
    }
    assert(describeMechanicChanges(before, session).some(t => t.includes('露出')), '揭曉液層必須有播報文字');
    console.log('✓ 螢幕閱讀器播報文字不洩漏隱藏液層');
}
{
    assert(computeRank(10, 10, 0) === 'S', '沒用提示且最少步數為 S');
    assert(computeRank(10, 10, 1) === 'A', '用過提示最高只能得 A');
    assert(computeRank(13, 10, 5) === 'A' && computeRank(14, 10, 1) === 'B', '用過提示時 A 與 B 的步數門檻不變');
    assert(computeRank(10, null, 1) === null, '最少步數未證明時不評級');
    const session = new GameSession(() => 0);
    const def = generateLevel(1);
    session.load(def, null);
    session.recordHintUsed();
    for (const move of def.optimalPath) session.pour(move.from, move.to);
    assert(session.isSolved && session.rank === 'A', '全程最少步數但用過提示必須為 A');
    session.restart();
    for (const move of def.optimalPath) session.pour(move.from, move.to);
    assert(session.rank === 'S', '重置後重新計算提示次數');
    console.log('✓ 公平評級驗證通過');
}
assert(APP_CONFIG.schemaVersion === 2, '存檔 schema 未升級，舊存檔可直接讀取');
console.log('所有新機制測試全部成功！');
