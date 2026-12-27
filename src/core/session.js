import { APP_CONFIG, RANK_POLICY } from './constants.js';
import {
    applyMoveInPlace,
    clampHiddenLayers,
    cloneBoard,
    countCompletedTubes,
    evaluatePour,
    getLockRemaining,
    hasAnyLegalMove,
    isBoardSolved,
    isWellFormedTubeCounts,
    revertMoveInPlace
} from './board.js';
import { Stopwatch } from './stopwatch.js';
export function computeRank(moves, optimal, hintsUsed = 0) {
    if (optimal === null) return null;
    if (moves <= optimal && hintsUsed === 0) return 'S';
    if (moves <= optimal + getRankAMaxOver(optimal)) return 'A';
    return 'B';
}
export function getRankAMaxOver(optimal) {
    return Math.max(RANK_POLICY.rankAMinOver, Math.ceil(optimal / RANK_POLICY.rankAStepsPerExtra));
}
function isMoveShape(move) {
    return !!move && Number.isInteger(move.from) && Number.isInteger(move.to)
        && Number.isInteger(move.amount) && typeof move.colorId === 'string';
}
export function getResumeGeneratorVersion(snapshot) {
    const hasProgress = !!snapshot && (snapshot.history?.length > 0 || snapshot.redo?.length > 0 || !!snapshot.beforeRestart);
    if (!hasProgress) return APP_CONFIG.generatorVersion;
    const version = snapshot.generatorVersion;
    return Number.isInteger(version) && version >= 1 ? Math.min(version, APP_CONFIG.generatorVersion) : 1;
}
function replayMoves(levelDef, moves, onStep = () => {}) {
    const board = cloneBoard(levelDef.initialBoard);
    for (const move of moves) {
        if (!isMoveShape(move)) return null;
        const check = evaluatePour(board, levelDef.capacity, move.from, move.to, levelDef.locks ?? null);
        if (!check.ok || check.move.amount !== move.amount) return null;
        applyMoveInPlace(board, check.move);
        onStep(board);
    }
    return board;
}
function isReplayable(levelDef, { history, redo }) {
    return Array.isArray(history) && Array.isArray(redo) && replayMoves(levelDef, [...history, ...[...redo].reverse()]) !== null;
}
function toElapsedMs(value) {
    return Number.isFinite(value) && value >= 0 ? value : 0;
}
const copyMoves = moves => moves.map(m => ({ ...m }));
export class GameSession extends EventTarget {
    constructor(now) {
        super();
        this.levelDef = null;
        this.board = [];
        this.hiddenLayers = [];
        this.history = [];
        this.redoStack = [];
        this.restartPoint = null;
        this.hintsUsed = 0;
        this.stopwatch = new Stopwatch(now);
        this.version = 0;
    }
    get capacity() {
        return this.levelDef ? this.levelDef.capacity : 0;
    }
    get level() {
        return this.levelDef ? this.levelDef.level : 0;
    }
    get locks() {
        return this.levelDef ? this.levelDef.locks ?? null : null;
    }
    get lockRemaining() {
        return getLockRemaining(this.board, this.capacity, this.locks);
    }
    get moves() {
        return this.history.length;
    }
    get optimalSteps() {
        return this.levelDef ? this.levelDef.knownOptimalSteps : null;
    }
    get isSolved() {
        return !!this.levelDef && isBoardSolved(this.board, this.capacity);
    }
    get isStuck() {
        return !!this.levelDef && !this.isSolved && !hasAnyLegalMove(this.board, this.capacity, this.locks);
    }
    get completedTubes() {
        return countCompletedTubes(this.board, this.capacity);
    }
    get canUndo() {
        return this.history.length > 0 || this.restartPoint !== null;
    }
    get canRedo() {
        return this.redoStack.length > 0;
    }
    get rank() {
        return computeRank(this.moves, this.optimalSteps, this.hintsUsed);
    }
    emit(reason) {
        this.dispatchEvent(new CustomEvent('change', { detail: { reason } }));
    }
    bumpVersion() {
        this.version++;
    }
    load(levelDef, snapshot) {
        this.levelDef = levelDef;
        const restored = snapshot ? this.tryRestore(levelDef, snapshot) : false;
        if (!restored) {
            this.board = cloneBoard(levelDef.initialBoard);
            this.hiddenLayers = this.createHiddenLayers(levelDef);
            this.history = [];
            this.redoStack = [];
            this.restartPoint = null;
            this.hintsUsed = 0;
            this.stopwatch.reset();
        }
        this.bumpVersion();
        this.emit('load');
        return restored;
    }
    createHiddenLayers(levelDef) {
        return levelDef.hiddenLayers ? [...levelDef.hiddenLayers] : levelDef.initialBoard.map(() => 0);
    }
    tryRestore(levelDef, snapshot) {
        if (snapshot.level !== levelDef.level || snapshot.derivedSeed !== levelDef.derivedSeed) return false;
        if (!Array.isArray(snapshot.history) || !Array.isArray(snapshot.redo)) return false;
        let hiddenLayers = this.createHiddenLayers(levelDef);
        const board = replayMoves(levelDef, snapshot.history, (step) => {
            hiddenLayers = clampHiddenLayers(step, hiddenLayers);
        });
        if (!board) return false;
        if (isWellFormedTubeCounts(snapshot.hiddenLayers, levelDef.initialBoard, tube => tube.length)) {
            hiddenLayers = hiddenLayers.map((count, i) => Math.min(count, snapshot.hiddenLayers[i]));
        }
        const { beforeRestart } = snapshot;
        this.board = board;
        this.hiddenLayers = hiddenLayers;
        this.history = copyMoves(snapshot.history);
        this.redoStack = isReplayable(levelDef, snapshot) ? copyMoves(snapshot.redo) : [];
        this.restartPoint = beforeRestart && isReplayable(levelDef, beforeRestart)
            ? { history: copyMoves(beforeRestart.history), redo: copyMoves(beforeRestart.redo), elapsedMs: toElapsedMs(beforeRestart.elapsedMs) }
            : null;
        this.hintsUsed = Number.isInteger(snapshot.hintsUsed) && snapshot.hintsUsed >= 0 ? snapshot.hintsUsed : 0;
        this.stopwatch.reset(toElapsedMs(snapshot.elapsedMs));
        return true;
    }
    snapshot() {
        if (!this.levelDef) return null;
        return {
            level: this.levelDef.level,
            derivedSeed: this.levelDef.derivedSeed,
            generatorVersion: this.levelDef.generatorVersion,
            history: copyMoves(this.history),
            redo: copyMoves(this.redoStack),
            beforeRestart: this.restartPoint && {
                history: copyMoves(this.restartPoint.history),
                redo: copyMoves(this.restartPoint.redo),
                elapsedMs: Math.round(this.restartPoint.elapsedMs)
            },
            hiddenLayers: [...this.hiddenLayers],
            elapsedMs: Math.round(this.stopwatch.elapsedMs),
            hintsUsed: this.hintsUsed
        };
    }
    previewPour(from, to) {
        return evaluatePour(this.board, this.capacity, from, to, this.locks);
    }
    pour(from, to) {
        if (this.isSolved) return { ok: false, reason: 'level-solved' };
        const check = this.previewPour(from, to);
        if (!check.ok) return check;
        applyMoveInPlace(this.board, check.move);
        this.revealExposedLayers();
        this.history.push(check.move);
        this.redoStack = [];
        this.stopwatch.start();
        if (this.isSolved) this.stopwatch.pause();
        this.bumpVersion();
        this.emit('pour');
        return check;
    }
    revealExposedLayers() {
        this.hiddenLayers = clampHiddenLayers(this.board, this.hiddenLayers);
    }
    undo() {
        if (!this.canUndo || this.isSolved) return null;
        if (this.history.length === 0) return this.undoRestart();
        const move = this.history.pop();
        revertMoveInPlace(this.board, move);
        this.redoStack.push(move);
        this.bumpVersion();
        this.emit('undo');
        return move;
    }
    undoRestart() {
        const { history, redo, elapsedMs } = this.restartPoint;
        this.board = replayMoves(this.levelDef, history);
        this.revealExposedLayers();
        this.history = history;
        this.redoStack = redo;
        this.restartPoint = null;
        this.stopwatch.reset(elapsedMs + this.stopwatch.elapsedMs);
        if (history.length > 0) this.stopwatch.start();
        this.bumpVersion();
        this.emit('undo');
        return { isRestartUndone: true };
    }
    redo() {
        if (!this.canRedo || this.isSolved) return null;
        const move = this.redoStack.pop();
        applyMoveInPlace(this.board, move);
        this.revealExposedLayers();
        this.history.push(move);
        this.stopwatch.start();
        if (this.isSolved) this.stopwatch.pause();
        this.bumpVersion();
        this.emit('redo');
        return move;
    }
    restart({ keepHints = false } = {}) {
        if (!this.levelDef) return;
        if (this.isSolved) {
            this.restartPoint = null;
            if (!keepHints) this.hintsUsed = 0;
        } else if (this.history.length > 0 || (this.canRedo && !this.restartPoint)) {
            this.restartPoint = { history: this.history, redo: this.redoStack, elapsedMs: this.stopwatch.elapsedMs };
        }
        this.board = cloneBoard(this.levelDef.initialBoard);
        this.history = [];
        this.redoStack = [];
        this.stopwatch.reset();
        this.bumpVersion();
        this.emit('restart');
    }
    recordHintUsed() {
        this.hintsUsed++;
        this.emit('hint');
    }
    setClockActive(active) {
        if (!active) {
            this.stopwatch.pause();
        } else if (this.moves > 0 && !this.isSolved) {
            this.stopwatch.start();
        }
    }
}