import { readFileSync } from 'fs';
import { APP_CONFIG } from '../src/core/constants.js';
import { generateLevel } from '../src/core/generator.js';
import { GameSession, getResumeGeneratorVersion } from '../src/core/session.js';
import { SaveStore } from '../src/core/storage.js';
import { runTask } from '../src/core/tasks.js';
import { FakeStorage } from './fixtures/fakeStorage.js';
function assert(condition, message) {
    if (!condition) {
        throw new Error(`[Assertion Failed] ${message}`);
    }
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const legacy = JSON.parse(readFileSync(new URL('./fixtures/legacy_save_v2.json', import.meta.url), 'utf-8'));
console.log('--- 正在執行舊版 v2 存檔相容測試 ---');
{
    const store = new SaveStore(new FakeStorage(legacy.entries));
    const profile = store.loadProfile();
    assert(profile.activeLevel === 205 && profile.highestLevel === 205, '主線進度必須保留');
    assert(profile.settings.colorBlind === true && profile.settings.sound === false, '設定必須保留');
    assert(same(profile.records, { 203: { moves: 41, timeMs: 190000 }, 204: { moves: 38, timeMs: 151000 } }), '最佳紀錄必須保留');
    assert(profile.seenHelp === true, '已看過說明的狀態必須保留');
    assert(same(profile.seenMechanics, { hidden: false, lock: false }), '舊玩家首次遇到新機制時必須看到說明');
    console.log('✓ 進度、設定與最佳紀錄驗證通過');
}
{
    const store = new SaveStore(new FakeStorage(legacy.entries));
    const profile = store.loadProfile();
    const def = store.getLevel(profile.activeLevel);
    assert(def !== null, '舊版關卡快取必須可直接沿用');
    const session = new GameSession(() => 0);
    assert(session.load(def, profile.session), '進行中的對局必須可還原');
    assert(same(session.board, legacy.board), '還原後盤面必須與舊版離開時相同');
    assert(session.moves === 7 && session.redoStack.length === 2, '步數與重做堆疊必須保留');
    assert(session.hintsUsed === 1 && session.stopwatch.elapsedMs === 83000, '提示次數與用時必須保留');
    assert(session.lockRemaining.every(n => n === 0) && session.hiddenLayers.every(n => n === 0), '進行中的舊對局不可突然套用新機制');
    session.redo();
    for (const move of def.optimalPath.slice(session.moves)) assert(session.pour(move.from, move.to).ok, '舊對局必須可以繼續走完');
    assert(session.isSolved, '舊對局必須可以通關');
    console.log('✓ 進行中的對局還原並可走完');
}
{
    const entries = { ...legacy.entries };
    delete entries[`${APP_CONFIG.cachePrefix}205`];
    const store = new SaveStore(new FakeStorage(entries));
    const profile = store.loadProfile();
    assert(store.getLevel(205) === null, '前提：關卡快取已遺失');
    assert(!new GameSession(() => 0).load(generateLevel(205), profile.session), '前提：新版盤面無法套用舊對局');
    const rebuild = snapshot => runTask('GENERATE_LEVEL', { level: 205, generatorVersion: getResumeGeneratorVersion(snapshot) });
    const session = new GameSession(() => 0);
    assert(session.load(rebuild(profile.session), profile.session) && same(session.board, legacy.board), '快取遺失時必須能以舊版規則重建對局');
    const resaved = session.snapshot();
    const reopened = new GameSession(() => 0);
    assert(reopened.load(rebuild(resaved), resaved) && same(reopened.board, legacy.board), '新版存過一次之後快取才遺失，也必須能重建');
    while (session.canUndo) session.undo();
    const undone = { ...session.snapshot(), generatorVersion: undefined };
    const redoable = new GameSession(() => 0);
    assert(redoable.load(rebuild(undone), undone) && redoable.redoStack.length === undone.redo.length, '全部復原過的舊對局必須保留重做紀錄');
    const untouched = { ...undone, redo: [] };
    assert(getResumeGeneratorVersion(untouched) === APP_CONFIG.generatorVersion, '還沒開始的對局使用新版盤面');
    assert(getResumeGeneratorVersion(null) === APP_CONFIG.generatorVersion, '沒有對局時使用新版盤面');
    console.log('✓ 關卡快取遺失時仍可重建舊對局');
}
{
    const backend = new FakeStorage(legacy.entries);
    const store = new SaveStore(backend);
    const profile = store.loadProfile();
    store.saveProfile(profile);
    const reloaded = store.loadProfile();
    assert(same(reloaded, profile), '新版寫回後再讀取必須一致');
    const next = generateLevel(206);
    store.putLevel(next, 205);
    assert(same(store.getLevel(206), next), '含新機制的關卡快取必須完整讀回');
    const broken = { ...next, locks: next.locks.slice(1) };
    store.putLevel(broken, 205);
    assert(store.getLevel(206) === null, '鎖定資料形狀不符的快取不可被讀出');
    store.putLevel({ ...next, hiddenLayers: next.hiddenLayers.map(() => 9) }, 205);
    assert(store.getLevel(206) === null, '隱藏資料超出範圍的快取不可被讀出');
    console.log('✓ 新舊格式往返與快取驗證通過');
}
console.log('所有存檔相容測試全部成功！');
