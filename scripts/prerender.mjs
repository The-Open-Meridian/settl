import { gzipSync } from 'node:zlib';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
const SITE_URL = process.env.SITE_URL || 'https://the-open-meridian.github.io/settl';

writeFileSync(
  join(DIST, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n  <url><loc>${SITE_URL}/</loc></url>\n</urlset>\n`,
);
writeFileSync(join(DIST, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${SITE_URL}/sitemap.xml\n`);

const assetsDir = join(DIST, 'assets');
let entryGz = 0;
for (const f of readdirSync(assetsDir).filter((x) => x.endsWith('.js'))) {
  const buf = readFileSync(join(assetsDir, f));
  const gz = gzipSync(buf, { level: 9 }).length;
  if (f.startsWith('index-')) entryGz += gz;
  console.log(`JS ${f}: ${(buf.length / 1024).toFixed(1)} KB raw, ${(gz / 1024).toFixed(1)} KB gzip`);
}
if (entryGz > 40 * 1024) {
  console.error(`FAIL: Entry JS ${(entryGz / 1024).toFixed(1)} KB exceeds 40 KB budget`);
  process.exit(1);
}
console.log(`PASS: Settl entry JS ${(entryGz / 1024).toFixed(1)} KB gzip.`);
