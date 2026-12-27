export function formatDuration(ms) {
    const total = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = String(total % 60).padStart(2, '0');
    return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}
function byId(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`缺少介面元素 #${id}`);
    return el;
}
function setUnavailable(button, isUnavailable) {
    button.setAttribute('aria-disabled', String(isUnavailable));
}
export class HudView {
    constructor() {
        this.el = {
            eyebrow: byId('hud-eyebrow'),
            level: byId('hud-level'),
            spec: byId('hud-spec'),
            moves: byId('hud-moves'),
            par: byId('hud-par'),
            time: byId('hud-time'),
            hints: byId('hud-hints'),
            progress: byId('hud-progress'),
            progressFill: byId('hud-progress-fill'),
            progressLabel: byId('hud-progress-label'),
            undo: byId('btn-undo'),
            redo: byId('btn-redo'),
            hint: byId('btn-hint'),
            restart: byId('btn-restart'),
            daily: byId('btn-daily'),
            colorBlind: byId('btn-colorblind'),
            sound: byId('btn-sound')
        };
    }
    render(session, stage) {
        const def = session.levelDef;
        if (!def) return;
        const el = this.el;
        el.eyebrow.textContent = stage.hudEyebrow;
        el.level.textContent = stage.hudTitle;
        el.spec.textContent = `${def.colorCount} 色 · ${def.tubeCount} 管`;
        el.moves.textContent = String(session.moves);
        el.par.textContent = session.optimalSteps === null ? '—' : String(session.optimalSteps);
        el.moves.parentElement.classList.toggle('is-over', session.optimalSteps !== null && session.moves > session.optimalSteps);
        el.hints.textContent = String(session.hintsUsed);
        const done = session.completedTubes;
        const goal = def.colorCount;
        el.progress.setAttribute('aria-valuemax', String(goal));
        el.progress.setAttribute('aria-valuenow', String(done));
        el.progressFill.style.transform = `scaleX(${goal > 0 ? done / goal : 0})`;
        el.progressLabel.textContent = `${done} / ${goal}`;
        this.renderAvailability(session);
        this.renderTime(session.stopwatch.elapsedMs);
    }
    renderAvailability(session) {
        const el = this.el;
        const solved = session.isSolved;
        setUnavailable(el.undo, !session.canUndo || solved);
        setUnavailable(el.redo, !session.canRedo || solved);
        setUnavailable(el.restart, (session.moves === 0 && !session.canRedo) || solved);
        setUnavailable(el.hint, solved);
    }
    renderTime(ms) {
        this.el.time.textContent = formatDuration(ms);
    }
    renderSettings(settings) {
        this.el.colorBlind.setAttribute('aria-pressed', String(settings.colorBlind));
        this.el.sound.setAttribute('aria-pressed', String(settings.sound));
    }
    renderDaily(isDone) {
        this.el.daily.classList.toggle('is-pending', !isDone);
        this.el.daily.setAttribute('aria-label', isDone ? '每日關卡，今日已完成' : '每日關卡，今日尚未完成');
    }
    setHintBusy(busy) {
        this.el.hint.classList.toggle('is-busy', busy);
        this.el.hint.setAttribute('aria-busy', String(busy));
    }
}
export class StageOverlay {
    constructor() {
        this.root = byId('stage-overlay');
        this.title = byId('overlay-title');
        this.desc = byId('overlay-desc');
        this.bar = byId('overlay-bar');
        this.retry = byId('btn-retry');
        this.onRetry = null;
        this.retry.addEventListener('click', () => this.onRetry && this.onRetry());
    }
    get visible() {
        return !this.root.hidden;
    }
    showLoading(stageName) {
        this.root.classList.remove('is-error');
        this.title.textContent = `正在準備${stageName}`;
        this.desc.textContent = '正在確認這一關解得開，並算出最少步數。';
        this.bar.hidden = false;
        this.retry.hidden = true;
        this.root.hidden = false;
    }
    showError(stageName, onRetry) {
        this.root.classList.add('is-error');
        this.title.textContent = `${stageName}載入失敗`;
        this.desc.textContent = '這一關沒有準備好，請再試一次。';
        this.bar.hidden = true;
        this.retry.hidden = false;
        this.onRetry = onRetry;
        this.root.hidden = false;
        this.retry.focus();
    }
    hide() {
        this.root.hidden = true;
    }
}
export class Toaster {
    constructor() {
        this.region = byId('toast-region');
        this.sr = byId('sr-status');
        this.timer = 0;
        this.pendingAnnouncements = [];
    }
    show(message, options = {}) {
        const { tone = 'info', durationMs = 2400, spoken = message } = options;
        clearTimeout(this.timer);
        this.region.replaceChildren();
        const toast = document.createElement('div');
        toast.className = 'toast';
        toast.dataset.tone = tone;
        toast.textContent = message;
        this.region.append(toast);
        this.announce(spoken);
        this.timer = setTimeout(() => {
            toast.classList.add('is-leaving');
            toast.addEventListener('animationend', () => toast.remove(), { once: true });
        }, durationMs);
    }
    announce(message) {
        const host = document.querySelector('dialog[open]') ?? document.body;
        if (this.sr.parentElement !== host) host.append(this.sr);
        this.pendingAnnouncements.push(message);
        if (this.pendingAnnouncements.length > 1) return;
        this.sr.textContent = '';
        requestAnimationFrame(() => {
            this.sr.textContent = this.pendingAnnouncements.join('。');
            this.pendingAnnouncements = [];
        });
    }
}