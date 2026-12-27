import { APP_CONFIG, FEEDBACK_CONFIG, WORKER_POLICY } from './core/constants.js';
import { isTubeComplete } from './core/board.js';
import { GameSession, computeRank, getResumeGeneratorVersion } from './core/session.js';
import { SaveStore, countRank, updateRecord } from './core/storage.js';
import { formatDateKey, getCurrentStreak, recordDailyResult, toDateKey } from './core/daily.js';
import { captureMechanics, describeMechanicChanges, describeMechanics, describeTube } from './core/describe.js';
import { SolverClient } from './services/solverClient.js';
import { StageRenderer } from './render/stage.js';
import { SoundSynth } from './audio/soundSynth.js';
import { HudView, StageOverlay, Toaster } from './ui/hud.js';
import { DailyDialog, HelpDialog, IntroDialog, WinDialog } from './ui/dialogs.js';
import { InputController } from './ui/input.js';
import { initPWA } from './pwa.js';
const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
const SOUND_UNLOCK_EVENTS = ['pointerup', 'touchend', 'keydown'];
const POUR_REJECT_MESSAGES = {
    'source-empty': '這支試管是空的',
    'target-full': '目標試管已經滿了',
    'color-mismatch': '頂層顏色不同，不能倒入'
};
const QUEUEABLE_ACTIONS = new Set(['undo', 'redo', 'restart', 'hint', 'daily']);
function getLocalStorage() {
    try {
        return window.localStorage;
    } catch (e) {
        console.warn('無法使用 localStorage，進度不會保存:', e);
        return null;
    }
}
function vibrate(pattern) {
    if ('vibrate' in navigator) navigator.vibrate(pattern);
}
function getToday() {
    return toDateKey(new Date());
}
class App {
    constructor() {
        this.store = new SaveStore(getLocalStorage());
        this.profile = this.store.loadProfile();
        this.daily = this.store.loadDaily();
        this.session = new GameSession(() => performance.now());
        this.sound = new SoundSynth();
        this.sound.setEnabled(this.profile.settings.sound);
        this.solver = new SolverClient(typeof Worker === 'undefined'
            ? null
            : () => new Worker(new URL('./workers/solverWorker.js', import.meta.url), { type: 'module' }));
        this.canvas = document.getElementById('game-canvas');
        this.boardEl = document.getElementById('board');
        this.motionQuery = window.matchMedia(REDUCED_MOTION_QUERY);
        this.renderer = new StageRenderer(this.canvas, {
            getBoard: () => this.session.board,
            getCapacity: () => this.session.capacity,
            getHiddenLayers: () => this.session.hiddenLayers,
            getLockRemaining: () => this.session.lockRemaining,
            getColorBlind: () => this.profile.settings.colorBlind
        }, { reducedMotion: this.motionQuery.matches });
        this.hud = new HudView();
        this.overlay = new StageOverlay();
        this.toast = new Toaster();
        const onClose = () => {
            if (document.activeElement === document.body) this.focusBoard();
            this.announceStage();
        };
        this.help = new HelpDialog({ onClose });
        this.intro = new IntroDialog({ onClose });
        this.dailyDialog = new DailyDialog({
            onClose,
            onStart: (date) => this.openDaily(date),
            onReturn: () => this.returnToMain()
        });
        this.win = new WinDialog({
            onNext: () => {
                this.focusBoard();
                this.stage.openNext();
            },
            onReplay: () => {
                this.focusBoard();
                this.restart();
                this.announceStage();
            }
        });
        this.input = new InputController(this.canvas, this.boardEl, this.renderer, () => this.session.board.length, {
            onTube: (id) => this.handleTube(id),
            onFocus: (id) => this.handleFocus(id),
            onAction: (action, options) => this.handleAction(action, options),
            isBlocked: () => this.isDialogOpen || this.overlay.visible || !this.session.levelDef
        });
        this.stage = null;
        this.prefetch = null;
        this.loadToken = 0;
        this.winTimer = 0;
        this.hintPending = false;
        this.isHintExplained = false;
        this.hintPressedAt = -Infinity;
        this.isUsingKeyboard = true;
        this.stageNews = null;
        this.inputQueue = [];
    }
    get isWinPending() {
        return this.session.isSolved && !this.overlay.visible;
    }
    get isDialogOpen() {
        return this.win.isOpen || this.help.isOpen || this.intro.isOpen || this.dailyDialog.isOpen;
    }
    async init() {
        this.session.addEventListener('change', ({ detail }) => {
            if (detail.reason === 'pour') this.hud.renderAvailability(this.session);
            else this.hud.render(this.session, this.stage);
            this.persist();
        });
        this.hud.renderSettings(this.profile.settings);
        this.renderDailyButton();
        this.input.bind();
        new ResizeObserver(([entry]) => {
            this.renderer.resize(entry.contentRect.width, entry.contentRect.height);
        }).observe(this.boardEl);
        this.bindRepaint();
        for (const type of SOUND_UNLOCK_EVENTS) {
            window.addEventListener(type, () => this.sound.unlock(), { capture: true, passive: true });
        }
        for (const type of ['pointerdown', 'keydown']) {
            window.addEventListener(type, () => { this.isUsingKeyboard = type === 'keydown'; }, { capture: true, passive: true });
        }
        setInterval(() => {
            this.syncResolution();
            if (this.session.stopwatch.running) this.hud.renderTime(this.session.stopwatch.elapsedMs);
        }, 250);
        document.addEventListener('visibilitychange', () => {
            const isVisible = document.visibilityState === 'visible';
            this.session.setClockActive(isVisible);
            this.sound.setActive(isVisible);
            this.renderDailyButton();
            this.persist();
        });
        window.addEventListener('pagehide', () => this.persist());
        initPWA();
        if (this.daily.active && this.daily.session.date === getToday()) {
            await this.openDaily(this.daily.session.date);
        } else {
            await this.returnToMain();
        }
        if (!this.profile.seenHelp) {
            this.profile.seenHelp = true;
            this.saveProfile();
            this.help.openWith({ isFirstVisit: true, sRankCount: countRank(this.profile, 'S') });
        }
    }
    bindRepaint() {
        const repaint = () => this.renderer.invalidate();
        this.motionQuery.addEventListener('change', ({ matches }) => this.renderer.setReducedMotion(matches));
        this.canvas.addEventListener('contextrestored', repaint);
        document.fonts.addEventListener('loadingdone', repaint);
        document.getElementById('web-fonts').addEventListener('load', repaint);
        window.addEventListener('resize', () => this.syncResolution());
    }
    syncResolution() {
        if (this.renderer.dpr !== window.devicePixelRatio) this.renderer.resize(this.boardEl.clientWidth, this.boardEl.clientHeight);
    }
    persist() {
        const snapshot = this.session.snapshot();
        if (snapshot && this.stage.isDaily) {
            const solved = this.session.isSolved;
            this.daily.session = { ...snapshot, date: this.stage.date, solved };
            this.daily.active = !solved;
            this.store.saveDaily(this.daily);
            return;
        }
        if (snapshot) this.profile.session = snapshot;
        this.saveProfile();
    }
    saveProfile() {
        this.store.saveProfile(this.profile);
    }
    renderDailyButton() {
        this.hud.renderDaily(!!this.daily.results[getToday()]);
    }
    createMainStage(level) {
        return {
            isDaily: false,
            name: `第 ${level} 關`,
            hudEyebrow: '關卡',
            hudTitle: String(level),
            nextLabel: '下一關',
            recordScope: '本關',
            getCached: () => this.store.getLevel(level),
            request: (snapshot) => this.requestMainLevel(level, snapshot),
            commit: (def) => {
                this.store.putLevel(def, level);
                this.profile.activeLevel = level;
                this.profile.highestLevel = Math.max(this.profile.highestLevel, level);
                if (this.daily.active) {
                    this.daily.active = false;
                    this.store.saveDaily(this.daily);
                }
            },
            onReady: () => this.prefetchLevel(level + 1),
            record: (result) => updateRecord(this.profile, level, { moves: result.moves, timeMs: result.timeMs, rank: result.rank }),
            describeExtra: () => `累計 ${countRank(this.profile, 'S')} 關拿到 S`,
            openNext: () => this.openStage(this.createMainStage(level + 1), null)
        };
    }
    createDailyStage(date) {
        const [, month, day] = date.split('-').map(Number);
        return {
            isDaily: true,
            date,
            name: `${formatDateKey(date)}每日關卡`,
            hudEyebrow: '每日關卡',
            hudTitle: `${month}/${day}`,
            nextLabel: '回到主線',
            recordScope: '當日',
            getCached: () => this.store.getDailyLevel(date),
            request: () => this.solver.request('GENERATE_DAILY', { date }, WORKER_POLICY.generateTimeoutMs),
            commit: (def) => this.store.putDailyLevel(def),
            onReady: () => {},
            record: (result) => recordDailyResult(this.daily, date, {
                moves: result.moves,
                timeMs: result.timeMs,
                hints: result.hints,
                optimal: result.optimal
            }),
            describeExtra: () => `已連續完成 ${this.daily.streak.count} 天`,
            openNext: () => this.returnToMain()
        };
    }
    requestMainLevel(level, snapshot) {
        const generatorVersion = getResumeGeneratorVersion(snapshot);
        const isPrefetched = this.prefetch?.level === level && generatorVersion === APP_CONFIG.generatorVersion;
        if (isPrefetched) return this.prefetch.promise;
        return this.solver.request('GENERATE_LEVEL', { level, generatorVersion }, WORKER_POLICY.generateTimeoutMs);
    }
    prefetchLevel(level) {
        if (this.store.getLevel(level)) return;
        const promise = this.solver.request('GENERATE_LEVEL', { level }, WORKER_POLICY.generateTimeoutMs);
        this.prefetch = { level, promise };
        promise
            .then((def) => this.store.putLevel(def, this.profile.activeLevel))
            .catch((err) => {
                console.warn(`預先生成第 ${level} 關失敗，屆時再生成:`, err);
                if (this.prefetch && this.prefetch.promise === promise) this.prefetch = null;
            });
    }
    returnToMain() {
        this.persist();
        return this.openStage(this.createMainStage(this.profile.activeLevel), this.profile.session);
    }
    openDaily(date) {
        this.persist();
        if (this.stage?.isDaily && this.stage.date === date && !this.overlay.visible) {
            this.releaseButtonFocus();
            return;
        }
        const saved = this.daily.session;
        return this.openStage(this.createDailyStage(date), saved && saved.date === date ? saved : null);
    }
    async openStage(stage, snapshot) {
        const token = ++this.loadToken;
        clearTimeout(this.winTimer);
        this.releaseButtonFocus();
        this.persist();
        this.inputQueue = [];
        this.stageNews = null;
        this.isHintExplained = false;
        this.renderer.clearHint();
        this.renderer.update({ selectedId: null });
        const cached = stage.getCached();
        if (!cached) this.overlay.showLoading(stage.name);
        try {
            const def = cached ?? await stage.request(snapshot);
            if (token !== this.loadToken) return;
            stage.commit(def);
            this.stage = stage;
            this.session.load(def, snapshot);
            this.renderer.setLevel(def.tubeShapes);
            this.overlay.hide();
            if (stage.isDaily && this.session.isSolved) this.session.restart({ keepHints: true });
            this.stageNews = [
                stage.name,
                `${def.colorCount} 種顏色`,
                `${def.tubeCount} 支試管`,
                ...describeMechanics(this.session)
            ].join('，');
            stage.onReady();
            if (this.session.isSolved) this.showWin(this.recordResult(), false);
            else this.introduceMechanics(def);
            this.announceStage();
        } catch (err) {
            if (token !== this.loadToken) return;
            console.error(`${stage.name}載入失敗:`, err);
            this.overlay.showError(stage.name, () => this.openStage(stage, snapshot));
        }
    }
    announceStage() {
        if (!this.stageNews || this.isDialogOpen || !this.profile.seenHelp) return;
        this.toast.announce(this.stageNews);
        this.stageNews = null;
    }
    introduceMechanics(def) {
        const seen = this.profile.seenMechanics;
        const unseen = [];
        if (def.hiddenLayers && !seen.hidden) unseen.push('hidden');
        if (def.locks && !seen.lock) unseen.push('lock');
        if (unseen.length === 0) return;
        for (const key of unseen) seen[key] = true;
        this.saveProfile();
        this.intro.openFor(unseen);
    }
    openDailyDialog() {
        const today = getToday();
        const result = this.daily.results[today] ?? null;
        const canReturn = this.overlay.visible || this.stage.isDaily;
        const saved = this.daily.session;
        const isInProgress = !!saved && saved.date === today && !saved.solved && saved.history.length > 0;
        this.renderDailyButton();
        this.dailyDialog.openWith({
            date: today,
            result,
            rank: result ? computeRank(result.moves, result.optimal, result.hints) : null,
            streak: getCurrentStreak(this.daily, today),
            bestStreak: this.daily.streak.best,
            startLabel: isInProgress ? '繼續挑戰' : result ? '再玩一次' : '開始挑戰',
            returnLabel: canReturn ? `回到主線第 ${this.profile.activeLevel} 關` : null
        });
    }
    focusBoard() {
        this.boardEl.focus({ preventScroll: !this.isUsingKeyboard, focusVisible: this.isUsingKeyboard });
    }
    releaseButtonFocus() {
        if (document.activeElement instanceof HTMLButtonElement) this.focusBoard();
    }
    handleFocus(id) {
        this.releaseButtonFocus();
        this.toast.announce(describeTube(this.session, id));
    }
    warnLocked(id) {
        const remaining = this.session.lockRemaining[id];
        this.toast.show(`第 ${id + 1} 管鎖定中，再完成 ${remaining} 支試管解鎖`, { tone: 'warn' });
    }
    enqueue(entry) {
        this.inputQueue.push(entry);
        this.markQueue();
        this.hurryPour();
    }
    markQueue() {
        const queuedIds = this.inputQueue.flatMap(({ tubeId }) => (tubeId === undefined ? [] : [tubeId]));
        const sinceAction = this.inputQueue.length - 1 - this.inputQueue.findLastIndex(({ action }) => action);
        const queuedLiftId = sinceAction % 2 === 1 ? queuedIds.at(-1) : null;
        this.renderer.update({ queuedIds, queuedLiftId });
    }
    hurryPour() {
        if (this.renderer.hurryPour()) this.sound.playPour(this.renderer.pourTiming);
    }
    async handleTube(id) {
        const r = this.renderer;
        if (this.session.isSolved) return;
        if (r.isBusy) {
            this.enqueue({ tubeId: id });
            return;
        }
        const board = this.session.board;
        const selected = r.selectedId;
        if (selected === null) {
            const isLocked = this.session.lockRemaining[id] > 0;
            if (isLocked || board[id].length === 0) {
                r.showError(id);
                this.sound.playError();
                if (isLocked) this.warnLocked(id);
                else this.toast.announce(`第 ${id + 1} 管是空的，沒有液體可以拿起`);
                return;
            }
            r.update({ selectedId: id });
            this.sound.playSelect();
            vibrate(10);
            this.toast.announce(`拿起${describeTube(this.session, id)}`);
            return;
        }
        if (selected === id) {
            this.putDown();
            this.sound.playClick();
            return;
        }
        const before = captureMechanics(this.session);
        const result = this.session.pour(selected, id);
        if (!result.ok) {
            r.showError(id);
            this.sound.playError();
            vibrate(40);
            if (result.reason === 'target-locked') {
                this.warnLocked(id);
                return;
            }
            const message = POUR_REJECT_MESSAGES[result.reason];
            this.toast.show(message, {
                tone: 'warn',
                durationMs: 1600,
                spoken: `${message}，改拿起${describeTube(this.session, id)}`
            });
            r.update({ selectedId: id });
            return;
        }
        const winResult = this.session.isSolved ? this.recordResult() : null;
        r.update({ selectedId: null });
        const poured = r.playPour(result.move, before);
        this.sound.playPour(r.pourTiming);
        if (this.inputQueue.length > 0) this.hurryPour();
        vibrate([15, 30, 15]);
        await poured;
        this.hud.render(this.session, this.stage);
        r.revealLayers(before.hiddenLayers, this.session.hiddenLayers);
        if (isTubeComplete(this.session.board[id], this.session.capacity)) {
            r.flashSeal(id);
            this.sound.playSeal();
        }
        this.playUnlocks(before.lockRemaining);
        if (!winResult) this.playReveals(before.hiddenLayers);
        this.toast.announce([
            `從第 ${result.move.from + 1} 管倒 ${result.move.amount} 格到第 ${result.move.to + 1} 管`,
            ...describeMechanicChanges(before, this.session)
        ].join('；'));
        this.afterMove(winResult);
        this.drainInputQueue();
    }
    cancelQueuedLift() {
        const { tubeId } = this.inputQueue.pop();
        this.markQueue();
        this.toast.announce(`放下第 ${tubeId + 1} 管`);
    }
    showBoardJump(message, before) {
        this.toast.show(message, { spoken: [message, ...describeMechanicChanges(before, this.session)].join('；') });
    }
    putDown() {
        const id = this.renderer.selectedId;
        if (id === null) return;
        this.renderer.update({ selectedId: null });
        this.toast.announce(`放下第 ${id + 1} 管`);
    }
    playReveals(hiddenBefore) {
        if (this.session.hiddenLayers.some((count, id) => count < hiddenBefore[id])) this.sound.playReveal();
    }
    playUnlocks(remainingBefore) {
        const remaining = this.session.lockRemaining;
        const unlocked = remaining.map((_, id) => id).filter(id => remainingBefore[id] > 0 && remaining[id] === 0);
        if (unlocked.length === 0) return;
        for (const id of unlocked) this.renderer.flashUnlock(id);
        this.sound.playUnlock();
    }
    drainInputQueue() {
        while (this.inputQueue.length > 0 && !this.renderer.isBusy && !this.session.isSolved && !this.isDialogOpen) {
            const { tubeId, action, isRepeat } = this.inputQueue.shift();
            if (action) this.handleAction(action, { isRepeat });
            else this.handleTube(tubeId);
        }
        if (this.session.isSolved || this.isDialogOpen) this.inputQueue = [];
        this.markQueue();
    }
    afterMove(winResult) {
        if (winResult) {
            this.showWin(winResult, true);
        } else if (this.session.isStuck) {
            this.sound.playStuck();
            this.toast.show('沒有可以走的步了，試試復原或重玩本關', { tone: 'warn', durationMs: 3600 });
        }
    }
    recordResult() {
        const s = this.session;
        const score = {
            moves: s.moves,
            optimal: s.optimalSteps,
            timeMs: Math.round(s.stopwatch.elapsedMs),
            hints: s.hintsUsed,
            rank: s.rank
        };
        const record = this.stage.record(score);
        const result = {
            ...score,
            record,
            stageName: this.stage.name,
            nextLabel: this.stage.nextLabel,
            recordScope: this.stage.recordScope,
            extraNote: this.stage.describeExtra()
        };
        this.persist();
        this.renderDailyButton();
        return result;
    }
    showWin(result, celebrate) {
        if (!celebrate) {
            this.win.open(result);
            return;
        }
        this.sound.playWin(FEEDBACK_CONFIG.winSoundDelayMs);
        vibrate([40, 60, 40, 60, 90]);
        this.renderer.celebrate();
        const { winDialogDelayMs, winDialogReducedDelayMs } = FEEDBACK_CONFIG;
        this.winTimer = setTimeout(() => this.win.open(result), this.renderer.reducedMotion ? winDialogReducedDelayMs : winDialogDelayMs);
    }
    restart() {
        clearTimeout(this.winTimer);
        const { board } = captureMechanics(this.session);
        if (this.session.isSolved) this.isHintExplained = false;
        this.session.restart({ keepHints: this.stage.isDaily });
        this.renderer.update({ selectedId: null });
        this.renderer.clearHint();
        this.renderer.animateLevels(board);
    }
    handleAction(action, { isRepeat = false } = {}) {
        const r = this.renderer;
        if (r.isBusy && QUEUEABLE_ACTIONS.has(action)) {
            if (!this.session.isSolved) this.enqueue({ action, isRepeat });
            return;
        }
        switch (action) {
            case 'undo':
            case 'redo': {
                const isAtRestart = action === 'undo' && this.session.moves === 0 && this.session.canUndo;
                if (isRepeat && isAtRestart) return;
                const before = captureMechanics(this.session);
                const move = action === 'undo' ? this.session.undo() : this.session.redo();
                if (!move) {
                    this.sound.playError();
                    return;
                }
                r.update({ selectedId: null });
                r.clearHint();
                r.animateLevels(before.board);
                this.sound.playClick();
                if (move.isRestartUndone) {
                    this.showBoardJump('已回到重玩前的盤面', before);
                    return;
                }
                this.toast.announce([
                    action === 'undo' ? '已復原一步' : '已重做一步',
                    ...describeMechanicChanges(before, this.session)
                ].join('；'));
                if (action === 'redo') {
                    this.playUnlocks(before.lockRemaining);
                    this.afterMove(this.session.isSolved ? this.recordResult() : null);
                }
                return;
            }
            case 'restart': {
                if (this.session.moves === 0 && !this.session.canRedo) return;
                const canReturn = !this.session.isSolved;
                const before = captureMechanics(this.session);
                this.restart();
                this.sound.playClick();
                this.showBoardJump(canReturn ? '已重玩本關，按復原可以回到剛才' : '已重玩本關', before);
                return;
            }
            case 'hint':
                this.requestHint();
                return;
            case 'daily':
                if (!this.isWinPending) this.openDailyDialog();
                return;
            case 'colorBlind':
                this.profile.settings.colorBlind = !this.profile.settings.colorBlind;
                r.invalidate();
                this.hud.renderSettings(this.profile.settings);
                this.saveProfile();
                this.sound.playClick();
                this.toast.show(this.profile.settings.colorBlind ? '已顯示色盲符號' : '已隱藏色盲符號');
                return;
            case 'sound':
                this.profile.settings.sound = !this.profile.settings.sound;
                this.sound.setEnabled(this.profile.settings.sound);
                this.hud.renderSettings(this.profile.settings);
                this.saveProfile();
                this.sound.playClick();
                this.toast.announce(this.profile.settings.sound ? '音效已開啟' : '音效已關閉');
                return;
            case 'help':
                if (this.help.isOpen) this.help.close();
                else if (!this.isWinPending) this.help.openWith({ isFirstVisit: false, sRankCount: countRank(this.profile, 'S') });
                return;
            case 'cancel':
                if (r.queuedLiftId === null) this.putDown();
                else this.cancelQueuedLift();
                r.update({ showFocus: false });
                return;
            default:
                throw new Error(`未知的操作: ${action}`);
        }
    }
    explainHint() {
        this.isHintExplained = true;
        const scope = this.stage.isDaily ? '今天這一題' : '這一局';
        this.toast.show(`用提示後，${scope}最高只能拿 A。再按一次就給提示`, { durationMs: 5000 });
    }
    async requestHint() {
        const s = this.session;
        const now = performance.now();
        const isTooSoon = now - this.hintPressedAt < FEEDBACK_CONFIG.hintPressGapMs;
        this.hintPressedAt = now;
        if (isTooSoon || s.isSolved || this.hintPending) return;
        if (s.hintsUsed === 0 && s.optimalSteps !== null && !this.isHintExplained) {
            this.explainHint();
            return;
        }
        const version = s.version;
        const token = this.loadToken;
        this.hintPending = true;
        this.hud.setHintBusy(true);
        try {
            const res = await this.solver.request('SOLVE_HINT', { board: s.board, capacity: s.capacity, locks: s.locks }, WORKER_POLICY.hintTimeoutMs);
            if (version !== s.version || token !== this.loadToken) return;
            if (res.move) {
                this.renderer.update({ selectedId: null });
                this.renderer.showHint(res.move);
                s.recordHintUsed();
                this.sound.playHint();
                this.toast.show(`提示：從第 ${res.move.from + 1} 管倒到第 ${res.move.to + 1} 管，還需 ${res.remainingSteps} 步`);
            } else if (res.status === 'unsolvable') {
                this.toast.show('目前的盤面已經無解，請復原幾步', { tone: 'warn', durationMs: 3600 });
                this.sound.playError();
            } else {
                this.toast.show('盤面太複雜，暫時算不出提示', { tone: 'warn' });
            }
        } catch (err) {
            console.warn('提示計算失敗:', err);
            this.toast.show('提示計算失敗，請再試一次', { tone: 'warn' });
        } finally {
            this.hintPending = false;
            this.hud.setHintBusy(false);
        }
    }
}
new App().init();
