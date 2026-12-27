## 變更內容

請簡述這個 PR 做了什麼，以及為什麼需要這個改動。

## 相關 Issue

Closes #

## 變更類型

- [ ] 錯誤修正（`fix`）
- [ ] 新增功能（`feat`）
- [ ] 文件（`docs`）
- [ ] 重構或格式調整（`refactor` / `style`）
- [ ] 其他：

## 測試方式

- [ ] 已執行 `test/` 下全部 `bun test/verify_*.js` 驗證腳本，且全數通過
- [ ] 已在桌機尺寸實際遊玩確認
- [ ] 已在手機尺寸實際遊玩確認

## 截圖或錄影

如果畫面或輸出有變化，請附上修改前後的截圖或錄影；沒有的話可以刪除這個段落。

## 檢查清單

- [ ] 我已閱讀[貢獻指南](https://github.com/Scorpio-meow/Liquid-Cipher/blob/main/CONTRIBUTING.md)並同意遵守[行為準則](https://github.com/Scorpio-meow/Liquid-Cipher/blob/main/CODE_OF_CONDUCT.md)
- [ ] Commit 訊息符合 Conventional Commits 格式
- [ ] 這個 PR 只處理一件事
- [ ] 若行為、操作或設定有變動，已同步更新 README
- [ ] 新增或更名 `src/` 下的檔案時，已更新 `sw.js` 的 `PRECACHE_ASSETS`
- [ ] 修改會被快取的檔案時，已更新 `sw.js` 的 `CACHE_NAME`（`bun test/verify_pwa.js` 會印出新的名稱）
- [ ] 新的互動可以只用鍵盤完成，且動畫有尊重 `prefers-reduced-motion`
