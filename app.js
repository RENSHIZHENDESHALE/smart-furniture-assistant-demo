const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const DEFAULT_CITY = "New York City";

const els = {
  clock: document.querySelector("#clock"),
  statePill: document.querySelector("#statePill"),
  stageTitle: document.querySelector("#stageTitle"),
  stageDescription: document.querySelector("#stageDescription"),
  runDemoBtn: document.querySelector("#runDemoBtn"),
  routineDemoBtn: document.querySelector("#routineDemoBtn"),
  comboDemoBtn: document.querySelector("#comboDemoBtn"),
  briefDemoBtn: document.querySelector("#briefDemoBtn"),
  resetDemoBtn: document.querySelector("#resetDemoBtn"),
  refreshNewsBtn: document.querySelector("#refreshNewsBtn"),
  newsStatus: document.querySelector("#newsStatus"),
  newsSummary: document.querySelector("#newsSummary"),
  newsList: document.querySelector("#newsList"),
  alarmTime: document.querySelector("#alarmTime"),
  alarmArmed: document.querySelector("#alarmArmed"),
  cityInput: document.querySelector("#cityInput"),
  useLocation: document.querySelector("#useLocation"),
  autoListen: document.querySelector("#autoListen"),
  saveAlarmBtn: document.querySelector("#saveAlarmBtn"),
  enableVoiceBtn: document.querySelector("#enableVoiceBtn"),
  simulateAlarmBtn: document.querySelector("#simulateAlarmBtn"),
  listenBtn: document.querySelector("#listenBtn"),
  diagnoseVoiceBtn: document.querySelector("#diagnoseVoiceBtn"),
  voiceStatusText: document.querySelector("#voiceStatusText"),
  voiceStatusDetails: document.querySelector("#voiceStatusDetails"),
  clearLogBtn: document.querySelector("#clearLogBtn"),
  textCommandForm: document.querySelector("#textCommandForm"),
  textCommand: document.querySelector("#textCommand"),
  conversationLog: document.querySelector("#conversationLog"),
  lightsDevice: document.querySelector("#lightsDevice"),
  curtainsDevice: document.querySelector("#curtainsDevice"),
  coffeeDevice: document.querySelector("#coffeeDevice"),
  lightsState: document.querySelector("#lightsState"),
  curtainsState: document.querySelector("#curtainsState"),
  coffeeState: document.querySelector("#coffeeState"),
  stepIdle: document.querySelector("#stepIdle"),
  stepRinging: document.querySelector("#stepRinging"),
  stepSession: document.querySelector("#stepSession"),
  stepIntent: document.querySelector("#stepIntent"),
  stepAction: document.querySelector("#stepAction"),
  agentTrace: document.querySelector("#agentTrace"),
};

const DEMO_WEATHER = {
  location: { name: "Arlington，Virginia" },
  current: {
    weather_code: 2,
    temperature_2m: 22,
    apparent_temperature: 23,
    precipitation: 0,
    wind_speed_10m: 9,
  },
  daily: {
    temperature_2m_max: [28],
    temperature_2m_min: [19],
    precipitation_probability_max: [20],
  },
};

const NEWS_REFRESH_MS = 10 * 60 * 1000;
const NEWS_CACHE_KEY = "liveNewsItems";

const storage = {
  get(key, fallback) {
    try {
      const value = localStorage.getItem(key);
      return value === null ? fallback : JSON.parse(value);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  },
};

const state = {
  mode: "idle",
  alarmArmed: storage.get("alarmArmed", true),
  alarmTime: storage.get("alarmTime", "07:30"),
  city: normalizeCityName(storage.get("city", DEFAULT_CITY)),
  useLocation: storage.get("useLocation", true),
  autoListen: storage.get("autoListen", true),
  newsItems: storage.get(NEWS_CACHE_KEY, []),
  newsBriefing: storage.get("newsBriefing", null),
  newsStatus: storage.get("newsStatus", "loading"),
  newsFetchedAt: storage.get("newsFetchedAt", ""),
  newsFailures: [],
  newsLoading: false,
  newsError: "",
  lastAlarmKey: "",
  isSpeaking: false,
  isListening: false,
  voiceEnabled: false,
  sessionTimer: null,
  recognition: null,
  audioContext: null,
  toneTimer: null,
  demoRunning: false,
  agentSteps: storage.get("agentSteps", [
    { label: "Observe", text: "等待闹钟或用户输入。" },
    { label: "Intent", text: "尚未识别意图。" },
    { label: "Plan", text: "暂无动作计划。" },
    { label: "Act", text: "设备保持当前状态。" },
    { label: "Respond", text: "等待下一次播报。" },
  ]),
  devices: storage.get("devices", {
    lights: false,
    curtains: false,
    coffee: false,
  }),
  messages: storage.get("messages", [
    {
      role: "assistant",
      text: "我在待机。闹钟响后，我会进入起床交互状态，你可以直接问天气或控制家具。",
    },
  ]),
};

const modeText = {
  idle: "待机",
  ringing: "闹钟响起",
  morning: "起床交互",
  listening: "正在听",
  thinking: "识别意图",
  responding: "语音播报",
  action: "执行动作",
  snoozed: "已再睡",
};

const stageCopy = {
  idle: {
    title: "等待早晨闹钟",
    description: "设置闹钟后，响铃会进入起床交互状态。你可以问天气、让它开灯、打开窗帘，或者说再睡十分钟。",
  },
  ringing: {
    title: "早上好，该起床了",
    description: "闹钟已经触发。助手会先播报问候，然后进入短时间对话，等待你的下一句话。",
  },
  morning: {
    title: "可以直接问我",
    description: "现在处于起床交互状态。你可以说：今天天气如何、打开窗帘、开灯、启动咖啡机、再睡十分钟。",
  },
  listening: {
    title: "我正在听你说",
    description: "说完后我会判断你是在问天气、控制家具、查看安排，还是想再睡一会。",
  },
  thinking: {
    title: "正在识别你的意图",
    description: "我会根据当前的早晨场景理解你的话，不需要你每次都重新说明背景。",
  },
  responding: {
    title: "正在语音播报",
    description: "回答结束后，我会继续保留一段时间的起床对话状态，方便你接着问。",
  },
  action: {
    title: "已执行早晨动作",
    description: "家具状态已经更新。你还可以继续问天气、开关设备，或结束起床会话。",
  },
  snoozed: {
    title: "已帮你再睡一会",
    description: "新的闹钟已经顺延。到时间后会再次进入起床交互状态。",
  },
};

function init() {
  els.alarmTime.value = state.alarmTime;
  els.alarmArmed.checked = state.alarmArmed;
  els.cityInput.value = state.city;
  els.useLocation.checked = state.useLocation;
  els.autoListen.checked = state.autoListen;

  addMobileAccessNotice();
  setupRecognition();
  bindEvents();
  renderVoiceDiagnostics();
  tick();
  render();
  loadNews({ quiet: true });

  window.setInterval(tick, 1000);
  window.setInterval(() => loadNews({ quiet: true }), NEWS_REFRESH_MS);
}

function bindEvents() {
  els.runDemoBtn.addEventListener("click", () => runInterviewDemo());
  els.routineDemoBtn.addEventListener("click", () => handleUserInput("起床模式", "演示脚本"));
  els.comboDemoBtn.addEventListener("click", () => handleUserInput("开灯并打开窗帘", "演示脚本"));
  els.briefDemoBtn.addEventListener("click", () => handleUserInput("今天的天气和新闻", "演示脚本"));
  els.resetDemoBtn.addEventListener("click", resetDemo);
  els.refreshNewsBtn.addEventListener("click", () => loadNews({ force: true }));
  els.saveAlarmBtn.addEventListener("click", saveSettings);
  els.enableVoiceBtn.addEventListener("click", enableVoice);
  els.simulateAlarmBtn.addEventListener("click", () => triggerAlarm("手动模拟"));
  els.listenBtn.addEventListener("click", startListening);
  els.diagnoseVoiceBtn.addEventListener("click", () => {
    renderVoiceDiagnostics(true);
  });
  els.clearLogBtn.addEventListener("click", clearLog);

  els.textCommandForm.addEventListener("submit", (event) => {
    event.preventDefault();
    const text = els.textCommand.value.trim();
    if (!text) return;
    els.textCommand.value = "";
    handleUserInput(text, "文字");
  });

  els.lightsDevice.addEventListener("click", () => toggleDevice("lights"));
  els.curtainsDevice.addEventListener("click", () => toggleDevice("curtains"));
  els.coffeeDevice.addEventListener("click", () => toggleDevice("coffee"));
}

function addMobileAccessNotice() {
  const isLocalHost = ["localhost", "127.0.0.1", "::1", ""].includes(window.location.hostname);
  const noticeKey = `mobile-http-notice-${window.location.hostname}`;
  if (window.isSecureContext || isLocalHost || storage.get(noticeKey, false)) return;

  addMessage(
    "system",
    "当前是局域网 HTTP 访问。手机上可以试用文字交互和家具控制；如果浏览器拦截语音识别或定位，后续需要换成 HTTPS。"
  );
  storage.set(noticeKey, true);
}

function setupRecognition() {
  if (!isSpeechRecognitionAllowedHere()) {
    addMessage("system", "当前访问方式不是安全上下文，手机浏览器通常不会允许网页直接听麦克风。");
    return;
  }

  if (!SpeechRecognition) {
    addMessage("system", "当前浏览器不支持语音识别，可以继续用文字输入测试完整流程。");
    return;
  }

  state.recognition = new SpeechRecognition();
  state.recognition.lang = "zh-CN";
  state.recognition.continuous = false;
  state.recognition.interimResults = false;

  state.recognition.addEventListener("start", () => {
    state.isListening = true;
    state.mode = "listening";
    render();
  });

  state.recognition.addEventListener("result", (event) => {
    const result = event.results?.[0]?.[0]?.transcript?.trim();
    if (result) handleUserInput(result, "语音");
  });

  state.recognition.addEventListener("error", (event) => {
    state.isListening = false;
    state.mode = "morning";
    addMessage("system", `语音识别没有成功：${event.error}。你可以点“开始听你说”再试一次，或直接打字。`);
    render();
  });

  state.recognition.addEventListener("end", () => {
    state.isListening = false;
    if (state.mode === "listening") state.mode = "morning";
    render();
  });
}

function tick() {
  const now = new Date();
  els.clock.textContent = now.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });

  if (!state.alarmArmed) return;
  const current = toTimeValue(now);
  const alarmKey = `${now.toDateString()}-${state.alarmTime}`;
  if (current === state.alarmTime && state.lastAlarmKey !== alarmKey) {
    state.lastAlarmKey = alarmKey;
    triggerAlarm("定时闹钟");
  }
}

function toTimeValue(date) {
  return `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
}

function saveSettings() {
  state.alarmTime = els.alarmTime.value || "07:30";
  state.alarmArmed = els.alarmArmed.checked;
  state.city = normalizeCityName(els.cityInput.value.trim() || DEFAULT_CITY);
  state.useLocation = els.useLocation.checked;
  state.autoListen = els.autoListen.checked;

  storage.set("alarmTime", state.alarmTime);
  storage.set("alarmArmed", state.alarmArmed);
  storage.set("city", state.city);
  storage.set("useLocation", state.useLocation);
  storage.set("autoListen", state.autoListen);

  const status = state.alarmArmed ? `闹钟已设置为 ${state.alarmTime}` : "闹钟已暂停";
  addMessage("system", `${status}。默认天气城市：${state.city}。`);
  assistantSay(`${status}。早上我会进入起床对话状态。`);
  render();
}

async function enableVoice() {
  renderVoiceDiagnostics(true);

  if ("AudioContext" in window || "webkitAudioContext" in window) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    state.audioContext = state.audioContext || new AudioContextClass();
    if (state.audioContext.state === "suspended") {
      await state.audioContext.resume();
    }
  }

  state.voiceEnabled = true;
  await loadVoices();
  const diagnostics = getVoiceDiagnostics();
  if (!diagnostics.canRecognizeSpeech) {
    addMessage("system", diagnostics.primaryIssue);
    assistantSay("我现在可以语音播报，但这个手机浏览器还不能让我直接听你说话。请看手机语音检测里的原因。");
  } else {
    addMessage("system", "语音已启用。浏览器可能会弹出麦克风权限，请选择允许。");
    assistantSay("语音已经启用。早上好，我可以在闹钟后继续听你说话。");
  }
  render();
}

function loadVoices() {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) {
      resolve();
      return;
    }

    const voices = window.speechSynthesis.getVoices();
    if (voices.length) {
      resolve();
      return;
    }

    window.speechSynthesis.onvoiceschanged = () => resolve();
    window.setTimeout(resolve, 700);
  });
}

function triggerAlarm(source) {
  stopTone();
  clearSessionTimer();
  state.mode = "ringing";
  addMessage("system", `${source}触发，进入起床交互状态。`);
  playAlarmTone();
  render();

  const greeting = "早上好，该起床了。你可以问我今天天气如何，也可以让我打开窗帘、开灯，或者说再睡十分钟。";
  assistantSay(greeting, async () => {
    stopTone();
    enterMorningSession();
    if (state.autoListen) {
      await delay(250);
      startListening();
    }
  });
}

function enterMorningSession() {
  state.mode = "morning";
  clearSessionTimer();
  state.sessionTimer = window.setTimeout(() => {
    if (["morning", "listening"].includes(state.mode)) {
      state.mode = "idle";
      addMessage("system", "起床交互状态已超时，回到待机。");
      render();
    }
  }, 120000);
  render();
}

function clearSessionTimer() {
  if (state.sessionTimer) {
    window.clearTimeout(state.sessionTimer);
    state.sessionTimer = null;
  }
}

function startListening() {
  renderVoiceDiagnostics();

  const diagnostics = getVoiceDiagnostics();
  if (!diagnostics.canRecognizeSpeech) {
    addMessage("system", diagnostics.primaryIssue);
    state.mode = "morning";
    render();
    return;
  }

  if (!state.recognition) {
    addMessage("system", "这个浏览器没有开放语音识别。你可以在输入框里打字测试同样的对话。");
    render();
    return;
  }

  try {
    state.recognition.start();
  } catch {
    addMessage("system", "我已经在听了，等这次识别结束后再点一次。");
    render();
  }
}

async function handleUserInput(text, source) {
  addMessage("user", text, source);
  state.mode = "thinking";
  setAgentTrace([
    { label: "Observe", text: `收到用户输入：“${text}”。` },
    { label: "Intent", text: "正在识别是否属于天气、新闻、家居控制或起床流程。" },
    { label: "Plan", text: "等待意图分类结果。" },
    { label: "Act", text: "尚未执行设备动作。" },
    { label: "Respond", text: "准备生成自然语言回复。" },
  ]);
  render();

  const normalized = text.toLowerCase().replace(/\s+/g, "");
  const homeActions = collectHomeActions(normalized);

  if (includesAny(normalized, ["起床模式", "早安模式", "起床流程", "帮我起床", "我醒了", "morningroutine"])) {
    await handleMorningRoutineIntent();
  } else if (includesAny(normalized, ["天气", "气温", "下雨", "weather"]) && includesAny(normalized, ["新闻", "简报", "brief", "news"])) {
    await handleBriefingIntent();
  } else if (includesAny(normalized, ["新闻", "简报", "brief", "news"])) {
    await handleNewsIntent();
  } else if (includesAny(normalized, ["天气", "气温", "下雨", "weather"])) {
    await handleWeatherIntent();
  } else if (includesAny(normalized, ["再睡", "稍后", "十分钟", "snooze"])) {
    snooze(10);
  } else if (homeActions.length) {
    applyHomeActions(homeActions);
  } else if (includesAny(normalized, ["日程", "安排", "schedule"])) {
    setAgentTrace([
      { label: "Observe", text: "用户询问日程。" },
      { label: "Intent", text: "识别为 calendar intent。" },
      { label: "Plan", text: "当前 demo 暂未连接真实日历，先说明后续集成点。" },
      { label: "Act", text: "不调用外部日历，保持起床会话。" },
      { label: "Respond", text: "明确能力边界，避免假装有真实日历数据。" },
    ]);
    assistantSay("目前还没有接入真实日历。这个原型会先保留早晨对话状态，后续可以接你的日历或提醒事项。", enterMorningSession);
  } else if (includesAny(normalized, ["结束", "不用了", "谢谢", "stop"])) {
    state.mode = "idle";
    clearSessionTimer();
    setAgentTrace([
      { label: "Observe", text: "用户结束会话。" },
      { label: "Intent", text: "识别为 stop intent。" },
      { label: "Plan", text: "退出起床交互状态。" },
      { label: "Act", text: "清理会话计时器。" },
      { label: "Respond", text: "告知已回到待机。" },
    ]);
    assistantSay("好的，我先回到待机。需要我时再叫我。");
  } else {
    state.mode = "morning";
    setAgentTrace([
      { label: "Observe", text: "收到模糊输入。" },
      { label: "Intent", text: "没有命中已支持的意图。" },
      { label: "Plan", text: "保持当前起床上下文，并提示可用能力。" },
      { label: "Act", text: "不执行设备动作。" },
      { label: "Respond", text: "引导用户用天气、新闻、家居或再睡指令继续。" },
    ]);
    assistantSay("我理解你还在起床场景里。现在我能处理天气、窗帘、灯、咖啡机、再睡十分钟和结束会话。");
  }
}

async function handleMorningRoutineIntent() {
  const actions = [
    { device: "lights", value: true },
    { device: "curtains", value: true },
    { device: "coffee", value: true },
  ];
  setAgentTrace([
    { label: "Observe", text: "用户触发“起床模式”。" },
    { label: "Intent", text: "识别为 morning_routine：早晨场景编排。" },
    { label: "Plan", text: "开灯、打开窗帘、启动咖啡机，然后播报天气和新闻。" },
    { label: "Act", text: "准备调用 3 个家居工具和 2 个信息工具。" },
    { label: "Respond", text: "生成适合起床场景的简短语音回复。" },
  ]);
  setDevices(actions);
  addMessage("system", "起床模式已执行：卧室灯、窗帘、咖啡机已联动。");
  await handleBriefingIntent("好的，起床模式已开启。卧室灯已打开，窗帘已拉开，咖啡机已启动。");
}

async function handleBriefingIntent(prefix = "") {
  const weather = await getWeatherWithFallback();
  await ensureNewsLoaded();
  const location = weather.location || { name: state.city };
  const weatherLine = buildWeatherSpeech(location, weather);
  const newsLine = buildNewsSpeech();
  const speech = `${prefix ? `${prefix} ` : ""}${weatherLine} 新闻简报：${newsLine}`;

  state.mode = "responding";
  setAgentTrace([
    { label: "Observe", text: "用户需要天气和新闻。" },
    { label: "Intent", text: "识别为 morning_brief：组合信息查询。" },
    { label: "Plan", text: "先获取天气，再整理新闻条目，最后合成语音播报。" },
    { label: "Act", text: "调用天气工具和事实新闻聚合接口，保留来源、发布时间和链接。" },
    { label: "Respond", text: "用一段自然语言把天气、风险提示和新闻摘要串起来。" },
  ]);
  addMessage("system", "天气和新闻简报已生成。");
  assistantSay(speech, enterMorningSession);
}

async function handleNewsIntent() {
  await ensureNewsLoaded();
  setAgentTrace([
    { label: "Observe", text: "用户询问新闻或简报。" },
    { label: "Intent", text: "识别为 news_brief intent。" },
    { label: "Plan", text: "读取事实新闻源，优先保留多来源和可追溯链接。" },
    { label: "Act", text: buildNewsTraceText() },
    { label: "Respond", text: "按来源和主题播报最新新闻摘要。" },
  ]);
  assistantSay(`新闻简报：${buildNewsSpeech()}`, enterMorningSession);
}

function buildNewsSpeech() {
  if (!state.newsItems.length) {
    return "事实新闻源还没有连接成功，请稍后点刷新新闻。";
  }

  if (state.newsBriefing?.spokenText) {
    return state.newsBriefing.spokenText;
  }

  return state.newsItems
    .slice(0, 4)
    .map((item) => `${item.category || "新闻"}方面，${item.source}：${item.title}。${item.summary || ""}`)
    .join(" ");
}

async function ensureNewsLoaded() {
  if (state.newsItems.length && !["loading", "unavailable"].includes(state.newsStatus)) return;
  await loadNews({ force: true, quiet: true });
}

async function loadNews(options = {}) {
  const { force = false, quiet = false } = options;
  if (state.newsLoading) return;

  const lastFetchTime = Date.parse(state.newsFetchedAt || "");
  const hasFreshNews = state.newsItems.length && Number.isFinite(lastFetchTime) && Date.now() - lastFetchTime < NEWS_REFRESH_MS;
  if (!force && hasFreshNews) return;

  state.newsLoading = true;
  state.newsStatus = state.newsItems.length ? "refreshing" : "loading";
  state.newsError = "";
  render();

  try {
    const payload = await fetchNewsPayload(force);
    const items = Array.isArray(payload.articles) ? payload.articles : [];
    if (!items.length) {
      throw new Error("新闻接口没有返回可展示条目");
    }

    state.newsItems = items;
    state.newsBriefing = payload.briefing || buildFallbackBriefing(items);
    state.newsStatus = payload.status || "live";
    state.newsFetchedAt = payload.fetchedAt || new Date().toISOString();
    state.newsFailures = Array.isArray(payload.failures) ? payload.failures : [];
    storage.set(NEWS_CACHE_KEY, state.newsItems);
    storage.set("newsBriefing", state.newsBriefing);
    storage.set("newsStatus", state.newsStatus);
    storage.set("newsFetchedAt", state.newsFetchedAt);

    if (!quiet) {
      const sources = uniqueValues(state.newsItems.map((item) => item.source)).join("、");
      addMessage("system", `事实新闻已刷新：${state.newsItems.length} 条，来源：${sources}。`);
    }
  } catch (error) {
    state.newsError = error?.message || "事实新闻源暂时不可用";
    state.newsStatus = state.newsItems.length ? "cached" : "unavailable";
    state.newsFailures = [];

    if (!quiet) {
      addMessage("system", `事实新闻刷新失败：${state.newsError}。${state.newsItems.length ? "先显示上次成功读取的新闻。" : "请确认已用 Node 服务启动页面。"}`);
    }
  } finally {
    state.newsLoading = false;
    render();
  }
}

async function fetchNewsPayload(force) {
  const urls = getNewsApiUrls(force);
  let lastError;

  for (const url of urls) {
    try {
      const response = await fetch(url, {
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!response.ok) {
        throw new Error(`${url} 返回 ${response.status}`);
      }

      return await response.json();
    } catch (error) {
      lastError = error;
    }
  }

  throw lastError || new Error("新闻接口暂时不可用");
}

function getNewsApiUrls(force) {
  const refreshQuery = force ? `?refresh=1&ts=${Date.now()}` : "";
  const staticQuery = force ? `?ts=${Date.now()}` : "";
  if (window.location.protocol === "file:") {
    return [`http://127.0.0.1:4173/api/news${refreshQuery}`, `./news.json${staticQuery}`];
  }
  if (window.location.hostname.endsWith("github.io")) {
    return [`./news.json${staticQuery}`];
  }
  return [`/api/news${refreshQuery}`, `./news.json${staticQuery}`];
}

function buildNewsTraceText() {
  if (state.newsStatus === "live") return "所有配置的事实新闻源读取成功。";
  if (state.newsStatus === "partial") return `部分事实新闻源读取成功，失败来源 ${state.newsFailures.length} 个。`;
  if (state.newsStatus === "stale") return "实时新闻源本次失败，正在使用服务端上次成功缓存。";
  if (state.newsStatus === "cached") return "实时新闻源本次失败，正在使用浏览器上次成功缓存。";
  return "事实新闻源暂时不可用，等待用户刷新。";
}

function buildNewsStatusText() {
  const timeText = state.newsFetchedAt ? `更新时间：${formatDateTime(state.newsFetchedAt)}` : "尚未成功更新";

  if (state.newsLoading && state.newsItems.length) return `正在刷新事实新闻。${timeText}`;
  if (state.newsLoading) return "正在连接事实新闻源。";
  if (state.newsStatus === "live") return `实时事实新闻已连接。${timeText}`;
  if (state.newsStatus === "partial") return `部分事实新闻源已连接，${state.newsFailures.length} 个来源暂时失败。${timeText}`;
  if (state.newsStatus === "stale") return `实时源暂时失败，显示服务端上次成功缓存。${timeText}`;
  if (state.newsStatus === "cached") return `实时源暂时失败，显示浏览器上次成功缓存。${timeText}`;
  if (state.newsError) return `事实新闻暂时不可用：${state.newsError}`;
  return "事实新闻源暂时不可用。";
}

function buildFallbackBriefing(items) {
  const categories = uniqueValues(items.map((item) => item.category || "新闻")).slice(0, 3);
  const bullets = items.slice(0, 3).map((item) => `${item.category || "新闻"}：${item.title}（${item.source}）。`);
  const lead = `已读取 ${items.length} 条事实新闻，重点集中在${categories.join("、")}。`;
  return {
    title: "今日新闻汇总",
    lead,
    bullets,
    projectNote: "页面会把新闻、天气和家居控制合成早晨 Agent 的一个连续体验。",
    spokenText: `${lead} ${bullets.join(" ")}`,
  };
}

function formatDateTime(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "未知";
  return date.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function uniqueValues(values) {
  return Array.from(new Set(values.filter(Boolean)));
}

async function handleWeatherIntent() {
  addMessage("system", "正在查询天气。");
  setAgentTrace([
    { label: "Observe", text: "用户询问天气。" },
    { label: "Intent", text: "识别为 weather intent。" },
    { label: "Plan", text: "优先使用定位；失败时用默认城市；网络失败时用 demo 兜底。" },
    { label: "Act", text: "准备调用 Open-Meteo 天气工具。" },
    { label: "Respond", text: "播报温度、体感、降雨概率和出门建议。" },
  ]);
  render();

  try {
    const weather = await getWeatherWithFallback();
    const location = weather.location || { name: state.city };
    const line = buildWeatherSpeech(location, weather);
    assistantSay(line, enterMorningSession);
  } catch (error) {
    state.mode = "morning";
    const line = buildWeatherSpeech(DEMO_WEATHER.location, DEMO_WEATHER);
    assistantSay(`天气工具暂时不可用，我先用演示数据兜底。${line}`, enterMorningSession);
  }
}

async function getWeatherWithFallback() {
  try {
    const location = await resolveLocation();
    const weather = await fetchWeather(location);
    return { ...weather, location };
  } catch {
    return DEMO_WEATHER;
  }
}

async function resolveLocation() {
  if (state.useLocation && "geolocation" in navigator) {
    try {
      const position = await getCurrentPosition({ timeout: 6000 });
      return {
        name: "当前位置",
        latitude: position.coords.latitude,
        longitude: position.coords.longitude,
      };
    } catch {
      addMessage("system", "当前位置没有拿到，改用默认城市查询天气。");
    }
  }

  const city = normalizeCityName(state.city || DEFAULT_CITY);
  const url = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=5&language=zh&format=json`;
  const response = await fetch(url);
  if (!response.ok) throw new Error("城市查询接口没有响应");
  const payload = await response.json();
  const first = pickBestLocation(payload.results || [], city);
  if (!first) throw new Error(`没有找到城市：${city}`);

  return {
    name: [first.name, first.admin1, first.country].filter(Boolean).join("，"),
    latitude: first.latitude,
    longitude: first.longitude,
  };
}

function getCurrentPosition(options) {
  return new Promise((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      maximumAge: 10 * 60 * 1000,
      ...options,
    });
  });
}

async function fetchWeather(location) {
  const params = new URLSearchParams({
    latitude: String(location.latitude),
    longitude: String(location.longitude),
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m",
    daily: "temperature_2m_max,temperature_2m_min,precipitation_probability_max",
    timezone: "auto",
    forecast_days: "1",
  });

  const response = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`);
  if (!response.ok) throw new Error("天气接口没有响应");
  return response.json();
}

function buildWeatherSpeech(location, weather) {
  const current = weather.current || {};
  const daily = weather.daily || {};
  const description = describeWeatherCode(current.weather_code);
  const temp = round(current.temperature_2m);
  const feels = round(current.apparent_temperature);
  const max = round(daily.temperature_2m_max?.[0]);
  const min = round(daily.temperature_2m_min?.[0]);
  const rain = daily.precipitation_probability_max?.[0] ?? 0;
  const wind = round(current.wind_speed_10m);
  const umbrella = rain >= 45 || Number(current.precipitation || 0) > 0 ? "建议出门带伞。" : "今天不太像是必须带伞的天气。";

  return `${location.name}今天${description}，现在大约 ${temp} 摄氏度，体感 ${feels} 度。最高 ${max} 度，最低 ${min} 度，降雨概率 ${rain}%，风速约 ${wind} 公里每小时。${umbrella}`;
}

function collectHomeActions(text) {
  const actions = [];

  if (includesAny(text, ["窗帘", "curtain", "blinds"])) {
    const close = includesAny(text, ["关", "关闭", "拉上", "close"]);
    actions.push({ device: "curtains", value: !close });
  }

  if (includesAny(text, ["灯", "light", "lamp"])) {
    const off = includesAny(text, ["关灯", "关闭灯", "灭", "off"]);
    actions.push({ device: "lights", value: !off });
  }

  if (includesAny(text, ["咖啡", "coffee"])) {
    const off = includesAny(text, ["关", "关闭", "停止", "off", "stop"]);
    actions.push({ device: "coffee", value: !off });
  }

  return actions;
}

function applyHomeActions(actions) {
  setAgentTrace([
    { label: "Observe", text: "用户输入包含家居设备。" },
    { label: "Intent", text: "识别为 smart_home_control intent。" },
    { label: "Plan", text: `计划执行 ${actions.length} 个设备动作。` },
    { label: "Act", text: actions.map((action) => `${deviceName(action.device)} → ${action.value ? "打开" : "关闭"}`).join("；") },
    { label: "Respond", text: "确认动作执行结果，并保持早晨会话上下文。" },
  ]);
  setDevices(actions);
  const speech = actions.map((action) => `${deviceName(action.device)}已${action.value ? "打开" : "关闭"}`).join("，");
  state.mode = "action";
  assistantSay(`好的，${speech}。`, enterMorningSession);
  render();
}

function handleCurtainIntent(text) {
  const open = includesAny(text, ["开", "打开", "拉开", "open"]);
  const close = includesAny(text, ["关", "关闭", "拉上", "close"]);
  if (close && !open) {
    setDevice("curtains", false, "窗帘已经关上。");
  } else {
    setDevice("curtains", true, "窗帘已经打开，让房间亮起来。");
  }
}

function handleLightIntent(text) {
  const off = includesAny(text, ["关", "关闭", "灭", "off"]);
  if (off) {
    setDevice("lights", false, "卧室灯已经关闭。");
  } else {
    setDevice("lights", true, "卧室灯已经打开。");
  }
}

function toggleDevice(device) {
  const next = !state.devices[device];
  const names = {
    lights: "卧室灯",
    curtains: "窗帘",
    coffee: "咖啡机",
  };
  setDevice(device, next, `${names[device]}已${next ? "打开" : "关闭"}。`);
}

function setDevice(device, value, speech) {
  setDevices([{ device, value }]);
  state.mode = "action";
  assistantSay(speech, enterMorningSession);
  render();
}

function setDevices(actions) {
  actions.forEach((action) => {
    state.devices[action.device] = action.value;
  });
  storage.set("devices", state.devices);
  render();
}

function deviceName(device) {
  return {
    lights: "卧室灯",
    curtains: "窗帘",
    coffee: "咖啡机",
  }[device] || "设备";
}

async function runInterviewDemo() {
  if (state.demoRunning) return;
  state.demoRunning = true;
  resetDemo(false);
  addMessage("system", "面试演示开始：下面会自动走一遍早晨 Agent 流程。");
  state.mode = "ringing";
  setAgentTrace([
    { label: "Observe", text: "闹钟触发，用户刚醒。" },
    { label: "Intent", text: "进入 morning_session，上下文变成早晨起床场景。" },
    { label: "Plan", text: "先问候，再等待用户自然语言指令。" },
    { label: "Act", text: "播放闹钟提示，展示房间状态。" },
    { label: "Respond", text: "提示用户可以问天气或控制家居。" },
  ]);
  render();

  await delay(850);
  addMessage("assistant", "早上好，该起床了。你可以直接说：起床模式，或者问今天的天气和新闻。");
  enterMorningSession();

  await delay(1050);
  await handleUserInput("起床模式", "演示脚本");

  await delay(1500);
  await handleUserInput("开灯并打开窗帘", "演示脚本");

  await delay(1200);
  await handleUserInput("今天的天气和新闻", "演示脚本");

  state.demoRunning = false;
}

function resetDemo(announce = true) {
  stopTone();
  clearSessionTimer();
  state.mode = "idle";
  state.devices = { lights: false, curtains: false, coffee: false };
  state.messages = [];
  state.agentSteps = [
    { label: "Observe", text: "等待闹钟或用户输入。" },
    { label: "Intent", text: "尚未识别意图。" },
    { label: "Plan", text: "暂无动作计划。" },
    { label: "Act", text: "设备保持当前状态。" },
    { label: "Respond", text: "等待下一次播报。" },
  ];
  storage.set("devices", state.devices);
  storage.set("messages", state.messages);
  storage.set("agentSteps", state.agentSteps);
  if (announce) addMessage("system", "Demo 已重置，可以重新演示。");
  render();
}

function snooze(minutes) {
  const next = new Date(Date.now() + minutes * 60 * 1000);
  state.alarmTime = toTimeValue(next);
  state.alarmArmed = true;
  state.mode = "snoozed";
  els.alarmTime.value = state.alarmTime;
  els.alarmArmed.checked = true;
  storage.set("alarmTime", state.alarmTime);
  storage.set("alarmArmed", true);
  stopTone();
  clearSessionTimer();
  assistantSay(`好的，帮你再睡 ${minutes} 分钟。新的闹钟时间是 ${state.alarmTime}。`);
  render();
}

function assistantSay(text, after) {
  addMessage("assistant", text);
  speak(text).finally(() => {
    if (typeof after === "function") after();
  });
}

function speak(text) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window) || !state.voiceEnabled) {
      resolve();
      return;
    }

    window.speechSynthesis.cancel();
    const previousMode = state.mode;
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    utterance.voice =
      voices.find((voice) => voice.lang === "zh-CN") ||
      voices.find((voice) => voice.lang.startsWith("zh")) ||
      null;
    utterance.lang = utterance.voice?.lang || "zh-CN";
    utterance.rate = 0.96;
    utterance.pitch = 1.02;

    utterance.addEventListener("start", () => {
      state.isSpeaking = true;
      state.mode = "responding";
      render();
    });

    utterance.addEventListener("end", () => {
      state.isSpeaking = false;
      if (state.mode === "responding") state.mode = previousMode;
      render();
      resolve();
    });

    utterance.addEventListener("error", () => {
      state.isSpeaking = false;
      if (state.mode === "responding") state.mode = previousMode;
      render();
      resolve();
    });

    window.speechSynthesis.speak(utterance);
  });
}

function playAlarmTone() {
  if (!state.audioContext) return;

  let pulses = 0;
  state.toneTimer = window.setInterval(() => {
    if (pulses >= 7) {
      stopTone();
      return;
    }
    pulses += 1;
    const oscillator = state.audioContext.createOscillator();
    const gain = state.audioContext.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = pulses % 2 ? 784 : 659;
    gain.gain.setValueAtTime(0.0001, state.audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.18, state.audioContext.currentTime + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, state.audioContext.currentTime + 0.28);
    oscillator.connect(gain).connect(state.audioContext.destination);
    oscillator.start();
    oscillator.stop(state.audioContext.currentTime + 0.32);
  }, 430);
}

function stopTone() {
  if (state.toneTimer) {
    window.clearInterval(state.toneTimer);
    state.toneTimer = null;
  }
}

function addMessage(role, text, source = "") {
  state.messages.push({
    role,
    source,
    text,
    at: new Date().toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
    }),
  });

  state.messages = state.messages.slice(-36);
  storage.set("messages", state.messages);
}

function setAgentTrace(steps) {
  state.agentSteps = steps;
  storage.set("agentSteps", state.agentSteps);
}

function clearLog() {
  state.messages = [];
  storage.set("messages", state.messages);
  addMessage("system", "对话记录已清空。");
  render();
}

function includesAny(text, terms) {
  return terms.some((term) => text.includes(term));
}

function isSpeechRecognitionAllowedHere() {
  return window.isSecureContext || isLocalDevHost();
}

function isLocalDevHost() {
  return ["localhost", "127.0.0.1", "::1", ""].includes(window.location.hostname);
}

function getVoiceDiagnostics() {
  const isSecure = window.isSecureContext;
  const speechRecognitionSupported = Boolean(SpeechRecognition);
  const microphoneApiSupported = Boolean(navigator.mediaDevices?.getUserMedia);
  const mediaRecorderSupported = Boolean(window.MediaRecorder);
  const speechSynthesisSupported = "speechSynthesis" in window;
  const isLocalHost = isLocalDevHost();
  const isMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const protocol = window.location.protocol.replace(":", "") || "file";
  const host = window.location.host || "本地文件";

  let primaryIssue = "";
  if (!isSecure && !isLocalHost) {
    primaryIssue = `当前页面是 ${protocol.toUpperCase()} 的 ${host}，手机浏览器通常不会开放麦克风。需要 HTTPS 地址。`;
  } else if (!speechRecognitionSupported) {
    primaryIssue = "当前浏览器没有开放 SpeechRecognition，所以不能直接把你说的话变成文字。";
  } else if (!microphoneApiSupported) {
    primaryIssue = "当前浏览器没有开放麦克风 API，无法开始听你说话。";
  }

  return {
    isSecure,
    isLocalHost,
    isMobile,
    protocol,
    host,
    speechRecognitionSupported,
    microphoneApiSupported,
    mediaRecorderSupported,
    speechSynthesisSupported,
    canRecognizeSpeech: isSpeechRecognitionAllowedHere() && speechRecognitionSupported,
    primaryIssue: primaryIssue || "当前浏览器具备网页语音识别能力，可以点“开始听你说”测试。",
  };
}

function renderVoiceDiagnostics(announce = false) {
  const diagnostics = getVoiceDiagnostics();
  const rows = [
    {
      text: diagnostics.isSecure || diagnostics.isLocalHost
        ? "访问环境：安全上下文，可以申请麦克风权限。"
        : "访问环境：不是 HTTPS/localhost，手机端麦克风会被浏览器限制。",
      status: diagnostics.isSecure || diagnostics.isLocalHost ? "ready" : "blocked",
    },
    {
      text: diagnostics.speechRecognitionSupported
        ? "语音识别：浏览器提供 SpeechRecognition。"
        : "语音识别：浏览器没有提供 SpeechRecognition，需要换浏览器或接入后端语音转文字。",
      status: diagnostics.speechRecognitionSupported ? "ready" : "blocked",
    },
    {
      text: diagnostics.microphoneApiSupported
        ? "麦克风接口：浏览器提供 getUserMedia。"
        : "麦克风接口：当前页面拿不到 getUserMedia，通常是因为非 HTTPS。",
      status: diagnostics.microphoneApiSupported ? "ready" : "blocked",
    },
    {
      text: diagnostics.speechSynthesisSupported
        ? "语音播报：浏览器可以播报助手回答。"
        : "语音播报：当前浏览器不支持 speechSynthesis。",
      status: diagnostics.speechSynthesisSupported ? "ready" : "blocked",
    },
  ];

  els.voiceStatusText.textContent = diagnostics.primaryIssue;
  els.voiceStatusDetails.innerHTML = rows
    .map((row) => `<li class="${row.status}">${escapeHtml(row.text)}</li>`)
    .join("");

  if (announce) {
    addMessage("system", diagnostics.primaryIssue);
    render();
  }
}

function normalizeCityName(city) {
  const trimmed = String(city || "").trim();
  if (/^new york$/i.test(trimmed)) return "New York City";
  return trimmed || DEFAULT_CITY;
}

function pickBestLocation(results, city) {
  if (!results.length) return null;
  const normalizedCity = normalizeSearchTerm(city);
  return [...results].sort((a, b) => scoreLocation(b, normalizedCity) - scoreLocation(a, normalizedCity))[0];
}

function scoreLocation(location, normalizedCity) {
  const name = normalizeSearchTerm(location.name);
  const admin = normalizeSearchTerm(location.admin1 || "");
  const country = normalizeSearchTerm(location.country || "");
  let score = Number(location.population || 0) / 100000;
  if (name === normalizedCity) score += 120;
  if (`${name} ${admin} ${country}`.includes(normalizedCity)) score += 40;
  if (normalizedCity.includes(name)) score += 10;
  if (location.feature_code === "PPLC") score += 15;
  if (location.feature_code === "PPLA" || location.feature_code === "PPLA2") score += 8;
  return score;
}

function normalizeSearchTerm(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");
}

function describeWeatherCode(code) {
  const codes = {
    0: "晴朗",
    1: "大体晴朗",
    2: "局部多云",
    3: "多云",
    45: "有雾",
    48: "有雾凇",
    51: "小毛毛雨",
    53: "中等毛毛雨",
    55: "较强毛毛雨",
    56: "有冻毛毛雨",
    57: "有较强冻毛毛雨",
    61: "小雨",
    63: "中雨",
    65: "大雨",
    66: "有冻雨",
    67: "有较强冻雨",
    71: "小雪",
    73: "中雪",
    75: "大雪",
    77: "有雪粒",
    80: "有阵雨",
    81: "有中等阵雨",
    82: "有强阵雨",
    85: "有阵雪",
    86: "有强阵雪",
    95: "有雷暴",
    96: "有雷暴和小冰雹",
    99: "有雷暴和强冰雹",
  };
  return codes[code] || "天气状况未知";
}

function round(value) {
  if (value === undefined || value === null || Number.isNaN(Number(value))) return "--";
  return Math.round(Number(value));
}

function delay(ms) {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function render() {
  const copy = stageCopy[state.mode] || stageCopy.idle;
  els.statePill.textContent = modeText[state.mode] || "待机";
  els.stageTitle.textContent = copy.title;
  els.stageDescription.textContent = copy.description;

  document.body.classList.toggle("lights-on", state.devices.lights);
  document.body.classList.toggle("curtains-open", state.devices.curtains);
  document.body.classList.toggle("is-speaking", state.isSpeaking);
  document.body.classList.toggle("is-listening", state.isListening);

  if (document.activeElement !== els.alarmTime) els.alarmTime.value = state.alarmTime;
  els.alarmArmed.checked = state.alarmArmed;
  if (document.activeElement !== els.cityInput) els.cityInput.value = state.city;
  els.useLocation.checked = state.useLocation;
  els.autoListen.checked = state.autoListen;

  els.listenBtn.disabled = !state.recognition;
  els.listenBtn.textContent = state.isListening ? "正在听你说" : "开始听你说";

  els.lightsState.textContent = state.devices.lights ? "打开" : "关闭";
  els.curtainsState.textContent = state.devices.curtains ? "打开" : "关闭";
  els.coffeeState.textContent = state.devices.coffee ? "运行中" : "待机";
  els.lightsDevice.classList.toggle("active", state.devices.lights);
  els.curtainsDevice.classList.toggle("active", state.devices.curtains);
  els.coffeeDevice.classList.toggle("active", state.devices.coffee);

  const activeSteps = {
    stepIdle: ["idle", "snoozed"].includes(state.mode),
    stepRinging: state.mode === "ringing",
    stepSession: ["morning", "listening", "responding"].includes(state.mode),
    stepIntent: state.mode === "thinking",
    stepAction: state.mode === "action",
  };

  for (const [key, isActive] of Object.entries(activeSteps)) {
    els[key].classList.toggle("active", isActive);
  }

  els.conversationLog.innerHTML = state.messages
    .map((message) => {
      const speaker = message.role === "user" ? `你${message.source ? ` · ${message.source}` : ""}` : message.role === "assistant" ? "助手" : "系统";
      return `<div class="message ${message.role}"><strong>${escapeHtml(speaker)}${message.at ? ` · ${escapeHtml(message.at)}` : ""}</strong>${escapeHtml(message.text)}</div>`;
    })
    .join("");
  els.conversationLog.scrollTop = els.conversationLog.scrollHeight;

  els.agentTrace.innerHTML = state.agentSteps
    .map((step, index) => `<div class="trace-step"><span>${index + 1}</span><strong>${escapeHtml(step.label)}</strong><p>${escapeHtml(step.text)}</p></div>`)
    .join("");

  els.newsStatus.textContent = buildNewsStatusText();
  els.refreshNewsBtn.disabled = state.newsLoading;
  els.refreshNewsBtn.textContent = state.newsLoading ? "…" : "↻";
  els.newsSummary.innerHTML = state.newsItems.length ? renderNewsBriefing(state.newsBriefing || buildFallbackBriefing(state.newsItems)) : "";

  if (!state.newsItems.length) {
    els.newsList.innerHTML = `
      <article class="news-card news-card-empty">
        <div class="news-meta">
          <span>事实新闻</span>
          <em>RSS/API</em>
        </div>
        <h3>还没有读到事实新闻</h3>
        <p>请用 Node 服务启动页面，或点击刷新事实新闻。成功后这里会显示真实来源、发布时间和原文链接。</p>
      </article>
    `;
  } else {
    els.newsList.innerHTML = state.newsItems.map(renderNewsCard).join("");
  }
}

function renderNewsBriefing(briefing) {
  const bullets = Array.isArray(briefing?.bullets) ? briefing.bullets : [];
  return `
    <article class="briefing-card">
      <div class="briefing-heading">
        <span>智能汇总</span>
        <strong>${escapeHtml(briefing?.title || "今日新闻汇总")}</strong>
      </div>
      <p>${escapeHtml(briefing?.lead || "已读取事实新闻，正在生成汇总。")}</p>
      <ul>
        ${bullets.map((bullet) => `<li>${escapeHtml(bullet)}</li>`).join("")}
      </ul>
      ${briefing?.projectNote ? `<p class="briefing-note">${escapeHtml(briefing.projectNote)}</p>` : ""}
    </article>
  `;
}

function renderNewsCard(item) {
  const publishedText = item.publishedAt ? formatDateTime(item.publishedAt) : "发布时间未知";
  const url = safeUrl(item.url);

  return `
    <article class="news-card">
      <div class="news-meta">
        <span>${escapeHtml(item.category || "新闻")}</span>
        <em>${escapeHtml(item.source || "未知来源")}</em>
        <time datetime="${escapeHtml(item.publishedAt || "")}">${escapeHtml(publishedText)}</time>
      </div>
      <h3>
        <a href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.title || "未命名新闻")}</a>
      </h3>
      <p>${escapeHtml(item.summary || "点击标题查看原文。")}</p>
    </article>
  `;
}

function safeUrl(value) {
  try {
    const url = new URL(value, window.location.href);
    return ["http:", "https:"].includes(url.protocol) ? url.href : "#";
  } catch {
    return "#";
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

init();
