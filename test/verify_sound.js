import { FEEDBACK_CONFIG } from '../src/core/constants.js';
import { SoundSynth } from '../src/audio/soundSynth.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const flush = () => new Promise(resolve => setTimeout(resolve, 0));
let contexts = [];
class FakeParam {
    constructor(value) {
        this.value = value;
        this.events = [];
    }
    setValueAtTime(value, at) { this.events.push([value, at]); }
    linearRampToValueAtTime(value, at) { this.events.push([value, at]); }
    exponentialRampToValueAtTime(value, at) { this.events.push([value, at]); }
    setTargetAtTime(value, at) { this.events.push([value, at]); }
    cancelScheduledValues() { this.events = []; }
}
class FakeContext extends EventTarget {
    constructor() {
        super();
        this.state = 'suspended';
        this.currentTime = 0;
        this.destination = {};
        this.started = [];
        this.unblock = null;
        contexts.push(this);
    }
    createGain() {
        return { gain: new FakeParam(1), isConnected: false, connect() { this.isConnected = true; }, disconnect() { this.isConnected = false; } };
    }
    createOscillator() {
        return { frequency: new FakeParam(440), connect() {}, start: at => this.started.push(at), stop() {} };
    }
    resume() {
        return new Promise(resolve => {
            this.unblock = () => {
                this.state = 'running';
                this.dispatchEvent(new Event('statechange'));
                resolve();
            };
        });
    }
    suspend() {
        this.state = 'suspended';
        return Promise.resolve();
    }
}
globalThis.window = { AudioContext: FakeContext };
Object.defineProperty(globalThis, 'navigator', { value: { userActivation: { hasBeenActive: false } }, configurable: true });
function setup() {
    contexts = [];
    const clock = { now: 0 };
    return { clock, sound: new SoundSynth(() => clock.now) };
}
async function setupRunning() {
    const kit = setup();
    kit.sound.unlock();
    contexts[0].unblock();
    await flush();
    return { ...kit, ctx: contexts[0] };
}
console.log('--- 正在執行音效測試 ---');
{
    const { clock, sound } = setup();
    sound.playSelect();
    assert(contexts.length === 0, '使用者還沒啟用頁面前不可建立音訊');
    clock.now = 100;
    sound.unlock();
    contexts[0].unblock();
    await flush();
    assert(contexts[0].started.length === 1, '150 ms 內啟用時要補上剛才的聲音');
    contexts[0].state = 'interrupted';
    sound.playSelect();
    sound.playPour({ delayMs: 0, lengthMs: 200 });
    clock.now = 100 + FEEDBACK_CONFIG.staleSoundMs + 1;
    contexts[0].unblock();
    await flush();
    assert(contexts[0].started.length === 1, '超過 150 ms 才恢復時不可補播');
    console.log('✓ 音訊未啟用或被中斷時，先恢復再播放，過期的聲音丟棄');
}
{
    const { sound, ctx } = await setupRunning();
    const { gain } = sound.master;
    sound.setEnabled(false);
    assert(gain.events.at(-1)[0] === 0 && gain.events.at(-1)[1] <= 0.03, '靜音必須在 30 ms 內淡到 0');
    sound.playSelect();
    assert(ctx.started.length === 0, '靜音後不可再排入聲音');
    sound.setEnabled(true);
    assert(gain.events.at(-1)[0] === 1, '取消靜音後恢復音量');
    const { master } = sound;
    sound.setActive(false);
    assert(ctx.state === 'suspended', '分頁隱藏時必須暫停');
    assert(!master.isConnected && sound.master.isConnected && sound.master.gain.value === 1, '隱藏前還沒播完的聲音，回來後不可接著播');
    sound.setActive(true);
    ctx.unblock();
    await flush();
    sound.playClick();
    assert(ctx.state === 'running' && ctx.started.length === 1, '回到分頁後必須恢復');
    console.log('✓ 靜音淡出與分頁隱藏暫停');
}
{
    const { sound, ctx } = await setupRunning();
    sound.playPour({ delayMs: 157, lengthMs: 258 });
    const gaps = ctx.started.slice(1).map((at, i) => at - ctx.started[i]);
    assert(ctx.started.length === 6 && Math.abs(ctx.started[0] - 0.157) < 1e-9, '倒液聲必須從液體流動時開始');
    assert(gaps.every(gap => Math.abs(gap - 0.043) < 1e-3), '6 滴之間約 43 ms');
    ctx.started.length = 0;
    sound.playPour({ delayMs: -100, lengthMs: 120 });
    assert(ctx.started.length === 1 && ctx.started[0] >= 0, '加速後只排入還沒流完的部分');
    ctx.started.length = 0;
    sound.playWin(FEEDBACK_CONFIG.winSoundDelayMs);
    assert(Math.abs(ctx.started[0] - 0.25) < 1e-9, '通關音必須延後 250 ms');
    console.log('✓ 倒液聲與通關音的時間點');
}
{
    const { clock, sound, ctx } = await setupRunning();
    for (clock.now = 0; clock.now < 1000; clock.now += 33) sound.playError();
    assert(ctx.started.length <= 7, '錯誤音最短間隔 150 ms');
    console.log('✓ 錯誤音不會連續觸發');
}
console.log('所有音效測試全部成功！');
