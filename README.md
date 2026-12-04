# secinfo

資安事件時間軸查詢 / 管理系統。公開查詢頁顯示事件時間軸、月別統計圖表與篩選搜尋；管理後台提供事件的新增、編輯、刪除，以及與 GitHub repo 之間的資料匯出／匯入。

## 技術棧

- Node.js + Express
- SQLite（`node:sqlite` 內建模組，無需額外安裝資料庫）
- 前端為純 HTML / CSS / vanilla JS，無框架

## 啟動方式

```bash
npm install
node server.js
```

啟動後：
- 查詢頁：`http://localhost:3000`
- 管理後台：`http://localhost:3000/admin/login.html`

首次啟動會自動建立一組管理員帳號（`admin`），初始密碼只會在終端機輸出時顯示一次，請登入後盡快於管理後台「變更密碼」。

## 目錄結構

```
server.js          Express 伺服器與 API
db.js              SQLite 初始化、使用者驗證、產業別／狀態代碼表
github.js          與 GitHub Contents API 互動（匯出／匯入資料）
public/            前端靜態檔案（查詢頁、管理後台）
scripts/           一次性匯入腳本
data/              執行期資料（SQLite 檔、設定檔；不納入版本控制）
```

## 資料匯入

`scripts/import-tw-incidents.js` 會讀取 `data/source/` 下的原始資料並寫入資料庫，該原始資料檔本身未納入版本控制。

## GitHub 同步

管理後台可設定一組 GitHub Personal Access Token（建議使用 fine-grained token，僅授權目標 repo 的 Contents 讀寫），用來把目前資料庫內容匯出成 JSON 存回 repo，或是反向從 repo 讀回。Token 僅儲存在伺服器本機的檔案中，不會透過 API 回傳。
