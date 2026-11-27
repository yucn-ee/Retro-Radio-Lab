# 完整遊戲整合前依賴審查

審查基準為 `codex/storybook-player` 的 `682d078`，以及實際 fetch 的 `origin/feat/receiver-mvp-dsp` `2894864`。Receiver Core、Kiro 規格和遊戲設計文件與該遠端快照一致。本文件依競賽範圍採用 **Task B、C、D、E**。舊文件中的 Task A 仍需由正式規格維護者同步更新。

## 現行入口與正式事件接點

| 入口 | 目前可重用的行為 | 正式接線所需 |
| --- | --- | --- |
| 序章與 Workshop | `game-preview.html` 使用 `mountPrologue().showOnce(begin)`；結束後進入同頁的五章原型，該原型有獨立的收音機設定 | 由單一遊戲宿主接手序章 callback。準備好共用的 `ReceiverState` 後，將實際電源切換送為 `power.changed`。標題關閉只交還輸入，首次開機才由 Director 進入 `static` |
| Service Bench | 獨立頁面以唯一的頁內 `ReceiverState` 驅動測量。正式 P0 走 `requestRender`、`onRenderResult`、`onRenderError`。`task-select` 只換預覽情境 | 正式宿主須在 Workshop、Radio 與 Analyzer 共用同一個 store 與量測生命週期。接 `tuning.changed`、`tuning.committed`、`filter.changed`、`view.changed`，P1 到位後接 `detector.committed`、`audioFilter.committed`。同一操作只送一次真正的 render commit。響應 Director 的 `setAnalyzer`、`setReceiver` |
| 桌上線索與筆記本 | `mountDeskNote(onRead)` 在打開正面時回呼。翻至原本的小貓照片沒有獨立事件。Service Bench 的 Engineering notes 可開啟錄音工作臺照片 | 接收 `setNote` 與 `unlockNotebook`。在頁面確實顯示時送 `object.opened`，區分 `desk-note` 正面與背面、`cassette-case` 背面、`notebook` 頁碼或頁 ID。Bench 的 `case-note-open` 目前只是回到同一張便條，正式卡帶盒與背面閱讀事件仍需接。桌上小貓照片與錄音照片各有自己的用途 |
| Storybook Player | `showCutscene({ id, captionId, mode? })`、`openRecordingPhoto()`、`dismiss()` 已可呼叫，Storybook 入口已驗收六段 | 正式宿主掛載一個 Player，共用給 Director 和筆記本。現有 Bench 照片入口會自己延遲掛載一個；整合時改由宿主傳入同一個照片開啟方法。讀完、略過和中斷結果只供呈現管理 |
| 廣播與結局 | 五章原型使用自己的文字、逐字稿及 `advanceChapter` 路徑。Bench 的 farewell、ending 屬於 Debug 預覽 | 由 Director 接收 `cue.marker`、`cue.ended`、逐字稿讀至末尾、`chapter.actionPressed`、`power.changed` 和 `idle.tick`。舊的 `transcript.opened` 只代表打開，正式結束條件還需要明確的閱讀完成訊號 |

上表的序章與結局來自 [game-preview/main.ts](../../src/game-preview/main.ts)、[story.ts](../../src/game-preview/story.ts) 與 [prologue.ts](../../src/game-preview/prologue.ts)。Bench 接點見 [main.ts](../../src/service-bench/main.ts)、[measurement-feed.ts](../../src/service-bench/measurement-feed.ts)、[views.ts](../../src/service-bench/views.ts)、[notebook.ts](../../src/service-bench/notebook.ts) 及 [desk-note.ts](../../src/game-preview/desk-note.ts)。目前 Bench 的 Workshop 連結會跨頁載入 `game-preview.html`。現行入口間沒有共用遊戲工作階段。

## 七個故事節點與六張插畫

| 故事節點 | 正式觸發與交接 | 插畫 |
| --- | --- | --- |
| 0 · `intro` — The last repair | 序章、維修標籤。玩家操作電源後以 `power.changed{on:true}` 進入 `static` | 無 |
| 1 · `static` — Something in the static | 共用 store 上執行 Task B。正式結果為 `PASS`，並達成 Bobo 可見且連續調諧 2 秒後進 `listener`。調諧狀態依正式映射與接收狀態取得，沿用目前契約對 Station A 的定義 | 無 |
| 2 · `listener` — A little listener | 首次翻到桌上小貓照片，送 `object.opened{ id:"desk-note", side:"back" }`。收到 `bobo.clicked` 且看過照片後完成命名，接著顯示 **Play the tape** | `ill1 / cap.ill1` The First Encounter，照片之後。 `ill2 / cap.ill2` The Listener，命名之後、播放磁帶之前 |
| 3 · `storm` — The storm night | **Play the tape** 觸發 11 月 3 日廣播。正式 audio owner 回報 `cue.marker{ cueId:"vo.nov3.signoff", marker:"cut" }` 和廣播結束訊號。Task C 通過、廣播達到中斷並完成、卡帶盒背面已閱讀才能進 `wait`。未通過可重播 | `ill3 / cap.ill3` The Storm，播放磁帶時。中斷重用同一張 `ill3 / cap.ill3.cut`，帶上 `mode:"storm-cut"`。 `ill4 / cap.ill4` The Morning After，首次讀完卡帶盒背面 |
| 4 · `wait` — Stay tuned | 以 `setReceiver` 進入 RC 與 Service Mode，依次通過 D、E，再關閉 Service Mode 與 Analyzer。回到收音機後累計在調諧狀態陪伴約 12 秒，失調或關機時暫停 | `ill5 / cap.ill5` Grandpa’s Recording，陪伴約 9 秒的錄音卡嗒聲處，亦可從筆記本靜音開啟 |
| 5 · `farewell` — One more good night | B–E 已通過且陪伴完成後準備 11 月 4 日的正式接收器渲染。播放完成或讀完逐字稿，才開放 **Stay with Bobo** | 無，場景留在收音機 |
| 6 · `ending` — A place to stay | `power.changed{on:false}` 觸發 Bobo 留下的正式結局。另有 20 秒 idle 的文字後備路徑。**Play again** 回到序章並建立乾淨的工作階段 | `ill6 / cap.ill6` Home，關機後 Bobo 仍在。它不取代關機互動；規格只在這個觸發點指定插畫，idle 後備不等待該插畫 |

來源為 [故事稿 §5–6、§9](../game-design/story-rewrite.md)、[流程 §3、§6](../game-design/gameplay-flow.md)、[事件契約 §8–13](../game-design/integration-contract.md) 與 [插畫資料](../../src/storybook/scenes.ts)。六張均可略過，略過不能代替讀取關鍵物件或通過任務。

**繪本銜接的邊界。** 現用 `showModal()` 會暫時攔住 Bench 輸入。Task C 的調整仍須發生在可操作的 Bench，Director 不應等待整個繪本 promise 才啟用旋鈕或處理磁帶事件。正式接線需驗證開場演出如何交還控制，以及較晚到達的中斷 marker 如何處理。現在只在 `ill3` 還開啟時以同一個 promise 原位換成暗場；若玩家已略過，直接再送中斷請求會重開繪本。正式宿主應只更新尚在閱讀的同一段演出，重播則使用新一輪 cue。這項時序尚未接到正式 Director。

## Task B–E 與 Kiro 依賴

| 任務 | 正式依賴 | 審查結果 |
| --- | --- | --- |
| **B · Frequency Tuning** | 同設定的完美調諧參考渲染。實測 `receptionMetrics.levelLossDb1000` 與 `fidelityDeltaDb` | P0 已有調諧映射與 RF 譜，兩個評估欄位尚未運算。舊五章用頻率等於 1080 的快捷條件不能接到正式通關 |
| **C · RF Band-pass Filtering** | 正式 `dirDb` 與 `fidelity1700Db`；帶入 B 階段原有的調諧、濾波設定；兩段獨立事件表示磁帶達到中斷與卡帶盒背面閱讀 | P0 已有有效通帶與響應，評估數字尚未運算。舊五章的固定 NARROW 通關規則也須排除。Kiro 要在無天線操作的預設條件下實測可通過的區域 |
| **D · Envelope Detector Calibration** | 進入 RC 與 Service Mode；正式 `detectorMetrics.trackingErrorPost`、`efficiency`，另需 Broadcast Check Clip 的檢波結果 | P0 接受狀態欄位，但仍執行 ideal 檢波，`detectorMetrics` 是 `null`。RC 旋鈕仍停用。缺少校驗語音時需有明確 unavailable 原因 |
| **E · Audio Low-pass Filtering** | D 已通過；實測 `hissReductionDb`、`voiceLossDb1000`、`voiceLossDb1700`，及通過含 LPF 的 Broadcast Check，須有 `broadcastIncludesAudioLpf` | P0 無可調 LPF 或上述量測，LPF 旋鈕仍停用。Tau 要繼續可調，正式失敗原因可引回 Tau，無需抹除 D 的已通過紀錄 |

共用的公開介面缺口如下。

- [Receiver Core 公開匯出](../../src/receiver/index.ts) 已有 `TaskStatus` 和 `TaskResult` 型別，尚無正式 `TaskId`、`TaskResults`、`onTaskResults` 或可供 UI 消費的評估流程。建議 Kiro 鎖定 B–E 鍵名、`reasonKey`、評估情境、重置政策，並確認 callback 如何識別當前 commit generation 或等價資訊。只有正式評估器連續兩次合格的 commit 能產生 PASS，HOLD、重繪、舊 publication 及切換 Debug 預覽均不算。Bench 本地八個 `TaskId` 是預覽 ID，不能當成正式任務鍵。
- Kiro Task 16 的正式告別廣播渲染尚未公開。契約提出 `prepareFinalBroadcast(state)`，名稱和失敗、取消、載入介面待確認。正式播放需要用鎖定的最終接收器快照，並驗證關機、重玩或離開後的晚到渲染不會重新播放。素材或執行失敗時仍需逐字稿後備；清晰原始語音只作為 DSP 的輸入。
- Kiro Task 19–21 預定提供七節點 Director、插畫 ID 和筆記本 unlock 對照。本分支已有可接收 `showCutscene` 的呈現層；正式 Director、UI 事件映射、筆記本頁 ID/解鎖和完整逐字稿事件仍待整合。預覽照片入口目前不做解鎖判定。
- Bench 的即時 publication 檢查目前只比較調諧與 RF 頻寬。加入 D/E 後，要把改變結果的 RC、LPF、Service Mode 等納入當前快照的比對和 commit 失效判定。P0 的 Tuned 使用「目前結果含 measured offset」表示有接收；該值不足以代替 Director 的 Station A 規則或正式任務結果。

### Task A 審查結論

目前 `src/game-preview`、`src/service-bench`、`src/storybook` 無 Task A 關卡條件或獨立天線操作。Bench 只有 B–E 工程選項。Core 的 `antennaAngleDeg` 屬共用狀態相容性欄位；它本身不會阻止進度。現行分支也尚未具備正式七章通關路徑。

**正式接線仍有確定的規格阻塞。** [整合契約 §11](../game-design/integration-contract.md#11-beat-state-machine) 使用 `A PASS && B PASS` 離開 `static`，並用 A–E 全數通過鎖定 `farewell`。故事稿、流程和 [Kiro Task 15／19](../../.kiro/specs/receiver-mvp-dsp/tasks.md) 仍保有五任務說明。正式實作前，需把 `static` 改為只等 B 及原有調諧／Bobo 條件，`farewell` 只等 B–E 及陪伴完成。原因鍵、發出評估的任務集合、提示與筆記本解鎖規則均要確認沒有 A 依賴。保留 DSP 可使用的固定相容性設定，並由 Kiro 確認其下 B–E 都有可操作的通過區間。無需刪除 Core 相容欄位，也不能用預先填入的 PASS 解除舊門檻。

## 音訊所有權

**現行結果。** `storybook-preview.html` 單獨啟用 `assetAudio:true`，播放可選的音樂、雨聲、語音與卡嗒聲。Bench 的照片使用預設靜音播放器，開合時不啟動任何新音訊，也不打斷已在播放的 P0 receiver buffer。Bench 的 `createBenchPlayback` 由每筆當前 measured publication 驅動，能停止或淡出單一迴圈。分離入口的結果只證明現在不會由照片或獨立繪本在同一個 Bench 工作階段啟動重複音訊。

正式宿主需要一個具備 cue 所有權的播放層，才能一起使用多個畫面。建議沿用契約的 `playCue`、`stopCue`、`setGain`；所有權可依下表驗收。

| 時機 | 所有權與互斥要求 |
| --- | --- |
| 正式繪本及筆記本 | 以預設 `assetAudio:false` 掛載播放器。Player 只顯示字幕、插畫與暗場，獨立預覽的音樂、雨聲、分段語音和卡嗒聲不在正式宿主自行啟動。筆記本照片可在現有收聽狀態下安靜開合 |
| P0 收音機／Service Mode | 量測繼續讀 `RenderResult`，播放最多保留一個 receiver program。正式整合要把 Bench 目前自動播放的 buffer 交由 cue owner 控制，避免同時啟動 `createCueController` 的 receiver loop 與相同的程式內容。增益變更與淡出只發生在播放層 |
| Storm | 正式 owner 播一份 11 月 3 日語音資產。正式 whistle leak 如已可用，按實測結果混入獨立的 whistle，避免再疊加含同一來源的 P0 完整混合 buffer。預錄若已帶雨，單獨雨聲應按素材編排做交接，避免重疊。Cut marker 只由這個 owner 發出一次，卡嗒聲與暗場同輪觸發。語音缺失時以核准字幕時序產生 marker／ended；它們不代表 Task C 通過 |
| 音樂及環境 | 各保留一個場景擁有者。音樂是否在廣播期間壓低，由正式混音控制。雨聲和背景音樂的資產未交付，現階段無法聽測正式音量或混音過渡 |
| Farewell、關機、重玩 | 淡出原 receiver program，再播最終校準渲染一次。失調時只更新增益，不重啟或重新排程。關機取消舊工作階段的有效播放，清除持續的 receiver cue；重玩須清除音軌、藏於 Director 的計時器、訂閱與舊 promise 回呼。文字後備依正式契約繼續 |

參考 [Bench playback](../../src/service-bench/playback.ts)、[Receiver cues](../../src/receiver/cues.ts)、[Storybook player](../../src/storybook/player.ts)、[preview audio](../../src/storybook/sound.ts) 與 [audio cue sheet](../game-design/audio-cue-sheet.md)。正式圖檔與資產音訊沿用 [素材交接規格](storybook-player.md)。所有佔位、檔名映射與替換入口保留。

## 接線前的驗收重點

1. Kiro 提供 B–E 真實結果、RC 與 LPF 鏈、最終廣播和 Director 公開介面後，以單一遊戲宿主接好序章、Bench、物件事件和結局。只讓正式 `task.result` 影響通關，同時以測試確認不存在 A 鍵或天線操作依賴。
2. 在同一輪 Chromium 遊戲中從序章走到關機結局。記錄真正的四次任務 PASS 轉換、兩次連續 qualifying commits、Storm 重播、讀完卡帶盒、失調／關機暫停陪伴及 idle/重玩分支。核對 `showCutscene` 六張與略過後的 marker 行為。
3. 以已交付的音訊做實際容器、source 和字幕時序驗收。確認照片靜音、廣播只播放一次、切換音訊匯流排不會重複建立 program，且正式素材缺失時仍能閱讀。現在無法完成此項端到端驗收。

## 本次驗證

- `npm run typecheck`、`npm test`、`npm run build` 全通過，42 個測試檔共 516 項。
- Chromium 桌機確認序章結束後回到本地原型的 `intro`。未啟動 Service Bench 或 Receiver Core 渲染。
- Chromium 在 1366×768 及 390×844 確認 Bench 的工程選項只有 B–E。實際開啟並關閉筆記本照片時，Web Audio 維持原來的一個 P0 播放來源，照片未建立額外媒體音軌。關機後來源停止。
- 獨立 Storybook 預覽未啟動 Receiver Core 渲染或播放來源，缺少音訊時保留字幕。這項檢查未使用替代通關或假音訊，也未進行正式素材的主觀試聽。
