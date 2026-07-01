const fs = require("node:fs/promises");
const path = require("node:path");

const REQUEST_TIMEOUT_MS = 12000;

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

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

async function main() {
  const outputPath = path.resolve(process.cwd(), process.argv[2] || "news.json");
  const payload = await buildNewsPayload();
  await fs.writeFile(outputPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.log(`Wrote ${payload.articles.length} articles to ${outputPath}`);
}

async function buildNewsPayload() {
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
    throw new Error(`No news articles fetched. Failures: ${JSON.stringify(failures)}`);
  }

  return {
    status: failures.length ? "partial" : "live",
    fetchedAt: new Date().toISOString(),
    articles: selectedArticles,
    sources: NEWS_FEEDS.map(({ category, source, url }) => ({ category, source, url })),
    failures,
  };
}

async function fetchFeed(feed) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(feed.url, {
      signal: controller.signal,
      headers: {
        "User-Agent": "SmartFurnitureAssistantGitHubPages/1.0",
        Accept: "application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9, */*;q=0.8",
      },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    return parseFeed(await response.text(), feed);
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

function hash(value) {
  let result = 5381;
  for (let index = 0; index < value.length; index += 1) {
    result = (result * 33) ^ value.charCodeAt(index);
  }
  return (result >>> 0).toString(36);
}
