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
    id: "bbc-zh",
    category: "中文新闻",
    source: "BBC 中文",
    url: "https://feeds.bbci.co.uk/zhongwen/trad/rss.xml",
  },
  {
    id: "bbc-world",
    category: "World",
    source: "BBC World",
    url: "https://feeds.bbci.co.uk/news/world/rss.xml",
  },
  {
    id: "npr-top",
    category: "Top Stories",
    source: "NPR News",
    url: "https://feeds.npr.org/1001/rss.xml",
  },
  {
    id: "nyt-tech",
    category: "Technology",
    source: "The New York Times",
    url: "https://rss.nytimes.com/services/xml/rss/nyt/Technology.xml",
  },
  {
    id: "home-assistant",
    category: "Smart Home",
    source: "Home Assistant Blog",
    url: "https://www.home-assistant.io/atom.xml",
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
      const title = cleanText(getTag(block, "title"));
      const summary = summarize(cleanText(getTag(block, "description") || getTag(block, "summary") || getTag(block, "content:encoded")));
      const link = cleanUrl(getLink(block));
      const publishedAt = parsePublishedAt(
        getTag(block, "pubDate") || getTag(block, "published") || getTag(block, "updated") || getTag(block, "dc:date"),
      );

      if (!title || !link) return null;

      return {
        id: `${feed.id}-${hash(`${title}-${link}`)}`,
        category: feed.category,
        source: feed.source,
        title,
        summary: summary || "点击查看原文。",
        url: link,
        publishedAt,
        sourceRank: NEWS_FEEDS.findIndex((item) => item.id === feed.id),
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
    const bucket = buckets.get(article.source) || [];
    bucket.push(article);
    buckets.set(article.source, bucket);
  }

  const selected = [];
  for (let round = 0; selected.length < limit && round < 6; round += 1) {
    for (const feed of NEWS_FEEDS) {
      const next = buckets.get(feed.source)?.[round];
      if (next) selected.push(next);
      if (selected.length >= limit) break;
    }
  }

  return selected.sort(compareArticles).map(({ sourceRank, originalOrder, ...article }) => article);
}

function compareArticles(a, b) {
  const aDate = a.publishedAt ? Date.parse(a.publishedAt) : 0;
  const bDate = b.publishedAt ? Date.parse(b.publishedAt) : 0;
  if (aDate !== bDate) return bDate - aDate;
  if (a.sourceRank !== b.sourceRank) return a.sourceRank - b.sourceRank;
  return a.originalOrder - b.originalOrder;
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
