---
name: mst-android
description: Operate an authorized Android device on MST over HTTPS, with managed task sessions, batches, compressed screenshots, and UI trees.
---

# MST Android 设备操作

准备 MST API Token、用户指定的数字 `deviceId` 和任务说明。使用运行环境里的 `MST_TOKEN`，或从 `MST_TOKEN_FILE` 读取。Token 只放在发给 MST 的 `SonicToken` 请求头，避免写入聊天、URL 和日志。HTTPS 操作无需浏览器、ADB 登记或动态端口。

默认站点 `https://mst.zotpaper.cn`。下文路径均相对于 `/server/api/controller/remote-sessions`。POST 请求体为 JSON，使用 `Content-Type: application/json`。JSON 成功响应为 `code: 2000`，结果在 `data`。即使 HTTP 是 200，也检查业务 `code`。截图接口成功时直接返回 JPEG。

## 每次任务

1. `POST /server/api/controller/remote-sessions`，请求体 `{"deviceId":123,"durationMinutes":15,"taskRef":"my-unique-job-id"}`。把示例 `123` 换成用户指定的 ID，为每次任务生成新的 `taskRef`。保存响应的 `data.id` 为 `sessionId`，以及 `data.controlId`。可选的 `GET /server/api/controller/remote-sessions?deviceId=123` 可以查指定设备的会话。设备已占用时报告状态并停止申请，创建接口没有接管参数。
2. 先用 `/task-ui-tree` 识别可见文本和可点击控件，必要时调用 `/task-screenshot` 获取画面。所有带会话的请求均使用此次返回的两个标识。
3. `POST /task-actions` 按顺序执行动作。每次新的批次使用一个新 UUID `requestId`。同一批次重试须保留原 UUID 和请求体。如结果不明，先看设备当前状态，避免重复操作。
4. 长任务可用 `POST /renew` 续期，传入 `sessionId`、`controlId`、`durationMinutes`（5–1440）。到期或控制权变化时停止发送操作。
5. 在清理阶段先停止本任务的操作，再调用 `POST /task-finished`，传入此次任务的 `sessionId` 和 `controlId`。只清理自己成功创建的会话。如果失去控制，使用旧标识报告自己的任务已停止，不能操作或释放接管后的控制通道。

## 批量操作示例

`POST /task-actions`

```json
{
  "sessionId": "SESSION_ID_FROM_START",
  "controlId": "CONTROL_ID_FROM_START",
  "requestId": "22f06db1-8a55-4db6-968e-47f932674449",
  "actions": [
    {"type":"launch","package":"com.android.settings"},
    {"type":"wait","ms":300}
  ],
  "returnUiTree": true
}
```

支持 `tap`（`x,y`）、`swipe`（`x1,y1,x2,y2,durationMs`）、`launch`（`package`）、`key`（`keycode`）、`text`（`value`，先聚焦输入框）和 `wait`（`ms`）。一批最多 10 个动作，显式等待合计最多 5 秒。检查 `data.steps`、`data.completed` 和 `data.elapsedMs`，前一步失败后的动作标为 `not_run`。可以用 `"returnScreenshot":{"width":480,"quality":55}` 一次拿回 `data.screenshot.jpeg`（Base64）。返回图或树失败时分别检查 `screenshotError`、`uiTreeError`。

## 画面和控件

- `POST /task-ui-tree` 请求体 `{"sessionId":"...","controlId":"..."}`，读取 `data.nodes` 和 `bounds`。`status=empty` 时可改用截图。`truncated` 表示结果有省略。
- `POST /task-screenshot` 请求体 `{"sessionId":"...","controlId":"...","width":480,"quality":55}`，默认宽 480、质量 55，响应最大 80,000 字节。缩略图上的点击坐标需换算回设备坐标。用 `X-MST-Source-Width` 除以 `X-MST-Image-Width` 得横向比例，用对应的 Height 头得纵向比例。控件树的 `bounds` 已是设备坐标。

## 出错时

- 创建时收到 `4006` 和「该设备已有远程会话」时，报告设备已占用。其他 `4006` 请查看服务返回的消息，不能只看数字判断占用。
- `DEVICE_OFFLINE` 时报告设备离线。`CONTROL_CHANGED_OR_OCCUPIED` 时停止控制。`INVALID_ACTIONS` 时修正请求。`RESULT_UNKNOWN` 时先观察设备，再判断是否还需要执行。
- 已登记且确实需要 ADB 的工具可用 `POST /adb-task`，传入当前 `sessionId`、`controlId` 和 `registrationId` 获取有效地址。控制权被接管后，任务应停止，等用户授权新的会话。
