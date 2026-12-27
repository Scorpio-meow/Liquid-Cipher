import { readFileSync } from 'fs';
import { APP_CONFIG, FEEDBACK_CONFIG } from '../src/core/constants.js';
import { runTask } from '../src/core/tasks.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf-8');
const buttonIds = new Set([...html.matchAll(/<button id="([^"]+)"/g)].map(m => m[1]));
const dialogs = new Map([...html.matchAll(/<dialog id="([^"]+)"[\s\S]*?<\/dialog>/g)].map(([block, id]) => [id, {
    title: block.match(/class="dialog-title" id="([^"]+)" tabindex="-1"/)[1],
    primary: block.match(/<button id="([^"]+)"[^>]*autofocus/)[1]
}]));
let clock = 0;
let boots = 0;
let page = null;
const wait = (ms = 30) => new Promise(resolve => setTimeout(resolve, ms));
class FakeElement extends EventTarget {
    constructor(id = '') {
        super();
        Object.assign(this, { id, text: '', children: [], attributes: {}, dataset: {}, style: {}, hidden: false, open: false });
        this.classList = { add() {}, remove() {}, toggle() {} };
    }
    get parentElement() { return page.body; }
    get textContent() { return this.children.length > 0 ? this.children.map(c => c.textContent).join('') : this.text; }
    set textContent(value) {
        this.text = value;
        this.children = [];
    }
    setAttribute(name, value) { this.attributes[name] = value; }
    getAttribute(name) { return this.attributes[name] ?? null; }
    append(child) { this.children.push(child); }
    replaceChildren() { this.children = []; }
    remove() {}
    focus(options) {
        page.focused = this;
        page.focusOptions = options;
    }
    click() { this.dispatchEvent(new Event('click')); }
    getBoundingClientRect() { return { top: 0, left: 0, bottom: 0, width: 400, height: 400 }; }
    getContext() {
        return new Proxy({}, { get: (target, key) => target[key] ?? (() => ({ addColorStop() {} })) });
    }
    querySelector(selector) {
        const { title, primary } = dialogs.get(this.id);
        return page.get(selector === '.dialog-title' ? title : primary);
    }
    showModal() {
        this.returnTo = page.active;
        this.open = true;
        this.querySelector('[autofocus]').focus();
    }
    close() {
        this.open = false;
        page.focused = this.returnTo;
        queueMicrotask(() => this.dispatchEvent(new Event('close')));
    }
}
class FakeButton extends FakeElement {}
class FakeWorker {
    constructor() { page.worker = this; }
    postMessage({ type, requestId, payload }) {
        setTimeout(() => {
            const isFailing = type === 'GENERATE_LEVEL' && page.failures-- > 0;
            this.onmessage({ data: isFailing ? { requestId, ok: false, error: '測試用的失敗' } : { requestId, ok: true, result: runTask(type, payload) } });
        }, 0);
    }
}
async function boot({ profile = null, failures = 0 } = {}) {
    const elements = new Map();
    const body = new FakeElement('body');
    page = {
        body,
        focused: body,
        failures,
        get(id) {
            if (!elements.has(id)) elements.set(id, buttonIds.has(id) ? new FakeButton(id) : new FakeElement(id));
            return elements.get(id);
        },
        get active() { return this.focused.hidden ? body : this.focused; },
        press(key) {
            const event = Object.assign(new Event('keydown', { cancelable: true }), { key, repeat: false });
            let isStopped = false;
            event.stopPropagation = () => { isStopped = true; };
            const target = this.active;
            target.dispatchEvent(event);
            if (!isStopped) globalThis.window.dispatchEvent(event);
            if (key === 'Enter' && target instanceof FakeButton && !event.defaultPrevented) target.click();
        }
    };
    const saved = new Map(profile ? [[APP_CONFIG.storageKey, JSON.stringify(profile)]] : []);
    globalThis.document = Object.assign(new EventTarget(), {
        body,
        documentElement: new FakeElement(),
        fonts: new EventTarget(),
        visibilityState: 'visible',
        getElementById: id => page.get(id),
        createElement: () => new FakeElement(),
        querySelector: () => [...dialogs.keys()].map(id => page.get(id)).find(d => d.open) ?? null
    });
    Object.defineProperty(document, 'activeElement', { get: () => page.active });
    globalThis.window = Object.assign(new EventTarget(), {
        devicePixelRatio: 1,
        matchMedia: () => Object.assign(new EventTarget(), { matches: false }),
        localStorage: {
            get length() { return saved.size; },
            key: i => [...saved.keys()][i] ?? null,
            getItem: key => saved.get(key) ?? null,
            setItem: (key, value) => saved.set(key, value),
            removeItem: key => saved.delete(key)
        }
    });
    await import(`../src/main.js?boot=${++boots}`);
    await wait();
    return page;
}
const playing = { schemaVersion: APP_CONFIG.schemaVersion, activeLevel: 1, highestLevel: 1, seenHelp: true, records: {} };
Object.defineProperty(globalThis, 'navigator', { value: {}, configurable: true });
globalThis.HTMLButtonElement = FakeButton;
globalThis.Worker = FakeWorker;
globalThis.ResizeObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() { this.callback([{ contentRect: { width: 400, height: 400 } }]); }
};
globalThis.getComputedStyle = () => ({ touchAction: 'none', getPropertyValue: () => '#ffffff' });
globalThis.requestAnimationFrame = fn => setTimeout(() => fn(clock), 0);
globalThis.cancelAnimationFrame = id => clearTimeout(id);
globalThis.setInterval = () => 0;
performance.now = () => clock;
console.log('--- 正在執行整體操作流程測試 ---');
{
    const { error } = console;
    console.error = () => {};
    const p = await boot({ profile: playing, failures: 1 });
    console.error = error;
    assert(p.active.id === 'btn-retry', '載入失敗時，焦點必須在重試按鈕');
    p.press('Enter');
    await wait();
    assert(p.get('stage-overlay').hidden && p.get('hud-level').textContent === '1', '重試後必須載入關卡');
    assert(p.active.id === 'board', '用鍵盤重試後，焦點必須回到盤面');
    console.log('✓ 載入失敗後重試，焦點回到盤面');
}
{
    const p = await boot();
    assert(p.get('help-dialog').open && p.active.id === 'btn-help-start', '首次開啟必須顯示說明，焦點在開始玩');
    p.press('Enter');
    await wait();
    assert(!p.get('help-dialog').open && p.active.id === 'board', '按開始玩後，焦點必須回到盤面');
    assert(p.focusOptions.focusVisible, '用鍵盤關閉說明後，盤面必須顯示焦點框');
    p.press('Enter');
    await wait();
    assert(p.get('sr-status').textContent.startsWith('第 1 管'), '回到盤面後，按 Enter 必須立刻有反應');
    p.get('btn-help').focus();
    p.get('btn-help').click();
    p.get('help-dialog').close();
    await wait();
    assert(p.active.id === 'btn-help', '從按鈕開啟說明，關閉後焦點必須回到該按鈕');
    const touched = await boot();
    globalThis.window.dispatchEvent(new Event('pointerdown'));
    touched.get('btn-help-start').click();
    await wait();
    assert(touched.active.id === 'board' && !touched.focusOptions.focusVisible, '用滑鼠或觸控關閉說明後，盤面不可出現焦點框');
    console.log('✓ 首次說明關閉後，焦點回到盤面');
}
{
    const gap = FEEDBACK_CONFIG.hintPressGapMs;
    const hints = p => p.get('hud-hints').textContent;
    const toast = p => p.get('toast-region').textContent;
    for (const [label, ask] of [['鍵盤', p => p.press('h')], ['按鈕', p => p.get('btn-hint').click()]]) {
        clock += 10000;
        const p = await boot({ profile: playing });
        ask(p);
        assert(toast(p).includes('最高只能拿 A') && hints(p) === '0', `${label}：第一次按提示只說明`);
        for (let i = 0; i < 8; i++) {
            clock += gap * 0.4;
            ask(p);
            await wait(5);
        }
        assert(hints(p) === '0', `${label}：說明出現後連續點，不可用掉提示`);
        clock += gap + 1;
        ask(p);
        await wait();
        assert(hints(p) === '1', `${label}：停手後再按，必須給提示`);
        assert(toast(p).startsWith('提示：從第') && !toast(p).includes('再按一次'), `${label}：提示給出後，不可留著「再按一次」的訊息`);
        clock += gap * 0.4;
        ask(p);
        await wait();
        assert(hints(p) === '1', `${label}：給出提示後連點，不可再扣一次`);
    }
    console.log('✓ 提示先說明再給出，連點不會用掉提示');
}
console.log('所有整體操作流程測試全部成功！');
process.exit(0);
