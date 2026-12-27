import { readFileSync, existsSync, readdirSync } from 'fs';
import { resolve, join } from 'path';
import { createHash } from 'crypto';
console.log('--- 正在執行 PWA 設定與離線快取驗證測試 ---');
const projectRoot = resolve('.');
{
    const manifestPath = join(projectRoot, 'manifest.webmanifest');
    if (!existsSync(manifestPath)) {
        throw new Error('找不到 manifest.webmanifest 檔案！');
    }
    const content = readFileSync(manifestPath, 'utf-8');
    let manifest;
    try {
        manifest = JSON.parse(content);
    } catch (e) {
        throw new Error(`manifest.webmanifest 不是合法的 JSON 格式: ${e.message}`);
    }
    const requiredFields = ['name', 'short_name', 'start_url', 'display', 'background_color', 'theme_color', 'icons'];
    for (const field of requiredFields) {
        if (!manifest[field]) {
            throw new Error(`manifest.webmanifest 缺少必填欄位: ${field}`);
        }
    }
    if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
        throw new Error('manifest.webmanifest 必須包含至少一個圖標！');
    }
    for (const icon of manifest.icons) {
        const iconPath = join(projectRoot, icon.src);
        if (!existsSync(iconPath)) {
            throw new Error(`Manifest 參照的圖標路徑不存在: ${icon.src}`);
        }
    }
    console.log(`✓ Web App Manifest 格式與 ${manifest.icons.length} 個圖標路徑檢驗通過`);
}
{
    const swPath = join(projectRoot, 'sw.js');
    if (!existsSync(swPath)) {
        throw new Error('找不到 sw.js 檔案！');
    }
    const swContent = readFileSync(swPath, 'utf-8');
    const match = swContent.match(/const\s+PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\];/);
    if (!match) {
        throw new Error('無法從 sw.js 解析 PRECACHE_ASSETS 清單！');
    }
    const rawList = match[1];
    const assetPaths = rawList
        .split(',')
        .map(s => s.trim().replace(/^['"]|['"]$/g, ''))
        .filter(s => s && s !== './');
    for (const relPath of assetPaths) {
        const fullPath = join(projectRoot, relPath);
        if (!existsSync(fullPath)) {
            throw new Error(`sw.js 預快取清單中的檔案不存在: ${relPath}`);
        }
    }
    const srcFiles = readdirSync(join(projectRoot, 'src'), { recursive: true })
        .map(f => `./src/${String(f).split('\\').join('/')}`)
        .filter(f => f.endsWith('.js') || f.endsWith('.css'));
    for (const f of srcFiles) {
        if (!assetPaths.includes(f)) {
            throw new Error(`sw.js 預快取清單缺少模組: ${f}`);
        }
    }
    console.log(`✓ Service Worker 預快取清單中全部 ${assetPaths.length} 個核心資源均確認存在，且涵蓋 src/ 全部 ${srcFiles.length} 個模組`);
}
{
    const htmlPath = join(projectRoot, 'index.html');
    const html = readFileSync(htmlPath, 'utf-8');
    if (!html.includes('manifest.webmanifest')) {
        throw new Error('index.html 缺少 manifest.webmanifest 連結！');
    }
    if (!html.includes('id="btn-install"')) {
        throw new Error('index.html 缺少 btn-install 安裝按鈕！');
    }
    if (!html.includes('id="update-banner"')) {
        throw new Error('index.html 缺少 update-banner 更新提示元件！');
    }
    console.log('✓ index.html 的 PWA 元件與 Manifest 宣告檢驗通過');
}
{
    const swContent = readFileSync(join(projectRoot, 'sw.js'), 'utf-8');
    const cacheName = swContent.match(/const\s+CACHE_NAME\s*=\s*'([^']+)'/)[1];
    const assetPaths = [...swContent.match(/const\s+PRECACHE_ASSETS\s*=\s*\[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)]
        .map(m => m[1])
        .filter(p => p !== './')
        .sort();
    const hash = createHash('sha256');
    for (const path of assetPaths) {
        const isText = /\.(html|js|css|webmanifest)$/.test(path);
        const content = readFileSync(join(projectRoot, path));
        hash.update(`${path}\n`).update(isText ? content.toString('utf-8').replaceAll('\r\n', '\n') : content);
    }
    const expected = `liquid-cipher-${hash.digest('hex').slice(0, 12)}`;
    if (cacheName !== expected) {
        throw new Error(`快取內容已變更，但 sw.js 的快取版本沒有更新，已安裝的玩家會收不到新版。請把 sw.js 第一行改成：\nconst CACHE_NAME = '${expected}';`);
    }
    console.log('✓ 快取版本與預快取檔案的內容一致');
}
{
    const origin = 'https://example.test/game/';
    const stores = new Map();
    const network = { version: '舊版', requests: [] };
    const toUrl = request => (typeof request === 'string' ? request : request.url);
    const fakeFetch = async request => {
        network.requests.push(request);
        return new Response(network.version);
    };
    const caches = {
        async open(name) {
            if (!stores.has(name)) stores.set(name, new Map());
            const entries = stores.get(name);
            return {
                match: async request => entries.get(toUrl(request))?.clone(),
                put: async (request, response) => void entries.set(toUrl(request), response),
                addAll: async requests => {
                    for (const request of requests) entries.set(toUrl(request), await fakeFetch(request));
                }
            };
        },
        keys: async () => [...stores.keys()],
        delete: async name => stores.delete(name)
    };
    const listeners = {};
    const self = {
        location: new URL('sw.js', origin),
        addEventListener: (type, handler) => { listeners[type] = handler; },
        clients: { claim: async () => {} }
    };
    const fakes = { self, caches, fetch: fakeFetch };
    const originals = Object.keys(fakes).map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
    for (const [name, value] of Object.entries(fakes)) {
        Object.defineProperty(globalThis, name, { value, configurable: true });
    }
    await import('../sw.js');
    const dispatch = async (type, event = {}) => {
        const pending = [];
        listeners[type]({ ...event, waitUntil: p => pending.push(p), respondWith: p => pending.push(p) });
        return (await Promise.all(pending))[0];
    };
    const load = path => dispatch('fetch', { request: new Request(new URL(path, origin)) });
    await dispatch('install');
    if (!network.requests.every(request => request.cache === 'no-cache')) {
        throw new Error('預快取必須向伺服器確認是最新內容，否則新版快取可能裝進舊檔案！');
    }
    network.version = '新版';
    network.requests = [];
    for (const path of ['./', './index.html', './src/main.js', './src/main.js', './?source=shortcut']) {
        const body = await (await load(path)).text();
        if (body !== '舊版') throw new Error(`尚未套用更新時，${path} 必須沿用已安裝的版本，實際取得${body}`);
    }
    await new Promise(r => setTimeout(r, 0));
    if (network.requests.length > 0) throw new Error('預快取的檔案不可在背景重新下載，否則會混入新版！');
    for (const [url, response] of [...stores.values()][0]) {
        if (await response.clone().text() !== '舊版') throw new Error(`已安裝的快取被新版內容覆寫: ${url}`);
    }
    if (await load('./README.md') !== undefined) throw new Error('不在預快取清單的檔案應交給瀏覽器處理！');
    for (const [name, original] of originals) {
        if (original) Object.defineProperty(globalThis, name, original);
        else delete globalThis[name];
    }
    console.log('✓ 新版尚未套用時，已安裝的版本不會混入新檔案');
}
{
    const { initPWA } = await import('../src/pwa.js');
    const original = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    const countReloads = async (controller, changes) => {
        let reloads = 0;
        const serviceWorker = Object.assign(new EventTarget(), {
            controller,
            register: async () => Object.assign(new EventTarget(), { waiting: null })
        });
        Object.defineProperty(globalThis, 'navigator', { value: { serviceWorker }, configurable: true });
        globalThis.window = Object.assign(new EventTarget(), { location: { reload: () => { reloads++; } } });
        globalThis.document = { getElementById: () => Object.assign(new EventTarget(), { hidden: true }) };
        initPWA();
        for (let i = 0; i < changes; i++) {
            serviceWorker.controller = {};
            serviceWorker.dispatchEvent(new Event('controllerchange'));
        }
        await new Promise(r => setTimeout(r, 0));
        return reloads;
    };
    if (await countReloads(null, 1) !== 0) throw new Error('首次開啟、離線快取剛裝好時，頁面不可自己重新載入！');
    if (await countReloads(null, 2) !== 1) throw new Error('首次開啟後直接套用更新時，頁面必須重新載入一次！');
    if (await countReloads({}, 1) !== 1) throw new Error('套用更新後，頁面必須重新載入一次！');
    if (await countReloads({}, 2) !== 1) throw new Error('同一頁不可重複重新載入！');
    Object.defineProperty(globalThis, 'navigator', original);
    delete globalThis.window;
    delete globalThis.document;
    console.log('✓ 首次開啟不會自己重新載入，套用更新時只重新載入一次');
}
console.log('所有 PWA 自動化測試全部成功！');