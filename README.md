# 智能家具助手：起床语音场景原型

这是一个本地 Web 原型，用来验证“闹钟响起后进入起床交互状态”的体验。

面试演示可以直接看 [DEMO_GUIDE.md](./DEMO_GUIDE.md)。页面里已经加了“一键面试演示”、演示脚本按钮和 Agent 决策流，适合屏幕共享讲解。

公网演示链接：

```text
https://renshizhendeshale.github.io/smart-furniture-assistant-demo/
```

## 能做什么

- 设置早晨闹钟，定时或手动触发。
- 闹钟后进入“起床交互”状态。
- 支持语音播报和语音识别；浏览器不支持时可用文字输入。
- 可以问“今天天气如何”，天气数据来自 Open-Meteo，默认城市是 New York City。
- Web demo 和 iPhone 原生 App 都可以问“今天有什么新闻”“新闻简报”。GitHub Pages 版本读取发布时生成的事实新闻快照 `news.json`；本地 Node 版本通过 `/api/news` 读取 BBC 中文、BBC World、NPR News、NYTimes Technology 和 Home Assistant Blog 等公开 RSS，并显示来源、发布时间和原文链接。
- 可以说“打开窗帘”“开灯”“启动咖啡机”“再睡十分钟”。
- 可以点“一键面试演示”，自动展示闹钟触发、起床模式、多设备联动、天气新闻简报和 Agent Trace。
- 右侧状态机会显示当前处于待机、响铃、交互、识别意图还是执行动作。

## 本地运行

在这个目录启动带事实新闻接口的 Node 服务：

```bash
node server.js
```

然后打开：

```text
http://localhost:4173
```

建议先点“启用语音”，浏览器可能会请求麦克风权限。天气如果勾选“优先使用当前位置”，浏览器也可能会请求定位权限；拒绝后会退回到默认城市。

事实新闻接口可以直接检查：

```text
http://localhost:4173/api/news
```

## 手机端试用

手机和 Mac 连接同一个 Wi-Fi，然后在这个目录运行：

```bash
./start-mobile.sh
```

脚本会打印一个类似这样的地址：

```text
http://10.20.15.14:4173
```

在手机浏览器里打开这个地址就可以试用。局域网 HTTP 页面在部分手机浏览器里可能不能使用语音识别或定位，文字输入、闹钟状态、家具控制和城市天气仍然可以用；要完整使用麦克风权限，后续可以加 HTTPS 本地证书或部署到 HTTPS 地址。

页面里有“手机语音检测”。如果它提示不是 HTTPS，这不是按钮坏了，而是手机浏览器的安全限制：网页要直接听麦克风，通常必须在 HTTPS 或 localhost 里运行。局域网 `http://10.x.x.x` 适合先看界面和打字测试，不适合做稳定语音输入。

## iPhone 原生 App

原生 iOS 版本在：

```text
iOSApp/SmartFurnitureAssistant.xcodeproj
```

它不依赖手机浏览器，使用 iOS 系统的麦克风、语音识别和语音播报能力。已经实现：

- 授权麦克风和语音识别。
- 模拟响铃后进入起床交互状态。
- 直接听你说“今天天气如何”“打开窗帘”“开灯”“启动咖啡机”“再睡十分钟”。
- 用 Open-Meteo 查询默认城市天气。
- 显示早间新闻，并可以语音播报新闻简报。
- 显示家具状态和对话记录。

在真机使用：

1. 打开 `iOSApp/SmartFurnitureAssistant.xcodeproj`。
2. 在 Xcode 顶部选择你的 iPhone。
3. 到 Signing & Capabilities 里选择你的 Apple Team。
4. 点 Run。
5. 手机上第一次打开时允许“麦克风”和“语音识别”。

当前 Xcode Signing 已选择 `Harry Miao (Personal Team)`，命令行真机构建已经通过。
