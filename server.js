const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT || 4173);
const ROOT = __dirname;
const NEWS_CACHE_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 8000;

const NEWS_FEEDS = [
  {
    id: "google-ai",
    category: "AI 与科技",
    source: "Google 新闻 / AI",
    url: "https://news.google.com/rss/search?q=AI%20%E4%BA%BA%E5%B7%A5%E6%99%BA%E8%83%BD&hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    useItemSource: true,
  },
  {
    id: "google-smart-home",
    category: "智能家居",
    source: "Google 新闻 / 智能家居",
    url: "https://news.google.com/rss/search?q=%E6%99%BA%E8%83%BD%E5%AE%B6%E5%B1%85&hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    useItemSource: true,
  },
  {
    id: "google-tech",
    category: "科技",
    source: "Google 新闻 / 科技",
    url: "https://news.google.com/rss/search?q=%E7%A7%91%E6%8A%80&hl=zh-CN&gl=CN&ceid=CN:zh-Hans",
    useItemSource: true,
  },
  {
    id: "bbc-zh",
    category: "中文新闻",
    source: "BBC 中文",
    url: "https://feeds.bbci.co.uk/zhongwen/simp/rss.xml",
  },
  {
    id: "rfi-cn",
    category: "国际",
    source: "RFI 中文",
    url: "https://www.rfi.fr/cn/rss",
  },
];

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".md": "text/markdown; charset=utf-8",
};

let newsCache = {
  fetchedAtMs: 0,
  payload: null,
};

const server = http.createServer(async (req, res) => {
  try {
    const requestUrl = new URL(req.url, `http://${req.headers.host || `${HOST}:${PORT}`}`);

    if (req.method === "OPTIONS") {
      sendJson(res, 204, {});
      return;
    }

    if (requestUrl.pathname === "/api/news") {
      await handleNews(req, res, requestUrl);
      return;
    }

    await handleStatic(req, res, requestUrl);
  } catch (error) {
    sendJson(res, 500, {
      status: "error",
      message: "服务端处理请求失败",
      detail: String(error?.message || error),
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`Smart Furniture Assistant listening on http://${HOST}:${PORT}`);
  console.log("Live news endpoint: /api/news");
});

async function handleNews(req, res, requestUrl) {
  if (req.method !== "GET") {
    sendJson(res, 405, { status: "error", message: "只支持 GET /api/news" });
    return;
  }

  const force = requestUrl.searchParams.get("refresh") === "1";
  const now = Date.now();
  if (!force && newsCache.payload && now - newsCache.fetchedAtMs < NEWS_CACHE_MS) {
    sendJson(res, 200, newsCache.payload);
    return;
  }

  const settled = await Promise.allSettled(NEWS_FEEDS.map((feed) => fetchFeed(feed)));
  const failures = [];
  const articles = [];

  settled.forEach((result, index) => {
    const feed = NEWS_FEEDS[index];
    if (result.status === "fulfilled") {
      articles.push(...result.value);
    } else {
      failures.push({
        source: feed.source,
        url: feed.url,
        reason: String(result.reason?.message || result.reason),
      });
    }
  });

  const selectedArticles = pickBalancedArticles(deduplicateArticles(articles), 8);

  if (!selectedArticles.length) {
    if (newsCache.payload?.articles?.length) {
      sendJson(res, 200, {
        ...newsCache.payload,
        status: "stale",
        fetchedAt: new Date(newsCache.fetchedAtMs).toISOString(),
        failures,
      });
      return;
    }

    sendJson(res, 502, {
      status: "unavailable",
      fetchedAt: new Date().toISOString(),
      articles: [],
      sources: NEWS_FEEDS.map(publicFeedInfo),
      failures,
    });
    return;
  }

  const payload = {
    status: failures.length ? "partial" : "live",
    fetchedAt: new Date().toISOString(),
    briefing: buildBriefing(selectedArticles, failures),
    articles: selectedArticles,
    sources: NEWS_FEEDS.map(publicFeedInfo),
    failures,
  };

  newsCache = {
    fetchedAtMs: now,
    payload,
  };

  sendJson(res, 200, payload);
}

async function handleStatic(req, res, requestUrl) {
  if (req.method !== "GET" && req.method !== "HEAD") {
    sendText(res, 405, "Method Not Allowed", "text/plain; charset=utf-8");
    return;
  }

  let pathname = decodeURIComponent(requestUrl.pathname);
  if (pathname === "/") pathname = "/index.html";
  const filePath = path.resolve(ROOT, `.${pathname}`);

  if (!filePath.startsWith(ROOT + path.sep)) {
    sendText(res, 403, "Forbidden", "text/plain; charset=utf-8");
    return;
  }

  const extension = path.extname(filePath);
  const contentType = contentTypes[extension];
  if (!contentType) {
    sendText(res, 404, "Not Found", "text/plain; charset=utf-8");
    return;
  }

  try {
    const content = await fs.readFile(filePath);
    res.writeHead(200, {
      "Content-Type": contentType,
      "Cache-Control": extension === ".html" ? "no-store" : "public, max-age=60",
    });
    if (req.method !== "HEAD") res.end(content);
    else res.end();
  } catch {
    sendText(res, 404, "Not Found", "text/plain; charset=utf-8");
  }
}

async function fetchFeed(feed) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "SmartFurnitureAssistant/1.0 (+https://localhost)",
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const xml = await response.text();
    return parseFeed(xml, feed);
  } finally {
    clearTimeout(timeout);
  }
}

function parseFeed(xml, feed) {
  const blocks = Array.from(xml.matchAll(/<(item|entry)\b[\s\S]*?<\/\1>/gi), (match) => match[0]);

  return blocks
    .map((block, index) => {
      const rawTitle = cleanText(getTag(block, "title"));
      const itemSource = feed.useItemSource ? cleanText(getTag(block, "source")) : "";
      const source = itemSource || feed.source;
      const title = cleanTitle(rawTitle, source);
      const rawSummary = cleanText(getTag(block, "description") || getTag(block, "summary") || getTag(block, "content:encoded"));
      const summary = buildArticleSummary({ title, rawSummary, source, category: feed.category, isGoogle: feed.id.startsWith("google-") });
      const link = cleanUrl(getLink(block));
      const publishedAt = parsePublishedAt(
        getTag(block, "pubDate") || getTag(block, "published") || getTag(block, "updated") || getTag(block, "dc:date"),
      );

      if (!title || !link) return null;

      return {
        id: `${feed.id}-${hash(`${title}-${link}`)}`,
        category: feed.category,
        source,
        title,
        summary: summary || "点击查看原文。",
        url: link,
        publishedAt,
        feedId: feed.id,
        feedRank: NEWS_FEEDS.findIndex((item) => item.id === feed.id),
        originalOrder: index,
      };
    })
    .filter(Boolean);
}

function getTag(block, tagName) {
  const escapedTag = tagName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`<${escapedTag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escapedTag}>`, "i");
  const match = block.match(pattern);
  return match ? unwrapCdata(match[1]) : "";
}

function getLink(block) {
  const directLink = getTag(block, "link");
  if (directLink) return directLink;

  const alternate = block.match(/<link\b[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["'][^>]*>/i);
  if (alternate) return alternate[1];

  const href = block.match(/<link\b[^>]*href=["']([^"']+)["'][^>]*>/i);
  return href ? href[1] : "";
}

function unwrapCdata(value) {
  return String(value || "").replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
}

function cleanText(value) {
  return decodeEntities(stripTags(unwrapCdata(value)))
    .replace(/\s+/g, " ")
    .trim();
}

function cleanTitle(value, source) {
  return cleanText(value)
    .replace(new RegExp(`\\s[-_｜|]\\s${escapeRegExp(source)}$`), "")
    .replace(/\s[-_｜|]\sGoogle 新闻$/, "")
    .trim();
}

function escapeRegExp(value) {
  return String(value || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripTags(value) {
  return String(value || "").replace(/<[^>]*>/g, " ");
}

function decodeEntities(value) {
  const named = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: " ",
  };

  return String(value || "").replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, entity) => {
    const key = entity.toLowerCase();
    if (key[0] === "#") {
      const codePoint = key[1] === "x" ? Number.parseInt(key.slice(2), 16) : Number.parseInt(key.slice(1), 10);
      return Number.isFinite(codePoint) ? String.fromCodePoint(codePoint) : match;
    }
    return named[key] || match;
  });
}

function summarize(value) {
  const text = cleanText(value);
  if (text.length <= 180) return text;
  return `${text.slice(0, 177).trim()}...`;
}

function buildArticleSummary({ title, rawSummary, source, category, isGoogle }) {
  const cleaned = summarize(rawSummary.replace(/在Google 新闻上查看更多头条新闻和观点/g, ""));
  if (isGoogle || !cleaned || cleaned.includes(title)) {
    return `这条报道来自${source}，属于${category}方向；点击标题可以查看原文。`;
  }
  return cleaned;
}

function cleanUrl(value) {
  try {
    const url = new URL(cleanText(value));
    return ["http:", "https:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function parsePublishedAt(value) {
  const text = cleanText(value);
  if (!text) return null;
  const timestamp = Date.parse(text);
  return Number.isFinite(timestamp) ? new Date(timestamp).toISOString() : null;
}

function deduplicateArticles(articles) {
  const seen = new Set();
  return articles.filter((article) => {
    const key = `${article.title}`.toLowerCase().replace(/\W+/g, "");
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function pickBalancedArticles(articles, limit) {
  const buckets = new Map();
  const sorted = [...articles].sort(compareArticles);

  for (const article of sorted) {
    const bucket = buckets.get(article.feedId) || [];
    bucket.push(article);
    buckets.set(article.feedId, bucket);
  }

  const selected = [];
  for (let round = 0; selected.length < limit && round < 6; round += 1) {
    for (const feed of NEWS_FEEDS) {
      const next = buckets.get(feed.id)?.[round];
      if (next) selected.push(next);
      if (selected.length >= limit) break;
    }
  }

  return selected.sort(compareArticles).map(({ feedId, feedRank, originalOrder, ...article }) => article);
}

function compareArticles(a, b) {
  const aDate = a.publishedAt ? Date.parse(a.publishedAt) : 0;
  const bDate = b.publishedAt ? Date.parse(b.publishedAt) : 0;
  if (aDate !== bDate) return bDate - aDate;
  if (a.feedRank !== b.feedRank) return a.feedRank - b.feedRank;
  return a.originalOrder - b.originalOrder;
}

function buildBriefing(articles, failures) {
  const categories = countBy(articles.map((article) => article.category || "新闻"));
  const topCategories = Object.entries(categories)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([category]) => category);
  const sourceCount = new Set(articles.map((article) => article.source).filter(Boolean)).size;
  const lead = `已从 ${sourceCount} 个中文新闻源读取 ${articles.length} 条事实新闻，重点集中在${topCategories.join("、")}。`;

  const bullets = [];
  const usedArticles = new Set();
  const aiArticle = findArticle(articles, ["AI", "人工智能", "智能体", "大模型"]);
  const smartHomeArticle = findArticle(articles, ["智能家居", "家居", "家电", "Home Assistant", "小爱", "鸿蒙智家"]);
  const techArticle = findArticle(articles, ["科技", "芯片", "模型", "AI", "人工智能"]);
  const generalArticle = articles.find((article) => ["中文新闻", "国际"].includes(article.category));

  pushBriefingBullet(bullets, usedArticles, "AI/科技", aiArticle);
  pushBriefingBullet(bullets, usedArticles, "智能家居", smartHomeArticle);
  pushBriefingBullet(bullets, usedArticles, "中文综合", generalArticle || techArticle);

  for (const article of articles) {
    if (bullets.length >= 4) break;
    pushBriefingBullet(bullets, usedArticles, article.category || "新闻", article);
  }

  const projectNote = smartHomeArticle
    ? `和这个智能家居助手最相关的是：${smartHomeArticle.title}。这能帮助面试官看到新闻、天气和家居控制如何放进同一个早晨 Agent 流程。`
    : "本轮没有特别新的智能家居条目；页面仍会保留事实新闻、天气和家居控制的完整早晨 Agent 流程。";

  return {
    title: "今日新闻汇总",
    lead,
    bullets,
    projectNote,
    spokenText: `${lead} ${bullets.join(" ")} ${projectNote}`,
    failedSourceCount: failures.length,
  };
}

function pushBriefingBullet(bullets, usedArticles, label, article) {
  if (!article) return;
  if (usedArticles.has(article.id)) return;
  usedArticles.add(article.id);
  const text = `${label}：${article.title}（${article.source}）。`;
  if (!bullets.includes(text)) bullets.push(text);
}

function findArticle(articles, keywords) {
  return articles.find((article) => keywords.some((keyword) => `${article.title} ${article.summary} ${article.category}`.includes(keyword)));
}

function countBy(values) {
  return values.reduce((counts, value) => {
    counts[value] = (counts[value] || 0) + 1;
    return counts;
  }, {});
}

function publicFeedInfo(feed) {
  return {
    category: feed.category,
    source: feed.source,
    url: feed.url,
  };
}

function hash(value) {
  let result = 5381;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 33) ^ value.charCodeAt(index);
  }
  return (result >>> 0).toString(36);
}

function sendJson(res, statusCode, payload) {
  const body = statusCode === 204 ? "" : JSON.stringify(payload);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function sendText(res, statusCode, body, contentType) {
  res.writeHead(statusCode, {
    "Content-Type": contentType,
    "Cache-Control": "no-store",
  });
  res.end(body);
}
