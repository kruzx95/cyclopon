const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

function readRel(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

// The partner list is a pure literal array, so it can be evaluated without
// booting landing.js (which needs a full DOM). The JSON round-trip moves the
// values into the host realm so strict comparisons see plain objects.
function readPartners() {
  const src = readRel('public/js/pages/landing.js');
  const block = src.match(/const officialPartners = \[([\s\S]*?)\n  \];/);
  assert.ok(block, 'landing.js must declare const officialPartners');
  return JSON.parse(JSON.stringify(vm.runInNewContext(`[${block[1]}]`)));
}

test('Official Partnership section on the landing page', async (t) => {
  await t.test('lists twelve partners starting with Bank Mandiri Taspen and links available Instagram profiles', () => {
    const partners = readPartners();
    assert.equal(partners.length, 12);

    const handles = partners
      .filter((p) => Boolean(p.url))
      .map((p) => {
        assert.match(p.url, /^https:\/\/www\.instagram\.com\/[A-Za-z0-9_.]+\/$/, `${p.name} needs an Instagram profile URL`);
        return p.url;
      });
    assert.ok(handles.length >= 10, 'expected verified partner Instagram profiles');
    assert.equal(new Set(handles).size, handles.length, 'each partner must point at a different profile');

    assert.deepEqual(partners.map((p) => p.order), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10', '11', '12']);
    assert.equal(partners[0].name, 'Bank Mandiri Taspen');
    assert.equal(partners[4].name, 'AnakanSepeda');
    assert.equal(partners[4].width, 2172);
    assert.equal(partners[4].height, 724);
    for (const partner of partners) {
      assert.ok(partner.name && partner.name.trim(), 'partner needs a name');
      assert.match(partner.logo, /^\/img\/partners\/.+\.(png|jpe?g|webp|svg)\?v=\d+$/, `${partner.name} logo must live in /img/partners with a cache buster`);
      assert.ok(Number.isInteger(partner.width) && partner.width > 0, `${partner.name} needs an intrinsic width`);
      assert.ok(Number.isInteger(partner.height) && partner.height > 0, `${partner.name} needs an intrinsic height`);
    }
    assert.equal(new Set(partners.map((p) => p.name)).size, partners.length, 'partner names must be unique');
  });

  await t.test('every referenced logo file ships with the app', () => {
    for (const partner of readPartners()) {
      const rel = partner.logo.replace(/\?v=\d+$/, '').replace(/^\//, 'public/');
      assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} is referenced but missing`);
    }
  });

  await t.test('each card is an external link that survives SPA routing', () => {
    const src = readRel('public/js/pages/landing.js');
    const urlPos = src.indexOf('href="${partner.url}"');
    assert.ok(urlPos > -1, 'linked partner card template not found');
    const anchorStart = src.lastIndexOf('<a', urlPos);
    const cardTemplate = src.slice(anchorStart, src.indexOf('</a>', urlPos) + 4);

    assert.match(cardTemplate, /href="\$\{partner\.url\}"/);
    assert.match(cardTemplate, /target="_blank"/);
    assert.match(cardTemplate, /rel="noopener noreferrer"/);
    assert.match(cardTemplate, /aria-label="Instagram \$\{partner\.name\} \(buka di tab baru\)"/);
    assert.equal(cardTemplate.includes('data-link'), false, 'external links must not opt into Router interception');
    assert.match(src, /<div class="partner-card is-static">/);
  });

  await t.test('section keeps its labelled heading, live count pill, and lazy sized logos', () => {
    const src = readRel('public/js/pages/landing.js');
    assert.match(src, /<section class="landing-partners-section" aria-labelledby="landingPartnersTitle">/);
    assert.match(src, /<h2 class="featured-section-title" id="landingPartnersTitle">Official Partnership<\/h2>/);
    assert.match(src, /<span class="count-pill"><b>\$\{officialPartners\.length\}<\/b> PARTNER<\/span>/);
    assert.match(src, /<section class="landing-specs-section" aria-labelledby="landingSpecsTitle">/);
    assert.match(src, /<h2 class="featured-section-title" id="landingSpecsTitle">Arsitektur Telemetri<\/h2>/);

    assert.match(src, /src="\$\{partner\.logo\}"/);
    assert.match(src, /width="\$\{partner\.width\}"/);
    assert.match(src, /height="\$\{partner\.height\}"/);
    assert.match(src, /loading="lazy"/);
    assert.match(src, /decoding="async"/);
    assert.match(src, /\[LOGO\] \$\{partner\.name\}/);
  });

  await t.test('cards show hover, pressed, and keyboard focus states in CSS', () => {
    const css = readRel('public/css/global.css');
    const card = css.match(/\n\.partner-card \{([^}]*)\}/);
    assert.ok(card, '.partner-card base rule missing');
    assert.match(card[1], /text-decoration: none/, 'anchor styling must drop the default underline');
    assert.match(card[1], /cursor: pointer/, 'clickable card needs a pointer cursor');
    assert.match(card[1], /transition: border-color/);

    assert.match(css, /\n\.partner-card:hover \{/);
    assert.match(css, /\n\.partner-card:active \{/);
    const focus = css.match(/\n\.partner-card:focus-visible \{([^}]*)\}/);
    assert.ok(focus, 'partner card needs a :focus-visible ring for keyboard users');
    assert.match(focus[1], /outline: 2px solid #[0-9A-Fa-f]{6}/);
    assert.match(focus[1], /outline-offset:/);

    assert.match(css, /\n\.partner-link-icon \{/);
    const reducedMotion = css.match(/@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.partner-card,[\s\S]*?transition: none;/);
    assert.ok(reducedMotion, 'partner card motion must be disabled under prefers-reduced-motion');
  });

  await t.test('assets are cache-busted from the shell files', () => {
    assert.match(readRel('public/index.html'), /<link rel="stylesheet" href="\/css\/global\.css\?v=\d+">/);
    assert.match(readRel('public/js/app.js'), /loadPageDeps\(\['\/js\/lib\/gpx-utils\.js(?:\?v=\d+)?', '\/js\/pages\/landing\.js\?v=\d+'\]\)/);
    assert.match(readRel('public/sw.js'), /const CACHE_NAME = 'cyclopon-v\d+';/);
  });
});
