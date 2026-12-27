const ALWAYS_AVAILABLE = new Set(['help', 'daily', 'sound']);
export class InputController {
    constructor(canvas, board, renderer, getTubeCount, handlers) {
        this.canvas = canvas;
        this.board = board;
        this.renderer = renderer;
        this.getTubeCount = getTubeCount;
        this.handlers = handlers;
    }
    bind() {
        this.bindPointer();
        this.bindKeyboard();
        this.bindButtons();
    }
    bindPointer() {
        const r = this.renderer;
        this.canvas.addEventListener('pointerdown', (e) => {
            if (e.pointerType === 'mouse' && e.button !== 0) return;
            if (!this.canPanPage) this.tap(e);
        });
        this.canvas.addEventListener('click', (e) => {
            if (this.canPanPage) this.tap(e);
        });
        this.canvas.addEventListener('pointermove', (e) => {
            if (e.pointerType !== 'mouse') return;
            r.update({ hoverId: r.hitTest(e.clientX, e.clientY) });
        });
        this.canvas.addEventListener('pointerleave', () => {
            r.update({ hoverId: null });
        });
    }
    get canPanPage() {
        return getComputedStyle(this.canvas).touchAction === 'pan-y';
    }
    tap({ clientX, clientY }) {
        if (this.handlers.isBlocked()) return;
        const id = this.renderer.hitTest(clientX, clientY);
        if (id === null) {
            this.handlers.onAction('cancel');
            return;
        }
        this.renderer.update({ showFocus: false, focusId: id });
        this.handlers.onTube(id);
    }
    moveFocus(key) {
        const tubes = this.renderer.layout.tubes;
        if (tubes.length === 0) return;
        const r = this.renderer;
        const current = r.focusId ?? r.selectedId ?? 0;
        if (!r.showFocus || r.focusId === null) {
            r.update({ showFocus: true, focusId: current });
            this.handlers.onFocus(current);
            return;
        }
        const next = this.findNeighbor(key, current);
        if (next === null) return;
        r.update({ focusId: next });
        this.handlers.onFocus(next);
    }
    findNeighbor(key, current) {
        const tubes = this.renderer.layout.tubes;
        const n = tubes.length;
        if (key === 'arrowleft') return (current - 1 + n) % n;
        if (key === 'arrowright') return (current + 1) % n;
        const from = tubes[current];
        const candidates = tubes.filter(t => t.row === from.row + (key === 'arrowdown' ? 1 : -1));
        if (candidates.length === 0) return null;
        return candidates.reduce((a, b) => (Math.abs(b.x - from.x) < Math.abs(a.x - from.x) ? b : a)).id;
    }
    bindKeyboard() {
        window.addEventListener('keydown', (e) => {
            if (e.altKey) return;
            const key = e.key.toLowerCase();
            const mod = e.ctrlKey || e.metaKey;
            if (key === 'm' && !mod) {
                if (!e.repeat) this.handlers.onAction('sound');
                return;
            }
            if (this.handlers.isBlocked()) return;
            if (key === 'z' && mod) {
                e.preventDefault();
                this.handlers.onAction(e.shiftKey ? 'redo' : 'undo', { isRepeat: e.repeat });
                return;
            }
            if (mod) return;
            if (key === 'arrowleft' || key === 'arrowright' || key === 'arrowup' || key === 'arrowdown') {
                e.preventDefault();
                this.moveFocus(key);
                return;
            }
            if (key === 'enter' || key === ' ') {
                const { showFocus, focusId } = this.renderer;
                const isOnBoard = document.activeElement === this.board;
                if (document.activeElement instanceof HTMLButtonElement || (!showFocus && !isOnBoard)) return;
                e.preventDefault();
                if (e.repeat) return;
                if (showFocus && focusId !== null) this.handlers.onTube(focusId);
                else this.moveFocus(key);
                return;
            }
            if (/^[0-9]$/.test(key)) {
                const id = key === '0' ? 9 : Number(key) - 1;
                if (id < this.getTubeCount()) {
                    e.preventDefault();
                    if (e.repeat) return;
                    this.renderer.update({ focusId: id });
                    this.handlers.onTube(id);
                }
                return;
            }
            const map = { z: 'undo', y: 'redo', r: 'restart', h: 'hint', d: 'daily', c: 'colorBlind', '?': 'help', '/': 'help', escape: 'cancel' };
            const action = map[key];
            if (!action) return;
            if (e.repeat && action !== 'undo' && action !== 'redo') return;
            e.preventDefault();
            this.handlers.onAction(action, { isRepeat: e.repeat });
        });
    }
    bindButtons() {
        const buttons = [
            ['btn-undo', 'undo'],
            ['btn-redo', 'redo'],
            ['btn-restart', 'restart'],
            ['btn-hint', 'hint'],
            ['btn-daily', 'daily'],
            ['btn-colorblind', 'colorBlind'],
            ['btn-sound', 'sound'],
            ['btn-help', 'help']
        ];
        for (const [id, action] of buttons) {
            const el = document.getElementById(id);
            if (!el) throw new Error(`缺少介面元素 #${id}`);
            el.addEventListener('click', () => {
                if (el.getAttribute('aria-disabled') === 'true' && !this.renderer.isBusy) return;
                if (!ALWAYS_AVAILABLE.has(action) && this.handlers.isBlocked()) return;
                this.handlers.onAction(action);
            });
        }
    }
}