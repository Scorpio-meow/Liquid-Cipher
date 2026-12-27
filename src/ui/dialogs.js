import { formatDateKey } from '../core/daily.js';
import { formatDuration } from './hud.js';
const RANK_TITLES = {
    S: '最少步數完成，一步不差',
    A: '很接近最少步數',
    B: '分離完成',
    none: '分離完成'
};
function describeRank(result) {
    if (result.rank === 'A' && result.moves <= result.optimal) return '步數最少，但用過提示';
    return RANK_TITLES[result.rank ?? 'none'];
}
function describeRecord(result) {
    const { previous, isRecord, bestRank } = result.record;
    const parts = [];
    if (previous) {
        const label = isRecord ? '新紀錄，之前最佳' : `${result.recordScope}最佳`;
        parts.push(`${label} ${previous.moves} 步 · ${formatDuration(previous.timeMs)}`);
    }
    if (bestRank && bestRank !== result.rank) parts.push(`${result.recordScope}最佳評級 ${bestRank}`);
    if (result.extraNote) parts.push(result.extraNote);
    return parts.join('。');
}
function byId(id) {
    const el = document.getElementById(id);
    if (!el) throw new Error(`缺少介面元素 #${id}`);
    return el;
}
function bindTitleKeys(dialog) {
    const primary = dialog.querySelector('[autofocus]');
    dialog.querySelector('.dialog-title').addEventListener('keydown', (e) => {
        if (e.key !== 'Enter' || e.repeat) return;
        e.preventDefault();
        e.stopPropagation();
        primary.click();
    });
}
function openModal(dialog) {
    dialog.showModal();
    dialog.scrollTop = 0;
    const isPrimaryVisible = dialog.querySelector('[autofocus]').getBoundingClientRect().bottom <= dialog.getBoundingClientRect().bottom;
    if (!isPrimaryVisible) dialog.querySelector('.dialog-title').focus({ preventScroll: true });
}
export class WinDialog {
    constructor(handlers) {
        this.dialog = byId('win-dialog');
        bindTitleKeys(this.dialog);
        this.isAwaitingChoice = false;
        this.el = {
            rank: byId('win-rank'),
            eyebrow: byId('win-eyebrow'),
            title: byId('win-title'),
            moves: byId('win-moves'),
            par: byId('win-par'),
            time: byId('win-time'),
            hints: byId('win-hints'),
            note: byId('win-note'),
            nextLabel: byId('win-next-label')
        };
        byId('btn-next').addEventListener('click', () => {
            this.close();
            handlers.onNext();
        });
        byId('btn-replay').addEventListener('click', () => {
            this.close();
            handlers.onReplay();
        });
        this.dialog.addEventListener('cancel', (e) => e.preventDefault());
        this.dialog.addEventListener('close', () => {
            if (this.isAwaitingChoice && !this.dialog.open) openModal(this.dialog);
        });
        this.dialog.addEventListener('keydown', (e) => {
            if (e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                this.close();
                handlers.onReplay();
            }
        });
    }
    get isOpen() {
        return this.isAwaitingChoice;
    }
    open(result) {
        this.isAwaitingChoice = true;
        const rankKey = result.rank ?? 'none';
        this.el.rank.dataset.rank = rankKey;
        this.el.rank.textContent = result.rank ?? '✓';
        this.el.eyebrow.textContent = `${result.stageName}完成`;
        this.el.title.textContent = describeRank(result);
        this.el.nextLabel.textContent = result.nextLabel;
        this.el.moves.textContent = String(result.moves);
        this.el.par.textContent = result.optimal === null ? '—' : String(result.optimal);
        this.el.time.textContent = formatDuration(result.timeMs);
        this.el.hints.textContent = String(result.hints);
        this.el.note.textContent = describeRecord(result);
        this.el.note.classList.toggle('is-record', !!result.record.previous && result.record.isRecord);
        this.el.note.hidden = this.el.note.textContent === '';
        openModal(this.dialog);
    }
    close() {
        this.isAwaitingChoice = false;
        if (this.dialog.open) this.dialog.close();
    }
}
class InfoDialog {
    constructor(dialogId, closeButtonId, { onClose }) {
        this.dialog = byId(dialogId);
        bindTitleKeys(this.dialog);
        this.dialog.addEventListener('close', onClose);
        byId(closeButtonId).addEventListener('click', () => this.close());
        this.dialog.addEventListener('click', (e) => {
            if (e.target === this.dialog) this.close();
        });
    }
    get isOpen() {
        return this.dialog.open;
    }
    open() {
        if (!this.dialog.open) openModal(this.dialog);
    }
    close() {
        if (this.dialog.open) this.dialog.close();
    }
}
export class HelpDialog extends InfoDialog {
    constructor(handlers) {
        super('help-dialog', 'btn-close-help', handlers);
        this.startLabel = byId('help-start-label');
        this.sRankCount = byId('help-s-count');
        byId('btn-help-start').addEventListener('click', () => this.close());
    }
    openWith({ isFirstVisit, sRankCount }) {
        this.startLabel.textContent = isFirstVisit ? '開始玩' : '繼續玩';
        this.sRankCount.textContent = String(sRankCount);
        this.open();
    }
}
const MECHANIC_TITLES = {
    hidden: '隱藏液層',
    lock: '鎖定試管'
};
export class IntroDialog extends InfoDialog {
    constructor(handlers) {
        super('intro-dialog', 'btn-close-intro', handlers);
        this.title = byId('intro-title');
        this.sections = { hidden: byId('intro-hidden'), lock: byId('intro-lock') };
    }
    openFor(mechanics) {
        this.title.textContent = mechanics.map(key => MECHANIC_TITLES[key]).join('與');
        for (const [key, section] of Object.entries(this.sections)) {
            section.hidden = !mechanics.includes(key);
            section.querySelector('h3').hidden = mechanics.length === 1;
        }
        this.open();
    }
}
export class DailyDialog extends InfoDialog {
    constructor(handlers) {
        super('daily-dialog', 'btn-close-daily', handlers);
        this.date = null;
        this.el = {
            date: byId('daily-date'),
            status: byId('daily-status'),
            streak: byId('daily-streak'),
            bestStreak: byId('daily-best-streak'),
            moves: byId('daily-moves'),
            rank: byId('daily-rank'),
            startLabel: byId('daily-start-label'),
            main: byId('btn-daily-main')
        };
        byId('btn-daily-start').addEventListener('click', () => {
            this.close();
            handlers.onStart(this.date);
        });
        this.el.main.addEventListener('click', () => {
            this.close();
            handlers.onReturn();
        });
    }
    openWith(view) {
        const { result } = view;
        this.date = view.date;
        this.el.date.textContent = formatDateKey(view.date);
        this.el.status.textContent = result
            ? `今日最佳 ${result.moves} 步，用時 ${formatDuration(result.timeMs)}，提示 ${result.hints} 次。`
            : '今天所有人的題目都相同。成績與連續天數另外記錄，不影響主線進度。';
        this.el.streak.textContent = String(view.streak);
        this.el.bestStreak.textContent = String(view.bestStreak);
        this.el.moves.textContent = result ? String(result.moves) : '—';
        this.el.rank.textContent = view.rank ?? '—';
        this.el.startLabel.textContent = view.startLabel;
        this.el.main.textContent = view.returnLabel ?? '';
        this.el.main.hidden = !view.returnLabel;
        this.open();
    }
}
