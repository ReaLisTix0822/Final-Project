// ==============================================================================
// PRODUCT DETAIL & 3D CONTROLLER
// Handles 3D model-viewer, Storytelling TTS, Reviews & Tipping checkout
// ==============================================================================

let currentProduct = null;

function showProductNotFound(container) {
    container.innerHTML = `
        <div style="text-align:center; padding:4rem 1rem;">
            <h2>ไม่พบข้อมูลสินค้านี้</h2>
            <a href="/products.html" class="btn btn-primary" style="margin-top:1rem;">กลับไปหน้ารวมสินค้า</a>
        </div>
    `;
}

async function loadProductDetail() {
    const urlParams = new URLSearchParams(window.location.search);
    const productId = urlParams.get('id') || 1;
    const container = document.getElementById('product-detail-container');

    try {
        const res = await API.get(`/products/${productId}`);
        if (!res.success || !res.data) {
            showProductNotFound(container);
            return;
        }

        // Uses the model stored for this product only (no hard-coded sample model)
        currentProduct = res.data;
        document.title = `${currentProduct.name} | ตลาดใจ`;
        renderProductDetail(currentProduct);
        initBuyBar();
        loadQuestions().then(() => {
            // From a notification about a question or an answer
            if (window.location.hash !== '#questions') return;
            window.history.replaceState({}, '', window.location.pathname + window.location.search);
            focusQuestions();
        });
        // From "เขียนรีวิว" in the order history
        if (window.location.hash === '#write-review') {
            window.history.replaceState({}, '', window.location.pathname + window.location.search);
            document.getElementById('reviews-heading')?.scrollIntoView();
            if (currentProduct.review_state === 'ok') showReviewModal();
        }
        if (Auth.isLoggedIn()) API.get('/favorites/ids').then(result => {
            setDetailFavorite((result.data || []).some(id => Number(id) === Number(currentProduct.id)));
        }).catch(() => {});
    } catch (err) {
        if (err.status === 404) { showProductNotFound(container); return; }
        showLoadError(container, `โหลดข้อมูลสินค้าไม่สำเร็จ: ${err.message}`, () => {
            container.innerHTML = '<p class="load-note">กำลังโหลดข้อมูลสินค้า...</p>';
            loadProductDetail();
        });
    }
}

// Why this visitor cannot write a review (review_state from the API). Guests see the button and are asked to sign in.
const REVIEW_BLOCKED = {
    not_received: 'เขียนรีวิวได้เมื่อคุณซื้อและได้รับสินค้านี้แล้ว',
    reviewed: 'คุณรีวิวสินค้านี้แล้ว ขอบคุณที่ให้กำลังใจช่างฝีมือ',
    own: 'นี่คือสินค้าของร้านคุณ จึงเขียนรีวิวเองไม่ได้'
};

function renderProductDetail(p) {
    // Visitors are told before pressing that adding to the cart needs an account (Cart.requireLogin)
    const loginNoteRef = (window.Auth && Auth.isLoggedIn()) ? '' : ' aria-describedby="buy-login-note"';
    const container = document.getElementById('product-detail-container');
    const target = Number(p.support_goal_target) || 0;
    const current = p.support_goal_current || 0;
    const artisanLabel = TJFormat.artisanLabel(p.disability_type);

    // Media Column: Check if 3D model exists and create toggleable view
    let mediaHtml = '';
    if (p.model_3d_url) {
        mediaHtml = `
            <div class="detail-media-card" style="background:var(--color-surface); border:1.5px solid var(--border-color); border-radius:var(--radius-lg); overflow:hidden; box-shadow:0 4px 16px rgba(0,0,0,0.04);">
                <!-- View Mode Switcher Pills -->
                <div style="display:flex; align-items:center; justify-content:space-between; padding:10px 14px; background:var(--color-surface-alt); border-bottom:1px solid var(--color-divider);">
                    <div style="display:inline-flex; background:var(--color-surface-alt); padding:3px; border-radius:9999px; gap:4px;">
                        <button type="button" id="media-btn-image" onclick="switchMediaMode('image')" style="border:none; padding:6px 14px; border-radius:9999px; font-size: 1rem; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; background:var(--color-surface); color:var(--color-primary); box-shadow:0 1px 3px rgba(0,0,0,0.1); transition:all 0.2s ease;">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"></rect><circle cx="9" cy="9" r="2"></circle><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"></path></svg>
                            <span>รูปภาพสินค้า</span>
                        </button>
                        <button type="button" id="media-btn-3d" onclick="switchMediaMode('3d')" style="border:none; padding:6px 14px; border-radius:9999px; font-size: 1rem; font-weight:700; cursor:pointer; display:inline-flex; align-items:center; gap:6px; background:transparent; color:var(--color-text-muted); transition:all 0.2s ease;">
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>
                            <span>โมเดล 3D 360°</span>
                        </button>
                    </div>

                    <div style="font-size: 1rem; color:var(--color-text-muted); display:flex; align-items:center; gap:4px;">
                        <span id="media-indicator-tag" style="background:var(--color-surface-alt); padding:2px 8px; border-radius:9999px; border:1px solid var(--color-divider);">มุมมองภาพถ่าย</span>
                    </div>
                </div>

                <!-- 1. Photo View Box -->
                <div id="media-panel-image" style="position:relative; width:100%; aspect-ratio:4/3; background:var(--color-surface-alt); overflow:hidden; display:flex; align-items:center; justify-content:center;">
                    <img fetchpriority="high" data-image-store-id="${p.store_id || ''}" src="${TJFormat.esc(p.image_url)}" alt="${TJFormat.esc(p.image_alt || p.name)}" id="main-product-image" style="width:100%; height:100%; object-fit:cover; transition:transform 0.3s ease;">
                </div>

                <!-- 2. 3D Model View Box -->
                <div id="media-panel-3d" style="position:relative; width:100%; aspect-ratio:4/3; background:var(--color-surface-alt); overflow:hidden; display:none;">
                    <model-viewer loading="lazy" 
                        src="${TJFormat.esc(p.model_3d_url)}" 
                        poster="${TJFormat.esc(p.image_url)}"
                        alt="${TJFormat.esc(p.name)} โมเดล 3 มิติ" 
                        auto-rotate 
                        camera-controls 
                        shadow-intensity="1"
                        style="width:100%; height:100%; min-height:380px;">
                    </model-viewer>
                    <div style="position:absolute; top:12px; left:12px; background:rgba(15,23,42,0.8); color:var(--color-on-primary-muted); padding:4px 10px; border-radius:var(--radius-full); font-size: 1rem; font-weight:600; z-index:5; display:flex; align-items:center; gap:5px; backdrop-filter:blur(4px);">
                        <span>🔄 หมุนดูรอบทิศทาง 360° / ซูมเข้า-ออก</span>
                    </div>
                </div>
            </div>
        `;
    } else {
        mediaHtml = `
            <div class="detail-media-card detail-photo-only" style="border-radius:var(--radius-lg); overflow:hidden; border:1px solid var(--border-color); background:var(--color-surface-alt); position:relative; aspect-ratio:4/3;">
                <img fetchpriority="high" data-image-store-id="${p.store_id || ''}" src="${TJFormat.esc(p.image_url)}" alt="${TJFormat.esc(p.image_alt || p.name)}" id="main-product-image" style="width:100%; height:100%; object-fit:cover;">
            </div>
        `;
    }

    const breadcrumb = document.getElementById('breadcrumb-product-name');
    if (breadcrumb) breadcrumb.textContent = p.name;
    container.innerHTML = `


        <!-- Product Hero Grid -->
        <div style="display:grid; grid-template-columns: 1.1fr 1fr; gap:2.5rem; margin-bottom:3rem;" id="product-detail-grid">
            <!-- Left: Media -->
            <div>
                ${mediaHtml}
                <div class="detail-thumbnails" role="group" aria-label="เลือกมุมมองสินค้า">
                    <button type="button" class="detail-thumb" data-media-thumb="image" aria-pressed="true" aria-label="ดูรูปภาพสินค้า" onclick="switchMediaMode('image')"><img loading="lazy" decoding="async" src="${TJFormat.esc(p.image_url)}" alt="" data-image-store-id="${p.store_id}"></button>
                    ${p.model_3d_url ? '<button type="button" class="detail-thumb detail-model-thumb" data-media-thumb="3d" aria-pressed="false" onclick="switchMediaMode(&quot;3d&quot;)" aria-label="3D ดูโมเดลสามมิติ"><span aria-hidden="true">◇</span> 3D</button>' : ''}
                    <a class="detail-reviews-link" href="#reviews-heading"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m12 3 2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9Z"/></svg>อ่านรีวิว</a>
                </div>
                <div style="margin-top:1rem; display:flex; flex-wrap:wrap; gap:8px; align-items:center; color:var(--text-muted); font-size: 1rem;">
                    <span class="nowrap">ผู้ผลิต:</span> <b>${TJFormat.esc(p.store_name)}</b> | 
                    <span class="nowrap">จังหวัด:</span> <b>${TJFormat.esc(p.province || 'ไม่ระบุ')}</b>
                </div>
            </div>

            <!-- Right: Details, Price & Actions -->
            <div class="detail-info" style="display:flex; flex-direction:column;">
                <div class="detail-category" style="display:flex; align-items:center; gap:8px; margin-bottom:0.75rem;">
                    ${artisanLabel ? `<span class="disability-badge" style="background:var(--color-text); color:var(--color-on-primary-muted);">${artisanLabel}</span>` : ''}
                    <span style="font-size: 1rem; color:var(--text-muted);">หมวดหมู่: ${TJFormat.esc(p.category_name)}</span>
                </div>

                <h1 style="font-size:1.8rem; margin-bottom:0.75rem;">${TJFormat.esc(p.name)}</h1>

                <div class="detail-rating" style="display:flex; align-items:center; gap:12px; margin-bottom:1.25rem;">
                    <div style="font-size:1.1rem; color:var(--color-accent); font-weight:700;">
                        ${Number(p.review_count) > 0 ? `คะแนน ${TJFormat.rating(p.average_rating)} <span style="font-size: 1rem; color:var(--text-muted); font-weight:normal;">(จาก ${p.review_count} รีวิว)</span>` : '<span style="color:var(--text-muted); font-weight:600;">ยังไม่มีรีวิว</span>'}
                    </div>
                    <button type="button" onclick="speakProductDetail()" class="btn btn-tts" title="อ่านออกเสียงข้อมูลทั้งหมด">
                        ฟังเรื่องราวและรายละเอียด
                    </button>
                </div>

                <!-- Price Box -->
                <div class="detail-price" style="background:var(--color-success-soft); border:1px solid var(--color-divider); padding:1.25rem; border-radius:var(--radius-lg); margin-bottom:1.5rem; display:flex; justify-content:space-between; align-items:center;">
                    <div>
                        <div style="font-size: 1rem; color:var(--color-success); font-weight:600;">ราคาจำหน่าย</div>
                        <div style="font-family:var(--font-heading); font-size:2.2rem; font-weight:700; color:var(--color-success);">
                            ${TJFormat.money(p.price)}
                        </div>
                    </div>
                    <div style="text-align:right;">
                        <span style="font-size: 1rem; color:${p.stock > 0 ? 'var(--color-success)' : 'var(--color-error)'}; font-weight:600;">
                            ${p.stock > 0 ? `คงเหลือ ${p.stock} ชิ้น` : 'สินค้าหมดชั่วคราว'}
                        </span>
                    </div>
                </div>

                <div class="detail-specs-card">
                    <dl class="detail-specs">
                        <dt>ขนาด</dt><dd>${TJFormat.esc(p.dimensions || 'ไม่ระบุ')}</dd>
                        <dt>น้ำหนัก</dt><dd>${TJFormat.esc(p.weight || 'ไม่ระบุ')}</dd>
                        ${p.material ? `<dt>วัสดุ</dt><dd>${TJFormat.esc(p.material)}</dd>` : ''}
                        ${p.pattern ? `<dt>ลวดลาย</dt><dd>${TJFormat.esc(p.pattern)}</dd>` : ''}
                        <dt>เทคนิคช่าง</dt><dd>${TJFormat.esc(p.craft_technique || 'งานฝีมือแฮนด์เมด')}</dd>
                        <dt>ผู้ผลิต</dt><dd><a href="/store-detail.html?id=${p.store_id}">${TJFormat.esc(p.store_name)}</a></dd>
                        <dt>จังหวัด</dt><dd>${TJFormat.esc(p.province || 'ไม่ระบุ')}</dd>
                        <dt>คงเหลือ</dt><dd>${p.stock} ชิ้น</dd>
                    </dl>
                    ${(p.tags || []).length ? `
                    <div class="detail-tags">
                        <h2 id="detail-tags-title" class="detail-tags-title">แท็ก</h2>
                        <ul class="detail-tag-list" aria-labelledby="detail-tags-title">
                            ${p.tags.map(tag => `<li><a class="detail-tag" href="/products.html?tag=${encodeURIComponent(tag)}">#${TJFormat.esc(tag)}</a></li>`).join('')}
                        </ul>
                    </div>` : ''}

                    <section class="detail-colors" id="detail-colors" aria-labelledby="detail-colors-title" hidden></section>
                </div>

                <!-- Quantity & Action buttons -->
                <div id="product-actions-wrapper" style="margin-top:auto; display:flex; flex-direction:column; gap:0.75rem;">
                    <div style="display:flex; align-items:center; gap:12px; margin-bottom:4px;">
                        <label for="buy-qty-input" style="font-weight:700; font-size: 1rem; color:var(--text-main);">จำนวน:</label>
                        <div style="display:inline-flex; align-items:center; border:1.5px solid var(--border-color); border-radius:var(--radius-md); background:var(--color-surface); overflow:hidden;">
                            <button type="button" onclick="adjustQty(-1)" style="border:none; background:transparent; padding:6px 14px; font-weight:700; font-size:1.1rem; cursor:pointer;" aria-label="ลดจำนวน">-</button>
                            <input type="number" id="buy-qty-input" value="1" min="1" max="${p.stock || 99}" readonly style="width:48px; border:none; text-align:center; font-weight:700; font-size:1rem; background:transparent;">
                            <button type="button" onclick="adjustQty(1)" style="border:none; background:transparent; padding:6px 14px; font-weight:700; font-size:1.1rem; cursor:pointer;" aria-label="เพิ่มจำนวน">+</button>
                        </div>
                        <span style="font-size: 1rem; color:var(--text-muted);">สูงสุด ${p.stock} ชิ้น</span>
                    </div>
                    <div id="buy-buttons" style="display:flex; gap:1rem;">
                        <button onclick="handleAddToCart(${p.id}, false)"${loginNoteRef} class="btn btn-lg btn-outline-primary" style="flex:1; font-weight:700; display:inline-flex; align-items:center; justify-content:center; gap:8px;">
                            เพิ่มลงตะกร้า
                        </button>
                        <button onclick="handleAddToCart(${p.id}, true)"${loginNoteRef} class="btn btn-lg btn-primary" style="flex:1.2; font-weight:700; display:inline-flex; align-items:center; justify-content:center; gap:8px;">
                            สั่งซื้อทันที
                        </button>
                    </div>
                    <ul class="detail-buy-notes">
                        ${loginNoteRef ? '<li id="buy-login-note"><strong>ต้องเข้าสู่ระบบก่อนใส่ตะกร้า</strong> ยังไม่มีบัญชีสมัครได้ในขั้นตอนถัดไป</li>' : ''}
                        <li>ค่าจัดส่งร้านละ ${TJFormat.money(Cart.SHIPPING_PER_STORE)} (สั่งหลายชิ้นจากร้านเดียวกันจ่ายครั้งเดียว)</li>
                        <li>ยกเลิกคำสั่งซื้อเองได้ ก่อนร้านเริ่มเตรียมสินค้า</li>
                    </ul>
                    <div class="detail-secondary-actions">
                        <button type="button" class="btn-report-link" onclick="ReportDialog.open('product', ${p.id}, currentProduct && currentProduct.name)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M4 22V4M4 4h13l-2 4 2 4H4"/></svg>รายงานสินค้านี้</button>
                        ${window.Auth && Auth.getUser()?.role === 'admin' ? (Number(p.removed_by_admin)
                            ? `<a class="btn-admin-remove" href="/admin-products.html?status=removed">ถูกนำออกแล้ว: ${String(p.removal_reason || '').replace(/[&<>"']/g, '')}</a>`
                            : `<a class="btn-admin-remove" href="/admin-products.html?remove=${p.id}">นำสินค้าออก (ผู้ดูแลระบบ)</a>`) : ''}
                        <button type="button" class="detail-favorite" id="detail-favorite" aria-label="เพิ่มสินค้าในรายการโปรด" aria-pressed="false" onclick="toggleDetailFavorite()">♡</button>
                    </div>
                </div>
            </div>
        </div>

        <!-- Artisan Storytelling Section (Key Focus of the Project) -->
        <section style="background:var(--bg-card); border:2px solid var(--border-color); border-radius:var(--radius-lg); padding:2rem; margin-bottom:3rem;" aria-labelledby="story-heading">
            <div style="display:flex; flex-wrap:wrap; gap:8px 1rem; justify-content:space-between; align-items:center; margin-bottom:1.25rem;">
                <h2 id="story-heading" class="section-title" style="display:flex; align-items:center; gap:8px;">
                    เรื่องราวความเป็นมาและคุณค่าของผลงาน
                </h2>
                <button onclick="A11y.speak(document.getElementById('story-content').innerText)" class="btn-tts">
                    ฟังเรื่องราว
                </button>
            </div>

            <div id="story-content" class="detail-story">
                ${storySection('แรงบันดาลใจและกระบวนการสร้างสรรค์', p.story)}
                ${storySection('รายละเอียดชิ้นงาน', p.description === p.story ? '' : p.description)}
                ${storySection(`เรื่องราวจากร้าน ${p.store_name}`, p.store_story)}
            </div>
            <p class="detail-story-contact"><a class="btn btn-outline-dark" href="/messages.html?store_id=${encodeURIComponent(p.store_id)}">แชทกับผู้ขาย</a></p>

            <!-- Support Goal of this Maker (only when the store has set one) -->
            ${p.support_goal_title && target > 0 ? `
            <div class="detail-goal">
                <p class="detail-goal-label">เป้าหมายพัฒนาอาชีพของช่างฝีมือท่านนี้</p>
                <h3 class="detail-goal-title">${TJFormat.esc(p.support_goal_title)}</h3>
                ${TJFormat.goalMeter({ current, target, people: p.supporter_count, title: p.support_goal_title })}
                <div class="goal-progress-meta">
                    <b>${TJFormat.supportText(current, p.supporter_count)}</b>
                    <span>เป้าหมาย ${TJFormat.money(target)}</span>
                </div>
            </div>` : ''}
        </section>

        <!-- Public questions and answers (loadQuestions) -->
        <section class="product-questions" aria-labelledby="questions-heading">
            <h2 id="questions-heading" class="section-title" tabindex="-1">ถาม-ตอบเกี่ยวกับสินค้า</h2>
            <div id="questions-box"><p class="review-state-note">กำลังโหลดคำถาม...</p></div>
        </section>

        <!-- Customer Reviews & Seller Responses -->
        <section style="background:var(--bg-card); border:1px solid var(--border-color); border-radius:var(--radius-lg); padding:2rem;" aria-labelledby="reviews-heading">
            <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:1.5rem; flex-wrap:wrap; gap:1rem;">
                <h2 id="reviews-heading" class="section-title">รีวิวและความคิดเห็น (${p.reviews ? p.reviews.length : 0})</h2>
                ${REVIEW_BLOCKED[p.review_state] ? '' : '<button type="button" id="write-review-btn" onclick="showReviewModal()" class="btn btn-sm btn-outline-primary">เขียนรีวิวสินค้า</button>'}
            </div>
            ${REVIEW_BLOCKED[p.review_state] ? `<p id="review-state-note" class="review-state-note">${REVIEW_BLOCKED[p.review_state]}</p>` : ''}

            <p id="review-helpful-status" class="sr-only" role="status" aria-live="polite"></p>
            <!-- Review list -->
            <div id="reviews-list" style="display:flex; flex-direction:column; gap:1.25rem;">
                ${p.reviews && p.reviews.length > 0 ? p.reviews.map(r => `
                    <div style="border-bottom:1px solid var(--border-color); padding-bottom:1.25rem;">
                        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:6px;">
                            <div style="display:flex; align-items:center; gap:8px;">
                                <img loading="lazy" decoding="async" src="${TJFormat.esc(r.buyer_avatar || '/images/default-avatar.svg')}" alt="" style="width:32px; height:32px; border-radius:50%; object-fit:cover;">
                                <b style="font-size: 1rem;">${TJFormat.esc(r.buyer_name)}</b>
                                <span style="color:var(--color-accent);" role="img" aria-label="${Number(r.rating)} จาก 5 ดาว">${'★'.repeat(r.rating)}${'☆'.repeat(5 - r.rating)}</span>
                            </div>
                            <span style="font-size: 1rem; color:var(--text-muted);">${new Date(r.created_at).toLocaleDateString('th-TH')}</span>
                        </div>
                        <p style="font-size: 1rem; line-height:1.6; color:var(--text-main); margin-bottom:8px;">
                            ${TJFormat.esc(r.comment)}
                        </p>
                        ${r.seller_reply ? `
                            <div style="background:var(--color-surface-alt); border-left:3px solid var(--primary); padding:10px 14px; border-radius:0 8px 8px 0; margin-top:8px; font-size: 1rem;">
                                <b style="color:var(--primary-dark);">คำตอบกลับจากช่างฝีมือ (${TJFormat.esc(p.store_name)}):</b>
                                <div style="margin-top:2px;">${TJFormat.esc(r.seller_reply)}</div>
                            </div>
                        ` : ''}
                        ${Number(r.buyer_id) === Number(Auth.getUser()?.id) ? '' : `<button type="button" class="btn btn-sm btn-outline-dark review-helpful" data-review-id="${Number(r.id)}" aria-pressed="${r.voted_by_me ? 'true' : 'false'}"><span>มีประโยชน์ (<span class="review-helpful-count">${Number(r.helpful_count) || 0}</span>)</span></button>`}
                    </div>
                `).join('') : '<div style="color:var(--text-muted); text-align:center; padding:1.5rem;">ยังไม่มีรีวิวสำหรับสินค้านี้ ร่วมเป็นคนแรกที่ส่งกำลังใจให้ผู้ผลิต!</div>'}
            </div>
        </section>

        <!-- Review dialog: a real <dialog>, so focus stays inside and Esc closes it -->
        <dialog id="review-modal" class="report-dialog" aria-labelledby="review-dialog-title">
            <form method="dialog" id="review-form">
                <h2 id="review-dialog-title">เขียนรีวิวสินค้า</h2>
                <p class="report-dialog-target">${TJFormat.esc(p.name)}</p>
                <label for="review-rating-select" class="report-detail-label">ให้คะแนนความพึงพอใจ</label>
                <select id="review-rating-select">
                    <option value="5">5 ดาว - ประทับใจมากที่สุด</option>
                    <option value="4">4 ดาว - ดีมาก</option>
                    <option value="3">3 ดาว - ปานกลาง</option>
                    <option value="2">2 ดาว - พอใช้</option>
                    <option value="1">1 ดาว - ต้องปรับปรุง</option>
                </select>
                <label for="review-comment-input" class="report-detail-label">ข้อความรีวิวและกำลังใจแก่ช่างฝีมือ</label>
                <textarea id="review-comment-input" rows="4" maxlength="2000" required aria-describedby="review-error" placeholder="บอกเล่าความรู้สึก ความประณีตของชิ้นงาน หรือส่งกำลังใจ..."></textarea>
                <p id="review-error" class="report-error" role="alert"></p>
                <div class="report-actions">
                    <button type="button" onclick="closeReviewModal()" class="btn btn-outline">ยกเลิก</button>
                    <button type="submit" id="review-submit" class="btn btn-primary">ส่งรีวิว</button>
                </div>
            </form>
        </dialog>

        ${p.stock > 0 ? `
        <div id="buy-bar" class="buy-bar" role="region" aria-label="ซื้อสินค้านี้">
            <p class="buy-bar-price"><strong id="buy-bar-total"></strong> <span id="buy-bar-qty"></span></p>
            <div class="buy-bar-buttons">
                <button type="button" onclick="handleAddToCart(${p.id}, false)"${loginNoteRef} class="btn btn-outline-primary">ใส่ตะกร้า</button>
                <button type="button" onclick="handleAddToCart(${p.id}, true)"${loginNoteRef} class="btn btn-primary">สั่งซื้อทันที</button>
            </div>
        </div>` : ''}
    `;
    document.getElementById('review-form').noValidate = true;
    document.getElementById('review-form').addEventListener('submit', event => { event.preventDefault(); submitReview(p.id); });
    if (window.ProductColors) ProductColors.render(document.getElementById('detail-colors'), p.image_url, p.name);
}

function adjustQty(delta) {
    const input = document.getElementById('buy-qty-input');
    if (!input) return;
    let val = parseInt(input.value, 10) || 1;
    const max = currentProduct ? (currentProduct.stock || 99) : 99;
    val = Math.max(1, Math.min(max, val + delta));
    input.value = val;
    updateBuyBar(val);
}

// Phones: price and buy buttons at the bottom of the screen while the real ones are out of sight (buy-bar in product-detail-layout.css)
function updateBuyBar(quantity) {
    const total = document.getElementById('buy-bar-total');
    if (!total) return;
    total.textContent = TJFormat.money(currentProduct.price * quantity);
    document.getElementById('buy-bar-qty').textContent = `${quantity} ชิ้น`;
}

function initBuyBar() {
    const bar = document.getElementById('buy-bar'), buttons = document.getElementById('buy-buttons');
    if (!bar || !buttons || !('IntersectionObserver' in window)) return;
    updateBuyBar(1);
    const root = document.documentElement;
    // The chat button, the messages and the end of the page move up by the height of the bar
    new ResizeObserver(() => { if (bar.offsetHeight) root.style.setProperty('--buy-bar-height', `${bar.offsetHeight}px`); }).observe(bar);
    new IntersectionObserver(entries => root.classList.toggle('has-buy-bar', !entries[entries.length - 1].isIntersecting), { rootMargin: '-64px 0px 0px 0px' }).observe(buttons);
}

function handleAddToCart(productId, redirectNow = false) {
    if (!currentProduct) return;

    if (Number(currentProduct.stock) <= 0) { window.showToast?.('สินค้าหมดชั่วคราว', 'warning'); return; }
    const qtyInput = document.getElementById('buy-qty-input');
    const quantity = qtyInput ? (parseInt(qtyInput.value, 10) || 1) : 1;

    const added = Cart.addItem({
        id: currentProduct.id,
        name: currentProduct.name,
        price: currentProduct.price,
        image_url: currentProduct.image_url,
        store_id: currentProduct.store_id,
        store_name: currentProduct.store_name,
        disability_type: currentProduct.disability_type,
        stock: Number(currentProduct.stock)
    }, quantity, { goToCart: redirectNow });

    if (added && redirectNow) {   // a visitor is on the way to the sign-in page instead
        window.location.href = '/cart.html';
    }
}

// ---------- Questions and answers ----------
function focusQuestions() {
    const heading = document.getElementById('questions-heading');
    heading?.scrollIntoView({ block: 'center' });
    heading?.focus({ preventScroll: true });
}

async function loadQuestions() {
    const box = document.getElementById('questions-box');
    let res;
    try {
        res = await API.get(`/questions?product_id=${Number(currentProduct.id)}`);
    } catch (err) {
        box.innerHTML = `<p class="review-state-note">โหลดคำถามไม่สำเร็จ: ${TJFormat.esc(err.message)}</p>`;
        return;
    }
    const date = value => new Date(value).toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: 'numeric' });
    const answerForm = q => `
        <form class="question-form" data-answer="${Number(q.question_id)}">
            <label for="answer-${Number(q.question_id)}">${q.answer ? 'แก้ไขคำตอบ' : 'ตอบคำถามนี้'}</label>
            <textarea id="answer-${Number(q.question_id)}" rows="2" maxlength="1000" required aria-describedby="answer-${Number(q.question_id)}-error">${TJFormat.esc(q.answer || '')}</textarea>
            <p id="answer-${Number(q.question_id)}-error" class="report-error" role="alert"></p>
            <button type="submit" class="btn btn-sm btn-primary">${q.answer ? 'บันทึกคำตอบ' : 'ส่งคำตอบ'}</button>
        </form>`;
    box.innerHTML = `
        ${res.can_ask ? `<form class="question-form" id="question-form">
            <label for="question-input">อยากรู้อะไรเกี่ยวกับสินค้านี้</label>
            <textarea id="question-input" rows="2" maxlength="500" required aria-describedby="question-hint question-input-error" placeholder="เช่น ซักน้ำได้ไหม ใช้เวลาทำกี่วัน"></textarea>
            <p id="question-hint" class="review-state-note">ทุกคนเห็นคำถามและชื่อแรกของคุณ อย่าใส่เบอร์โทรหรือที่อยู่ ถ้าเป็นเรื่องส่วนตัวให้ใช้แชตกับร้านค้า</p>
            <p id="question-input-error" class="report-error" role="alert"></p>
            <button type="submit" class="btn btn-sm btn-primary">ส่งคำถาม</button>
        </form>` : ''}
        ${res.data.length ? `<ul class="question-list">${res.data.map(q => `
            <li${q.is_hidden ? ' class="is-hidden-question"' : ''}>
                <p class="question-text"><b>ถาม:</b> ${TJFormat.esc(q.question)}</p>
                <p class="question-meta">${TJFormat.esc(q.asker)} · ${date(q.created_at)}${q.is_hidden ? ' · ซ่อนอยู่' : ''}</p>
                ${q.answer ? `<div class="question-answer"><p class="question-text"><b>ตอบ:</b> ${TJFormat.esc(q.answer)}</p><p class="question-meta">${TJFormat.esc(res.store_name)} · ${date(q.answered_at)}</p></div>` : '<p class="question-meta">รอร้านค้าตอบ</p>'}
                ${res.can_answer ? (q.answer ? `<details><summary>แก้ไขคำตอบ</summary>${answerForm(q)}</details>` : answerForm(q)) : ''}
                ${res.can_hide ? `<button type="button" class="btn btn-sm btn-outline-dark" data-hide="${Number(q.question_id)}" data-hidden="${q.is_hidden ? '' : '1'}">${q.is_hidden ? 'แสดงคำถามนี้' : 'ซ่อนคำถามนี้'}</button>` : ''}
            </li>`).join('')}</ul>` : `<p class="review-state-note">ยังไม่มีคำถามเกี่ยวกับสินค้านี้</p>`}`;

    document.getElementById('question-form')?.addEventListener('submit', event => {
        event.preventDefault();
        if (!Auth.isLoggedIn()) {
            Auth.goToLogin('กรุณาเข้าสู่ระบบก่อนถามคำถาม', window.location.pathname + window.location.search + '#questions');
            return;
        }
        sendQuestionForm(event.target, 5, text => API.post('/questions', { product_id: currentProduct.id, question: text }));
    });
    box.querySelectorAll('[data-answer]').forEach(form => form.addEventListener('submit', event => {
        event.preventDefault();
        sendQuestionForm(form, 2, text => API.put(`/questions/${form.dataset.answer}/answer`, { answer: text }));
    }));
    box.querySelectorAll('form').forEach(form => { form.noValidate = true; });
    box.querySelectorAll('[data-hide]').forEach(button => button.addEventListener('click', () =>
        saveQuestion(button, () => API.put(`/questions/${button.dataset.hide}/hidden`, { hidden: Boolean(button.dataset.hidden) }), message => window.showToast(message, 'error'))));
}

function sendQuestionForm(form, min, send) {
    const field = form.querySelector('textarea');
    const error = form.querySelector('[role="alert"]');
    const text = field.value.trim();
    error.textContent = text.length < min ? `กรุณาพิมพ์อย่างน้อย ${min} ตัวอักษร` : '';
    field.setAttribute('aria-invalid', String(text.length < min));
    if (text.length < min) { field.focus(); return; }
    return saveQuestion(form.querySelector('button'), () => send(text), message => { error.textContent = message; });
}

// Save, draw the list again and continue at its heading
async function saveQuestion(button, save, showError) {
    button.disabled = true;
    try {
        const res = await save();
        window.showToast(res.message, 'success');
        await loadQuestions();
        focusQuestions();
    } catch (err) {
        showError(err.message || 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง');
        button.disabled = false;
    }
}

function showReviewModal() {
    const isLoggedIn = (typeof Auth !== 'undefined' && Auth.isLoggedIn && Auth.isLoggedIn()) || 
                       (window.Auth && window.Auth.isLoggedIn && window.Auth.isLoggedIn()) || 
                       (!!localStorage.getItem('token') && !!localStorage.getItem('user'));

    if (!isLoggedIn) {
        Auth.goToLogin('กรุณาเข้าสู่ระบบก่อนเขียนรีวิว');
        return;
    }
    document.getElementById('review-error').textContent = '';
    document.getElementById('review-modal').showModal();
    document.getElementById('review-rating-select').focus();
}

function closeReviewModal() {
    document.getElementById('review-modal').close();     // the browser gives the focus back to the button
}

async function submitReview(productId) {
    const error = document.getElementById('review-error');
    const field = document.getElementById('review-comment-input');
    const submit = document.getElementById('review-submit');
    const comment = field.value.trim();

    error.textContent = comment ? '' : 'กรุณากรอกข้อความรีวิว';
    field.toggleAttribute('aria-invalid', false);
    if (!comment) {
        field.setAttribute('aria-invalid', 'true');
        field.focus();
        return;
    }

    submit.disabled = true;
    try {
        await API.post('/reviews', {
            product_id: productId,
            rating: parseInt(document.getElementById('review-rating-select').value, 10),
            comment
        });
        closeReviewModal();
        window.showToast('บันทึกรีวิวสำเร็จ ขอขอบพระคุณเป็นอย่างยิ่ง', 'success');
        // The page is drawn again: continue at the review list, where the new review is
        await loadProductDetail();
        const heading = document.getElementById('reviews-heading');
        if (heading) { heading.tabIndex = -1; heading.focus(); }
    } catch (err) {
        error.textContent = err.message || 'ส่งรีวิวไม่สำเร็จ กรุณาลองอีกครั้ง';
        submit.disabled = false;
    }
}

// One part of the story: a heading and one <p> per paragraph the seller typed. Nothing is drawn for empty text.
function storySection(title, text) {
    const paragraphs = String(text || '').split(/\n+/).map(line => line.trim()).filter(Boolean);
    if (!paragraphs.length) return '';
    return `<h3>${TJFormat.esc(title)}</h3>${paragraphs.map(line => `<p>${TJFormat.esc(line)}</p>`).join('')}`;
}

function speakProductDetail() {
    if (!currentProduct) return;
    A11y.speak(`${currentProduct.name}. ราคา ${TJFormat.number(currentProduct.price)} บาท. ${document.getElementById('story-content').innerText}`);
}

function switchMediaMode(mode) {
    const imgPanel = document.getElementById('media-panel-image');
    const d3Panel = document.getElementById('media-panel-3d');
    const btnImg = document.getElementById('media-btn-image');
    const btn3d = document.getElementById('media-btn-3d');
    const indicator = document.getElementById('media-indicator-tag');

    if (!imgPanel || !d3Panel || !btnImg || !btn3d) return;
    // Selected thumbnail: thick brand-colour border (aria-pressed), the others stay at full opacity
    document.querySelectorAll('[data-media-thumb]').forEach(thumb => thumb.setAttribute('aria-pressed', String(thumb.dataset.mediaThumb === mode)));

    if (mode === '3d') {
        imgPanel.style.display = 'none';
        d3Panel.style.display = 'block';

        // Update button states
        btn3d.style.background = 'var(--color-primary)';
        btn3d.style.color = 'var(--color-on-primary)';
        btn3d.style.boxShadow = '0 1px 3px rgba(0,0,0,0.15)';

        btnImg.style.background = 'transparent';
        btnImg.style.color = 'var(--color-text-muted)';
        btnImg.style.boxShadow = 'none';

        if (indicator) {
            indicator.innerText = 'มุมมอง 3D Interactive';
            indicator.style.background = 'var(--color-primary-soft)';
            indicator.style.color = 'var(--color-accent)';
            indicator.style.borderColor = 'var(--color-accent)';
        }

        if (window.showToast) {
            window.showToast('เปิดโหมดโมเดล 3D 360° (คลิกลากเพื่อหมุน และซูมเข้า-ออก)', 'info', 2500);
        }
    } else {
        d3Panel.style.display = 'none';
        imgPanel.style.display = 'flex';

        // Update button states
        btnImg.style.background = 'var(--color-surface)';
        btnImg.style.color = 'var(--color-primary)';
        btnImg.style.boxShadow = '0 1px 3px rgba(0,0,0,0.1)';

        btn3d.style.background = 'transparent';
        btn3d.style.color = 'var(--color-text-muted)';
        btn3d.style.boxShadow = 'none';

        if (indicator) {
            indicator.innerText = 'มุมมองภาพถ่าย';
            indicator.style.background = 'var(--color-surface-alt)';
            indicator.style.color = 'var(--color-text-muted)';
            indicator.style.borderColor = 'var(--color-divider)';
        }
    }
}

window.switchMediaMode = switchMediaMode;

document.addEventListener('DOMContentLoaded', loadProductDetail);

function setDetailFavorite(active) {
    const button = document.getElementById('detail-favorite');
    if (!button) return;
    button.setAttribute('aria-pressed', String(active));
    button.setAttribute('aria-label', active ? 'นำสินค้าออกจากรายการโปรด' : 'เพิ่มสินค้าในรายการโปรด');
    button.textContent = active ? '♥' : '♡';
}
async function toggleDetailFavorite() {
    if (!Auth.isLoggedIn()) {
        Auth.goToLogin('กรุณาเข้าสู่ระบบก่อนบันทึกรายการโปรด');
        return;
    }
    const button = document.getElementById('detail-favorite');
    button.disabled = true;
    try {
        const result = await API.post('/favorites/toggle', { product_id: currentProduct.id });
        if (!result.success) throw new Error(result.message || 'บันทึกรายการโปรดไม่สำเร็จ');
        setDetailFavorite(result.is_favorited);
    } catch (error) { window.showToast?.(error.message, 'error'); }
    finally { button.disabled = false; }
}

// "มีประโยชน์" on a review (review_votes): press again to take the vote back
document.addEventListener('click', async (event) => {
    const button = event.target.closest('.review-helpful');
    if (!button) return;
    if (!Auth.isLoggedIn()) {
        Auth.goToLogin('เข้าสู่ระบบก่อน จึงจะโหวตว่ารีวิวมีประโยชน์ได้', location.pathname + location.search + '#reviews-heading');
        return;
    }
    button.disabled = true;
    try {
        const res = await API.post(`/reviews/${button.dataset.reviewId}/helpful`);
        button.setAttribute('aria-pressed', res.voted ? 'true' : 'false');
        button.querySelector('.review-helpful-count').textContent = res.helpful_count;
        document.getElementById('review-helpful-status').textContent = `${res.message} ตอนนี้มีคนบอกว่ามีประโยชน์ ${res.helpful_count} คน`;
    } catch (err) {
        document.getElementById('review-helpful-status').textContent = err.message;
    } finally {
        button.disabled = false;
        button.focus();
    }
});
