// A picture file with "--" inside a comment is not valid XML: browsers show nothing, and the page then used another picture of the shop
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('comments in the SVG files of the site are valid, so browsers can show the pictures', () => {
    const images = path.join(__dirname, '../public/images');
    const files = fs.readdirSync(images, { recursive: true }).filter(f => f.endsWith('.svg'));
    assert.ok(files.includes(path.join('placeholders', 'product-pending.svg')));
    for (const f of files) {
        for (const [, text] of fs.readFileSync(path.join(images, f), 'utf8').matchAll(/<!--([^]*?)-->/g)) assert.ok(!text.includes('--') && !text.endsWith('-'), f);
    }
});
