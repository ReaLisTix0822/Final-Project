const test = require('node:test');
const assert = require('node:assert/strict');
const { startApi } = require('./helpers/api');

test('the seller describes the product image', async t => {
    const api = await startApi();
    t.after(() => api.close());
    const { call } = api;
    const product = { name: 'ตะกร้า', price: 100, category_id: 1, image_url: '/images/x.webp', description: 'd' };
    const { data: { id } } = await call('POST', '/products', { ...product, image_alt: '  ตะกร้าสานทรงกลมสีน้ำตาล ' }, 2);
    const alt = async () => (await call('GET', `/products/${id}`)).data.image_alt;
    const save = body => call('PUT', `/products/${id}`, body, 2);

    assert.equal(await alt(), 'ตะกร้าสานทรงกลมสีน้ำตาล');
    await save({ name: 'ตะกร้าใหญ่' });                           // not sent: stays
    assert.equal(await alt(), 'ตะกร้าสานทรงกลมสีน้ำตาล');
    await save({ image_alt: '' });                                // emptied: the product name
    assert.equal(await alt(), 'ตะกร้าใหญ่');
    await save({ name: 'ตะกร้าเล็ก' });                           // was the name: follows the new name
    assert.equal(await alt(), 'ตะกร้าเล็ก');
    assert.equal((await save({ name: 'ไม่บันทึก', image_alt: 'ก'.repeat(256) })).code, 400);
    assert.equal((await save({ image_alt: { a: 1 } })).code, 400);
    assert.equal(await alt(), 'ตะกร้าเล็ก');

    assert.equal((await call('GET', '/products')).data.find(p => p.id === id).image_alt, 'ตะกร้าเล็ก');
    assert.equal((await call('GET', '/stores/1')).data.products.find(p => p.id === id).image_alt, 'ตะกร้าเล็ก');
});

test('the website says whether it can make 3D models', async t => {
    const api = await startApi();
    t.after(() => api.close());
    assert.equal(typeof (await api.call('GET', '/ai/status')).model_3d_configured, 'boolean');
});
