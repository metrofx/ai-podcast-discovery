// Vercel serverless function: proxies RSS feeds, returns 2 latest episodes per show
// Caches results in memory for 2 hours to avoid hammering feeds

const SHOWS = [
  {
    id: 'latent-space',
    name: 'Latent Space: The AI Engineer Podcast',
    rss: 'https://podcast.latent.space/feed.xml',
    theme: 'AI engineering, agents, codegen, frontier models',
  },
  {
    id: 'last-week-in-ai',
    name: 'Last Week in AI',
    rss: 'https://rss.art19.com/last-week-in-ai',
    theme: 'Weekly AI news: models, open-source, company news, benchmarks',
  },
  {
    id: 'how-i-ai',
    name: 'How I AI',
    rss: 'https://anchor.fm/s/1035b1568/podcast/rss',
    theme: 'Blind model benchmarking, frontier model comparisons',
  },
  {
    id: 'pivot-build',
    name: 'Pivot Build',
    rss: 'https://feeds.transistor.fm/pivot-build-ai-news-daily',
    theme: 'AI coding agents, open-source tooling, Microsoft/Google agent news',
  },
  {
    id: 'ai-daily-brief',
    name: 'The AI Daily Brief',
    rss: 'https://anchor.fm/s/f7cac464/podcast/rss',
    theme: 'Daily AI news: new tools, model drops, industry disruption',
  },
  {
    id: 'cognitive-revolution',
    name: 'The Cognitive Revolution',
    rss: 'https://feeds.megaphone.fm/RINTP3108857801',
    theme: 'Builder interviews + AI:AM news roundup',
  },
  {
    id: 'dwarkesh',
    name: 'Dwarkesh Podcast',
    rss: 'https://apple.dwarkesh-podcast.workers.dev/feed.rss',
    theme: 'Deeply researched interviews with frontier AI researchers',
  },
  {
    id: 'practical-ai',
    name: 'Practical AI',
    rss: 'https://changelog.com/practicalai/feed',
    theme: 'Production AI engineering, MLOps, shipping real systems',
  },
  {
    id: 'twiml-ai',
    name: 'TWIML AI Podcast',
    rss: 'https://feeds.megaphone.fm/MLN2155636147',
    theme: 'Research-heavy ML/AI interviews, deep back catalog',
  },
  {
    id: 'eye-on-ai',
    name: 'Eye on AI',
    rss: 'https://rss.libsyn.com/shows/123267/destinations/727317.xml',
    theme: 'AI research & policy, journalist framing, agent impact',
  },
  {
    id: 'no-priors',
    name: 'No Priors',
    rss: 'https://feeds.megaphone.fm/nopriors',
    theme: 'VC/founder read on where AI is going, roadmap & funding',
  },
];

const cache = new Map();
const CACHE_TTL = 2 * 60 * 60 * 1000; // 2 hours

function decodeEntities(str) {
  if (!str) return '';
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(parseInt(n, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCharCode(parseInt(h, 16)));
}

function stripTags(html) {
  if (!html) return '';
  return html
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(content, tagName) {
  const open = '<' + tagName;
  const close = '</' + tagName + '>';
  const ci = content.indexOf(open);
  if (ci === -1) return '';
  const afterOpen = content.indexOf('>', ci);
  if (afterOpen === -1) return '';
  const cj = content.indexOf(close, afterOpen);
  if (cj === -1) return '';
  return decodeEntities(content.slice(afterOpen + 1, cj).trim());
}

function extractAttr(htmlStr, attrName) {
  const regex = new RegExp(attrName + '=["\']([^"\']+)["\']', 'i');
  const m = htmlStr.match(regex);
  return m ? m[1] : '';
}

function parseRss(xml) {
  const items = [];
  const cleaned = xml.replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '');
  const itemOpen = '<item';
  let pos = 0;
  while (true) {
    const i = cleaned.indexOf(itemOpen, pos);
    if (i === -1) break;
    const closeI = cleaned.indexOf('</item>', i);
    if (closeI === -1) break;
    const itemContent = cleaned.slice(i, closeI + '</item>'.length);
    const title = extractTag(itemContent, 'title');
    const description = stripTags(extractTag(itemContent, 'description'));
    const pubDate = extractTag(itemContent, 'pubDate');
    const encMatch = itemContent.match(/<enclosure[^>]*>/i);
    let audioUrl = '';
    let audioType = '';
    if (encMatch) {
      audioUrl = extractAttr(encMatch[0], 'url');
      audioType = extractAttr(encMatch[0], 'type') || 'audio/mpeg';
    }
    if (!audioUrl) {
      const mediaMatch = itemContent.match(/<media:content[^>]*url=["']([^"']+)["'][^>]*>/i);
      if (mediaMatch) audioUrl = mediaMatch[1];
    }
    const guid = extractTag(itemContent, 'guid') || audioUrl || title;
    items.push({ title, description, pubDate, audioUrl, audioType, guid });
    pos = closeI + '</item>'.length;
  }
  items.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  return items.slice(0, 2);
}

function extractArtwork(xml) {
  const cleaned = xml.replace(/<!\[CDATA\[/g, '').replace(/\]\]>/g, '');
  const firstItem = cleaned.indexOf('<item');
  const channel = firstItem === -1 ? cleaned : cleaned.slice(0, firstItem);
  // itunes:image href attribute
  const m = channel.match(/<itunes:image[^>]*href=["']([^"']+)["']/i);
  if (m) return decodeEntities(m[1]).trim();
  // plain <image><url> fallback
  const u = channel.match(/<image>[\s\S]*?<url>\s*([\s\S]*?)\s*<\/url>/i);
  if (u) return decodeEntities(u[1]).trim();
  return '';
}

async function fetchShow(show) {
  try {
    const res = await fetch(show.rss, {
      headers: {
        'User-Agent': 'MetroMini-Podcast-Landing/1.0',
        Accept: 'application/rss+xml, application/xml, text/xml, */*',
      },
    });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const xml = await res.text();
    const episodes = parseRss(xml);
    const artwork = extractArtwork(xml);
    return { ...show, artwork, episodes, error: null, fetchedAt: new Date().toISOString() };
  } catch (err) {
    return { ...show, artwork: '', episodes: [], error: err.message, fetchedAt: new Date().toISOString() };
  }
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }

  const now = Date.now();
  const cached = cache.get('all');
  if (cached && now - cached.timestamp < CACHE_TTL) {
    res.setHeader('Cache-Control', 'public, max-age=7200, stale-while-revalidate=86400');
    return res.status(200).json(cached.data);
  }

  const results = await Promise.all(SHOWS.map(fetchShow));
  const data = {
    shows: results,
    updatedAt: new Date().toISOString(),
    totalShows: results.length,
    totalEpisodes: results.reduce((sum, s) => sum + s.episodes.length, 0),
  };

  cache.set('all', { timestamp: now, data });

  res.setHeader('Cache-Control', 'public, max-age=7200, stale-while-revalidate=86400');
  res.status(200).json(data);
}
