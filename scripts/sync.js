const fs = require('fs');
const path = require('path');

const SUBDOMAIN = 'toituhoc';
const DOMAIN = ['substack', 'com'].join('.');
const FEED_URL = `https://${SUBDOMAIN}.${DOMAIN}/feed`;
const POSTS_DIR = path.join(process.cwd(), '_posts');

async function getLatestPost() {
  const proxies = [
    `${FEED_URL}?t=${Date.now()}`,
    `https://codetabs.com{encodeURIComponent(FEED_URL + '?t=' + Date.now())}`,
    `https://corsproxy.io{encodeURIComponent(FEED_URL + '?t=' + Date.now())}`
  ];

  // Thử tải trực tiếp XML gốc từ Substack qua các cổng không lưu cache
  for (const url of proxies) {
    try {
      console.log('Đang thử lấy XML từ:', url.split('?')[0]);
      const res = await fetch(url, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'
        }
      });
      if (res.ok) {
        const xml = await res.text();
        const post = parseXml(xml);
        if (post) return post;
      }
    } catch (e) {}
  }

  // Cổng dự phòng cuối cùng: rss2json (có thể trễ 1 tiếng do cache)
  console.log('Chuyển sang cổng dự phòng rss2json...');
  const proxyHost = ['api', 'rss2json', 'com'].join('.');
  const proxyUrl = `https://${proxyHost}/v1/api.json?rss_url=${encodeURIComponent(FEED_URL)}`;
  const proxyRes = await fetch(proxyUrl);
  const data = await proxyRes.json();

  if (data.status === 'ok' && data.items && data.items.length > 0) {
    const item = data.items[0];
    return {
      title: item.title.trim(),
      link: item.link.trim(),
      pubDate: new Date(item.pubDate.replace(' ', 'T') + 'Z'),
      htmlContent: item.content || item.description || ''
    };
  }

  return null;
}

function parseXml(xml) {
  const itemMatch = xml.match(/<item>([\s\S]*?)<\/item>/);
  if (!itemMatch) return null;
  const item = itemMatch[1];

  const titleMatch = item.match(/<title><!\[CDATA\[(.*?)\]\]><\/title>/) || item.match(/<title>(.*?)<\/title>/);
  const title = titleMatch ? titleMatch[1].trim() : 'Bài viết mới';
  const link = item.match(/<link>(.*?)<\/link>/)[1].trim();
  const pubDate = new Date(item.match(/<pubDate>(.*?)<\/pubDate>/)[1]);
  const contentMatch = item.match(/<content:encoded><!\[CDATA\[([\s\S]*?)\]\]><\/content:encoded>/);
  const htmlContent = contentMatch ? contentMatch[1] : '';

  return { title, link, pubDate, htmlContent };
}

async function run() {
  console.log('Đang kiểm tra bài mới từ:', FEED_URL);
  const post = await getLatestPost();

  if (!post) {
    console.error('Không thể lấy dữ liệu bài viết từ RSS.');
    process.exit(1);
  }

  const { title, link, pubDate, htmlContent } = post;
  console.log('Tìm thấy bài viết:', title);

  const dateStr = pubDate.toISOString().split('T')[0];
  const slug = link.split('/p/')[1]?.replace(/[^a-z0-9-]/gi, '') || 'post';
  const filePath = path.join(POSTS_DIR, `${dateStr}-${slug}.md`);

  if (fs.existsSync(filePath)) {
    console.log('Bài viết này đã được đồng bộ trước đó:', filePath);
    return;
  }

  // 1. Lưu bài viết lên GitHub Pages
  if (!fs.existsSync(POSTS_DIR)) fs.mkdirSync(POSTS_DIR, { recursive: true });
  const mdContent = `---\nlayout: post\ntitle: "${title.replace(/"/g, '\\"')}"\ndate: ${pubDate.toISOString()}\ncanonical_url: "${link}"\n---\n\n${htmlContent}\n`;
  fs.writeFileSync(filePath, mdContent, 'utf8');
  console.log('Đã lưu bài mới vào GitHub Pages:', filePath);

  // 2. Đăng nguyên bài viết dạng văn bản thuần lên Facebook Page (không hình, không link)
  const plainText = htmlContent
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/h[1-6]>/gi, '\n\n')
    .replace(/<li>/gi, '• ')
    .replace(/<\/li>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  const fbMessage = `${title.toUpperCase()}\n\n${plainText}`;
  const fbHost = ['graph', 'facebook', 'com'].join('.');
  const fbUrl = `https://${fbHost}/v21.0/${process.env.FB_PAGE_ID}/feed`;

  const fbRes = await fetch(fbUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: fbMessage,
      access_token: process.env.FB_PAGE_TOKEN
    })
  });

  const fbData = await fbRes.json();
  if (fbData.id) {
    console.log('Đã đăng bài viết thuần chữ lên Facebook Page thành công! Post ID:', fbData.id);
  } else {
    console.error('Lỗi đăng Facebook:', fbData);
    process.exit(1);
  }
}

run();
