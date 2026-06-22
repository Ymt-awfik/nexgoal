/**
 * News Controller
 * Aggregates the latest football news from public RSS feeds (BBC, Sky, ESPN).
 * No API key required. Parses RSS XML with lightweight regex (feeds are simple,
 * well-formed XML) and returns a unified, de-duplicated, date-sorted list.
 * Cached for 15 minutes to stay fast and polite to the sources.
 */

const axios = require('axios');
const cache = require('../config/cache');

// The Guardian's topic feeds return full, well-formed bodies reliably, so they
// form the backbone (each labelled by topic for visual variety). BBC/Sky/ESPN
// are kept as bonus sources — included when they return complete bodies.
const FEEDS = [
  { source: 'Top Stories',     url: 'https://www.theguardian.com/football/rss' },
  { source: 'Premier League',  url: 'https://www.theguardian.com/football/premierleague/rss' },
  { source: 'Champions League',url: 'https://www.theguardian.com/football/championsleague/rss' },
  { source: 'Transfers',       url: 'https://www.theguardian.com/football/transfer-window/rss' },
  { source: 'Internationals',  url: 'https://www.theguardian.com/football/internationals/rss' },
  { source: 'European',        url: 'https://www.theguardian.com/football/europeanfootball/rss' },
  { source: 'BBC Sport',       url: 'https://feeds.bbci.co.uk/sport/football/rss.xml' },
  { source: 'Sky Sports',      url: 'https://www.skysports.com/rss/12040' },
  { source: 'ESPN',            url: 'https://www.espn.com/espn/rss/soccer/news' },
];

const CACHE_KEY = 'news:football:v1';
const CACHE_TTL = 900; // 15 minutes

// ── Tiny helpers ──────────────────────────────────────────────────────────────

function decodeEntities(str = '') {
  return str
    .replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'")
    .replace(/&#x27;/g, "'").replace(/&nbsp;/g, ' ')
    .trim();
}

function stripHtml(str = '') {
  // Decode entities FIRST (descriptions arrive entity-encoded, e.g. &lt;p&gt;),
  // THEN strip the now-real tags, otherwise tags reappear as literal text.
  let s = decodeEntities(str);
  s = s.replace(/<[^>]+>/g, ' ');
  return s.replace(/\s+/g, ' ').trim();
}

function pick(block, ...regexes) {
  for (const re of regexes) {
    const m = block.match(re);
    if (m && m[1]) return m[1].trim();
  }
  return '';
}

function extractImage(block) {
  // Prefer the LARGEST <media:content> (feeds list several widths); fall back
  // to other carriers. Always decode entities so signed URLs (&amp; -> &) work.
  let best = null, bestW = 0;
  const mc = /<media:content\b([^>]*)>/gi;
  let m;
  while ((m = mc.exec(block)) !== null) {
    const attrs = m[1];
    const url = (attrs.match(/url="([^"]+)"/i) || [])[1];
    if (!url) continue;
    const w = parseInt((attrs.match(/(?:width|height)="(\d+)"/i) || [])[1] || '0', 10);
    if (w >= bestW) { bestW = w; best = url; }
  }
  if (best) return decodeEntities(best);

  const fallbacks = [
    /<media:thumbnail[^>]*url="([^"]+)"/i,
    /<enclosure[^>]*url="([^"]+)"[^>]*type="image/i,
    /<enclosure[^>]*type="image[^>]*url="([^"]+)"/i,
    /<image[^>]*>\s*<url>([^<]+)<\/url>/i,
    /<img[^>]*src="([^"]+)"/i,
  ];
  for (const re of fallbacks) {
    const mm = block.match(re);
    if (mm && mm[1]) return decodeEntities(mm[1].trim());
  }
  return null;
}

function parseFeed(xml, source) {
  const items = [];
  const itemBlocks = xml.match(/<item[\s\S]*?<\/item>/gi) || [];
  for (const block of itemBlocks) {
    const title = stripHtml(pick(block, /<title>([\s\S]*?)<\/title>/i));
    const link  = pick(block, /<link>([\s\S]*?)<\/link>/i, /<link[^>]*href="([^"]+)"/i);
    if (!title || !link) continue;
    const pubDate = pick(block, /<pubDate>([\s\S]*?)<\/pubDate>/i, /<dc:date>([\s\S]*?)<\/dc:date>/i);
    const desc = stripHtml(pick(block, /<description>([\s\S]*?)<\/description>/i));
    items.push({
      title,
      link: decodeEntities(link),
      source,
      published_at: pubDate ? new Date(pubDate).toISOString() : null,
      summary: desc.length > 220 ? desc.slice(0, 217) + '…' : desc,
      image: extractImage(block),
    });
  }
  return items;
}

async function fetchOne(feed) {
  const r = await axios.get(feed.url, {
    timeout: 15000,
    maxRedirects: 5,
    maxContentLength: Infinity,
    maxBodyLength: Infinity,
    headers: { 'User-Agent': 'Mozilla/5.0 (NexGoal news aggregator)' },
    responseType: 'arraybuffer',
  });
  const xml = Buffer.from(r.data).toString('utf8');
  return parseFeed(xml, feed.source);
}

async function fetchAllNews() {
  // Fetch sequentially — parallel fetches in this process truncate large
  // chunked responses (BBC/Sky/ESPN) around 16KB. Sequential reads the full body.
  const all = [];
  for (const f of FEEDS) {
    try {
      const items = await fetchOne(f);
      all.push(...items);
    } catch (e) {
      // skip a failing feed; others still populate the page
    }
  }

  // De-duplicate by normalised title
  const seen = new Set();
  const deduped = [];
  for (const a of all) {
    const key = a.title.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 60);
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(a);
  }

  // Newest first; undated items sink to the bottom
  deduped.sort((a, b) => {
    const ta = a.published_at ? Date.parse(a.published_at) : 0;
    const tb = b.published_at ? Date.parse(b.published_at) : 0;
    return tb - ta;
  });

  return deduped.slice(0, 60);
}

// ── Controller ──────────────────────────────────────────────────────────────

const getNews = async (req, res) => {
  if (!req.query.refresh) {
    const cached = await cache.get(CACHE_KEY);
    if (cached) return res.success({ articles: cached, cached: true });
  }

  const articles = await fetchAllNews();
  if (!articles.length) {
    return res.status(503).json({ success: false, error: 'No news available right now.' });
  }

  await cache.set(CACHE_KEY, articles, CACHE_TTL).catch(() => {});
  res.success({ articles, cached: false });
};

module.exports = { getNews };
