import { readFileSync } from 'fs';
import { InputController } from '../src/ui/input.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf-8');
const html = read('index.html');
const css = read('src/styles/main.css');
console.log('--- 正在執行頁面與鍵盤操作測試 ---');
{
    const fonts = html.match(/<link id="web-fonts"[^>]*>/)[0];
    assert(/media="print"/.test(fonts) && /onload="this\.media='all'"/.test(fonts), '網路字型不可擋住首次繪製');
    assert(/\scrossorigin/.test(fonts), '網路字型必須以 CORS 載入，離線快取才能保存');
    assert(/property="og:image" content="https:\/\//.test(html), '分享縮圖必須使用絕對網址');
    assert(/id="board" role="application" tabindex="0"/.test(html), '盤面必須是可聚焦的 application 區域');
    assert((html.match(/<h1/g) ?? []).length === 1, '頁面必須剛好有一個 h1');
    assert(!html.includes('重置') && !html.includes('求解器') && !html.includes('廣度優先'), '介面文字不可使用行話或舊用語');
    const help = html.match(/<dialog id="help-dialog"[\s\S]*?<\/dialog>/)[0];
    const [firstScreen] = help.split('<details');
    assert((firstScreen.match(/<li>/g) ?? []).length === 3 && !firstScreen.includes('<h3>'), '首次說明只給三條規則');
    console.log('✓ 字型載入、分享資訊、地標與說明結構');
}
{
    const token = name => css.match(new RegExp(`--${name}: ([^;]+);`))[1];
    const toRgb = (value, under = [12, 16, 19]) => {
        if (value.startsWith('#')) return [1, 3, 5].map(i => parseInt(value.slice(i, i + 2), 16));
        const [r, g, b, a] = value.match(/[\d.]+/g).map(Number);
        return [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
    };
    const luminance = rgb => rgb
        .map(c => c / 255)
        .map(c => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
        .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
    const contrast = (a, b) => {
        const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
        return (hi + 0.05) / (lo + 0.05);
    };
    const raised = toRgb(token('bg-raised'));
    assert(contrast(toRgb(token('text-3')), raised) >= 4.5, '次要文字對比必須達到 4.5:1');
    assert(contrast(toRgb(token('glass'), raised), raised) >= 3, '空試管外框對比必須達到 3:1');
    console.log('✓ 文字與試管外框對比');
}
{
    let onKeyDown = null;
    let isBlocked = false;
    globalThis.HTMLButtonElement = class {};
    globalThis.document = { activeElement: null };
    globalThis.window = { addEventListener: (_, fn) => { onKeyDown = fn; } };
    const calls = [];
    const renderer = { showFocus: false, focusId: null, selectedId: null, layout: { tubes: [{ id: 0, row: 0, x: 0 }, { id: 1, row: 0, x: 10 }] }, update(patch) { Object.assign(this, patch); } };
    const board = {};
    const input = new InputController({}, board, renderer, () => 5, {
        onTube: id => calls.push(`tube ${id}`),
        onFocus: id => calls.push(`focus ${id}`),
        onAction: (action, { isRepeat } = {}) => calls.push(isRepeat ? `${action} 連續` : action),
        isBlocked: () => isBlocked
    });
    input.bindKeyboard();
    const press = (key, options = {}) => {
        calls.length = 0;
        onKeyDown({ key, preventDefault() {}, ...options });
        return calls.join();
    };
    assert(press('2') === 'tube 1' && press('2', { repeat: true }) === '', '按住數字鍵只觸發一次');
    assert(press('Enter') === '', '焦點不在盤面且沒有游標時，Enter 不動作');
    document.activeElement = board;
    assert(press('Enter') === 'focus 1' && press('Enter') === 'tube 1', '焦點在盤面時，Enter 先顯示游標，再拿起試管');
    assert(press('Enter', { repeat: true }) === '', '按住 Enter 只觸發一次');
    assert(press('z') === 'undo' && press('z', { repeat: true }) === 'undo 連續', '按住 Z 可以連續復原，並標明是連續觸發');
    renderer.focusId = null;
    assert(press('ArrowRight') === 'focus 0' && press('ArrowRight') === 'focus 1', '換關後第一次按方向鍵，必須從第 1 管開始');
    renderer.focusId = null;
    assert(press('Enter') === 'focus 0', '換關後在盤面按 Enter，必須顯示游標');
    isBlocked = true;
    assert(press('m') === 'sound' && press('z') === '' && press('1') === '', '視窗開著時只有 M 可以使用');
    console.log('✓ 按住按鍵與視窗開啟時的鍵盤操作');
}
{
    const calls = [];
    const listeners = {};
    const buttons = {};
    let touchAction = 'none';
    globalThis.getComputedStyle = () => ({ touchAction });
    globalThis.document = {
        getElementById: id => (buttons[id] ??= { disabled: 'false', getAttribute() { return this.disabled; }, addEventListener(_, fn) { this.click = fn; } })
    };
    const canvas = { addEventListener: (type, fn) => { listeners[type] = fn; } };
    const renderer = { isBusy: false, hitTest: x => (x < 0 ? null : x), update() {} };
    const input = new InputController(canvas, {}, renderer, () => 5, {
        onTube: id => calls.push(id),
        onAction: action => calls.push(action),
        isBlocked: () => false
    });
    input.bindPointer();
    input.bindButtons();
    const fire = (type, clientX) => {
        calls.length = 0;
        listeners[type]({ pointerType: 'touch', clientX, clientY: 0 });
        return calls.join();
    };
    assert(fire('pointerdown', 2) === '2' && fire('click', 2) === '', '一般視窗按下就反應，而且只反應一次');
    touchAction = 'pan-y';
    assert(fire('pointerdown', 2) === '' && fire('click', 2) === '2', '頁面可以捲動時，確定是點擊才反應');
    calls.length = 0;
    buttons['btn-undo'].disabled = 'true';
    buttons['btn-undo'].click();
    assert(calls.length === 0, '沒有步可以復原時，按鈕不動作');
    renderer.isBusy = true;
    buttons['btn-undo'].click();
    assert(calls.join() === 'undo', '倒液途中按復原必須送出，等倒完再執行');
    console.log('✓ 觸控捲動與倒液途中的按鈕操作');
}
console.log('所有頁面與鍵盤操作測試全部成功！');
