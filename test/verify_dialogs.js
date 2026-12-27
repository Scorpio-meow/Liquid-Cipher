import { readFileSync } from 'fs';
import { HelpDialog, WinDialog } from '../src/ui/dialogs.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
class FakeElement extends EventTarget {
    constructor() {
        super();
        this.open = false;
        this.dataset = {};
        this.classList = { toggle() {} };
        this.bottom = 0;
        this.isFocused = false;
        this.parts = new Map();
    }
    querySelector(selector) {
        if (!this.parts.has(selector)) this.parts.set(selector, new FakeElement());
        return this.parts.get(selector);
    }
    getBoundingClientRect() {
        return { bottom: this.bottom };
    }
    focus() {
        this.isFocused = true;
    }
    click() {
        this.dispatchEvent(new Event('click'));
    }
    showModal() {
        if (this.open) throw new Error('對話框已經開啟');
        this.open = true;
    }
    close() {
        this.open = false;
        queueMicrotask(() => this.dispatchEvent(new Event('close')));
    }
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
function setup() {
    const elements = new Map();
    globalThis.document = {
        getElementById(id) {
            if (!elements.has(id)) elements.set(id, new FakeElement());
            return elements.get(id);
        }
    };
    const calls = [];
    const win = new WinDialog({ onNext: () => calls.push('next'), onReplay: () => calls.push('replay') });
    const result = { rank: 'S', stageName: '第 1 關', nextLabel: '下一關', moves: 6, optimal: 6, timeMs: 1000, hints: 0, record: { previous: null, isRecord: true } };
    return { win, calls, result, get: id => document.getElementById(id) };
}
console.log('--- 正在執行通關視窗測試 ---');
{
    const { win, result, get } = setup();
    const dialog = get('win-dialog');
    win.open(result);
    for (let i = 0; i < 3; i++) {
        dialog.close();
        assert(win.isOpen, '瀏覽器關閉視窗的瞬間，仍要視為等待選擇');
        await flush();
        assert(dialog.open, '不是由玩家選擇而關閉時，通關視窗必須重新開啟');
    }
    console.log('✓ 被瀏覽器關閉時會重新開啟');
}
for (const [id, call] of [['btn-next', 'next'], ['btn-replay', 'replay']]) {
    const { win, calls, result, get } = setup();
    win.open(result);
    get(id).dispatchEvent(new Event('click'));
    await flush();
    assert(!win.isOpen && !get('win-dialog').open && calls.join() === call, `按下 ${id} 後必須關閉且只執行一次`);
}
{
    const { win, calls, result, get } = setup();
    win.open(result);
    get('win-dialog').dispatchEvent(Object.assign(new Event('keydown', { cancelable: true }), { key: 'r' }));
    await flush();
    assert(!win.isOpen && !get('win-dialog').open && calls.join() === 'replay', '按 R 必須關閉並重玩');
    win.open(result);
    get('btn-next').dispatchEvent(new Event('click'));
    win.open(result);
    await flush();
    assert(win.isOpen && get('win-dialog').open, '關閉後立刻再開啟，不可被前一次的關閉事件影響');
    console.log('✓ 由按鈕或 R 關閉時不會重新開啟');
}
{
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf-8');
    assert(/<dialog id="win-dialog"[^>]*closedby="none"/.test(html), '通關視窗必須宣告 closedby="none"，避免 Esc 與返回手勢把它關掉');
    console.log('✓ 通關視窗宣告不接受瀏覽器的關閉操作');
}
{
    for (const [primaryBottom, isTitleFocused] of [[180, false], [200, false], [380, true]]) {
        const { get } = setup();
        const dialog = get('help-dialog');
        dialog.bottom = 200;
        const [title, primary] = ['.dialog-title', '[autofocus]'].map(selector => dialog.querySelector(selector));
        primary.bottom = primaryBottom;
        const help = new HelpDialog({ onClose() {} });
        help.openWith({ isFirstVisit: true, sRankCount: 0 });
        assert(title.isFocused === isTitleFocused, '主按鈕在畫面外時焦點才放在標題，看得到時不改變');
        let clicks = 0;
        primary.addEventListener('click', () => clicks++);
        const enter = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Enter' });
        title.dispatchEvent(enter);
        assert(clicks === 1 && enter.defaultPrevented, '焦點在標題時，Enter 必須等同按下主按鈕');
        title.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', repeat: true }));
        assert(clicks === 1, '按住 Enter 不可重複觸發');
    }
    console.log('✓ 主按鈕在畫面外時，焦點放在標題且 Enter 仍可使用');
}
console.log('所有通關視窗測試全部成功！');
