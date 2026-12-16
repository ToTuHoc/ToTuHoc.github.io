const fs = require('fs');
const path = require('path');

const SUBDOMAIN = 'toituhoc';
const DOMAIN = ['substack', 'com'].join('.');
const FEED_URL = `https://${SUBDOMAIN}.${DOMAIN}/feed`;
const POSTS_DIR = path.join(process.cwd(), '_posts');

async function getLatestPost() {
  const ctHost = ['api', 'codetabs', 'com'].join('.');
  const cpHost = ['corsproxy', 'io'].join('.');
  const proxies = [
    `${FEED_URL}?t=${Date.now()}`,
    `https://${ctHost}/v1/proxy?quest=${encodeURIComponent(FEED_URL + '?t=' + Date.now())}`,
    `https://${cpHost}/?${encodeURIComponent(FEED_URL + '?t=' + Date.now())}`
  ];

  // Cách 1: Tải trực tiếp XML gốc từ Substack
  for (const url of proxies) {
    try {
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

  // Cách 2: Cổng dự phòng rss2json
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
      htmlContent: item.content || item.description || '',
      thumbnail: (item.thumbnail || item.enclosure?.link || '').replace(/&amp;/g, '&')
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

  // Lấy ảnh Social preview từ thẻ <enclosure> hoặc <media:content> của Substack RSS
  const encMatch = item.match(/<enclosure[^>]+url=["']([^"']+)["']/i) || item.match(/<media:content[^>]+url=["']([^"']+)["']/i);
  const thumbnail = encMatch ? encMatch[1].replace(/&amp;/g, '&').trim() : '';

  return { title, link, pubDate, htmlContent, thumbnail };
}

async function run() {
  console.log('Đang kiểm tra bài mới từ:', FEED_URL);
  const post = await getLatestPost();

  if (!post) {
    console.error('Không thể lấy dữ liệu bài viết từ RSS.');
    process.exit(1);
  }

  const { title, link, pubDate, htmlContent, thumbnail } = post;
  console.log('Tìm thấy bài viết:', title);
  console.log('Ảnh Social preview:', thumbnail || '(Không có)');

  const dateStr = pubDate.toISOString().split('T')[0];
  const slug = link.split('/p/')[1]?.replace(/[^a-z0-9-]/gi, '') || 'post';
  const filePath = path.join(POSTS_DIR, `${dateStr}-${slug}.md`);

  if (fs.existsSync(filePath)) {
    console.log('Bài viết này đã được đồng bộ trước đó:', filePath);
    return;
  }

  // 1. Lưu bài viết lên GitHub Pages (chèn ảnh Social preview lên đầu bài nếu chưa có trong nội dung)
  if (!fs.existsSync(POSTS_DIR)) fs.mkdirSync(POSTS_DIR, { recursive: true });
  const imageFrontMatter = thumbnail ? `\nimage: "${thumbnail}"` : '';
  const coverImageHtml = (thumbnail && !htmlContent.includes(thumbnail))
    ? `<p><img src="${thumbnail}" alt="${title.replace(/"/g, '&quot;')}"></p>\n\n`
    : '';

  const mdContent = `---\nlayout: post\ntitle: "${title.replace(/"/g, '\\"')}"\ndate: ${pubDate.toISOString()}\ncanonical_url: "${link}"${imageFrontMatter}\n---\n\n${coverImageHtml}${htmlContent}\n`;
  fs.writeFileSync(filePath, mdContent, 'utf8');
  console.log('Đã lưu bài mới kèm ảnh bìa vào GitHub Pages:', filePath);

  // 2. Đăng nguyên văn bài viết + ảnh Social preview lên Facebook Page (không chèn link)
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
  
  let fbUrl = `https://${fbHost}/v21.0/${process.env.FB_PAGE_ID}/feed`;
  let fbPayload = {
    message: fbMessage,
    access_token: process.env.FB_PAGE_TOKEN
  };

  if (thumbnail) {
    console.log('Đang đăng bài kèm ảnh Social preview lên Facebook Page...');
    fbUrl = `https://${fbHost}/v21.0/${process.env.FB_PAGE_ID}/photos`;
    fbPayload = {
      url: thumbnail,
      caption: fbMessage,
      access_token: process.env.FB_PAGE_TOKEN
    };
  }

  const fbRes = await fetch(fbUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(fbPayload)
  });

    const fbData = await fbRes.json();
  if (fbData.id || fbData.post_id) {
    console.log('Đã đăng nguyên bài kèm ảnh Social preview lên Facebook Page thành công!');
  } else {
    console.error('Lỗi đăng Facebook (vẫn tiếp tục đẩy bài lên GitHub Pages):', fbData);
  }
}

run();
