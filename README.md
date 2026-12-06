# 一秒變身聖誕小精靈 — Version A（Cursor／程式）

iPad Safari PWA 攤位原型。面孔偵測用 MediaPipe Face Landmarker（裝置端），唔做伺服器上傳。

## 本地預覽
任何靜態伺服器，例如：
```bash
cd /workspace/carnival-xmas-elf-booth-a && python3 -m http.server 8787
```
相機需要 HTTPS（或 localhost）。

## iPad 安裝（Add to Home Screen）
1. 用 **Safari** 開啟正式 HTTPS 網址  
2. 分享 → **加入主畫面**  
3. 由主畫面圖示開啟（fullscreen）  
4. 第一次撳「開始玩」時允許相機  
5. 建議開 **輔助使用 → 引導使用模式（Guided Access）** 鎖住此 App，避免小朋友離開  
6. 橫向放置支架較佳（manifest 設 landscape）

## 私隱
- 相機畫面只在本機處理與影相  
- 無 analytics SDK  
- Service worker 只快取本站靜態檔；MediaPipe 模型由 CDN 載入（首次需網絡）

## 功能說明
- 造型：聖誕老人／鹿鹿／雪人／聖誕小精靈（landmarks 疊加，非真人換臉）  
- 張嘴觸發下雪或煙花；另有大掣「特效」作 fallback（舉手偵測喺 iPad Safari 唔穩定，故唔依賴）  
- 影相後顯示「完成！可以蓋印換禮物」→「下一位」
