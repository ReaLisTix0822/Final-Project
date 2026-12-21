// ==============================================================================
// PRODUCT ADD & EDIT CONTROLLER (STANDALONE PAGE)
// Handles creation, edit, TRELLIS.2 3D generation, image upload & Gemini Story
// ==============================================================================

let currentSellerStore = null;
let isEditMode = false;
let currentEditId = null;

async function initProductAddPage() {
    if (!Auth.isLoggedIn()) {
        window.location.href = '/login.html?redirect=' + encodeURIComponent(window.location.href);
        return;
    }

    const user = Auth.getUser();
    if (user.role !== 'seller' && user.role !== 'admin') {
        alert('หน้านี้สำหรับบัญชีผู้ขายหรือแอดมินเท่านั้น');
        window.location.href = '/index.html';
        return;
    }

    currentSellerStore = Auth.getStore();
    if (!currentSellerStore) {
        try {
            const meRes = await API.get('/auth/me');
            if (meRes.success && meRes.store) {
                currentSellerStore = meRes.store;
                localStorage.setItem('store', JSON.stringify(currentSellerStore));
            }
        } catch (e) {
            console.warn('Could not fetch store profile:', e);
        }
    }

    // The button appears only when the server can really make a model
    API.get('/ai/status').then(res => {
        document.getElementById('btn-trellis-generate').hidden = !res.model_3d_configured;
    }).catch(() => {});

    // Check if in edit mode from URL parameter (?id=123)
    const urlParams = new URLSearchParams(window.location.search);
    const productId = urlParams.get('id') || urlParams.get('edit');

    if (productId) {
        isEditMode = true;
        currentEditId = productId;
        document.getElementById('page-title').innerText = 'แก้ไขข้อมูลสินค้า & โมเดล 3 มิติ';
        document.getElementById('page-subtitle').innerText = 'อัปเดตรายละเอียด ราคา สต็อก เรื่องราว และไฟล์โมเดล 3 มิติของชิ้นงาน';
        document.getElementById('breadcrumb-current-action').innerText = 'แก้ไขสินค้า #' + productId;
        document.getElementById('btn-submit-text').innerText = 'บันทึกการแก้ไขสินค้า';
        document.getElementById('edit-product-id').value = productId;
        await loadExistingProduct(productId);
    }
}

let loadedStock = null;      // the stock when the form was opened

async function loadExistingProduct(productId) {
    try {
        const res = await API.get(`/products/${productId}`);
        if (!res.success || !res.data) {
            alert('ไม่พบข้อมูลสินค้านี้');
            window.location.href = '/seller-dashboard.html';
            return;
        }

        const p = res.data;
        document.getElementById('p-name').value = p.name || '';
        document.getElementById('p-category').value = p.category_id || 1;
        document.getElementById('p-price').value = p.price || '';
        document.getElementById('p-stock').value = p.stock ?? 10;
        loadedStock = Number(p.stock ?? 10);
        document.getElementById('p-dimensions').value = p.dimensions || '';
        document.getElementById('p-tags').value = (p.tags || []).join(', ');
        document.getElementById('p-image').value = p.image_url || '';
        document.getElementById('p-3d').value = p.model_3d_url || '';
        document.getElementById('p-image-alt').value = p.image_alt && p.image_alt !== p.name ? p.image_alt : '';
        document.getElementById('p-story').value = p.story || '';
        document.getElementById('p-desc').value = p.description || '';

        // Sync Image Preview
        if (p.image_url) {
            syncProductImagePreview(p.image_url);
        }

        // Sync 3D Preview
        if (p.model_3d_url) {
            show3DPreview(p.model_3d_url, p.image_url);
        }
    } catch (err) {
        alert('เกิดข้อผิดพลาดในการโหลดสินค้า: ' + err.message);
        window.location.href = '/seller-dashboard.html';
    }
}

// ==============================================================================
// FORM SUBMISSION (CREATE OR UPDATE)
// ==============================================================================

// Same rules as the server (routes/products.js); messages say how to fix the field
function validateProductForm() {
    const $ = id => document.getElementById(id);
    return FormErrors.validate('product-error-summary', [
        { field: $('p-name'), label: 'ชื่อสินค้า', check: v => !v.trim() ? 'กรุณากรอกชื่อสินค้า เช่น กระเป๋าสะพายผักตบชวา' : '' },
        { field: $('p-category'), label: 'หมวดหมู่สินค้า', check: v => !v ? 'กรุณาเลือกหมวดหมู่สินค้า' : '' },
        { field: $('p-price'), label: 'ราคาจำหน่าย', check: v => v.trim() === '' ? 'กรุณากรอกราคาเป็นตัวเลข เช่น 490' : !(Number(v) >= 1) ? 'ราคาต้องเป็นตัวเลขตั้งแต่ 1 บาทขึ้นไป' : '' },
        { field: $('p-stock'), label: 'จำนวนในสต็อก', check: v => v.trim() === '' ? 'กรุณากรอกจำนวนสินค้า (ใส่ 0 ถ้ายังไม่มีของ)' : !Number.isInteger(Number(v)) || Number(v) < 0 ? 'จำนวนต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป' : Number(v) > 1000000 ? 'จำนวนต้องไม่เกิน 1,000,000 ชิ้น' : '' },
        { field: $('p-image'), label: 'รูปภาพหลัก', check: v => !v.trim() ? 'กรุณาเลือกรูปจากเครื่อง หรือวางลิงก์รูปภาพสินค้า' : '' },
        { field: $('p-image-alt'), label: 'คำอธิบายรูปภาพ', check: v => v.trim().length > 255 ? 'คำอธิบายรูปต้องไม่เกิน 255 ตัวอักษร' : '' },
        { field: $('p-tags'), label: 'แท็ก', check: checkTags }
    ]);
}

// Same rules as services/productTags.js: at most 5 different tags, each up to 30 characters
function splitTags(value) {
    const seen = new Set();
    return value.split(',').map(t => t.replace(/\s+/g, ' ').trim()).filter(t => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
}
function checkTags(value) {
    const tags = splitTags(value);
    const long = tags.find(t => t.length > 30);
    if (long) return `แท็ก "${long.slice(0, 12)}…" ยาวเกิน 30 ตัวอักษร กรุณาย่อให้สั้นลง`;
    return tags.length > 5 ? `ใส่แท็กได้ไม่เกิน 5 คำ ตอนนี้มี ${tags.length} คำ` : '';
}

async function handleProductFormSubmit(e) {
    e.preventDefault();
    if (!validateProductForm()) return;   // nothing typed is cleared

    const btnSubmit = document.getElementById('btn-submit-product');
    const submitText = document.getElementById('btn-submit-text');
    const statusIndicator = document.getElementById('save-status-indicator');
    const origText = submitText.innerText;

    btnSubmit.disabled = true;
    submitText.innerText = 'กำลังบันทึกข้อมูล...';
    if (statusIndicator) statusIndicator.innerText = '⏳ กำลังส่งข้อมูลไปยังระบบ...';

    const payload = {
        name: document.getElementById('p-name').value.trim(),
        category_id: parseInt(document.getElementById('p-category').value, 10),
        price: parseFloat(document.getElementById('p-price').value),
        stock: parseInt(document.getElementById('p-stock').value, 10),
        dimensions: document.getElementById('p-dimensions').value.trim(),
        image_url: document.getElementById('p-image').value.trim(),
        image_alt: document.getElementById('p-image-alt').value.trim(),
        model_3d_url: document.getElementById('p-3d').value.trim() || null,
        story: document.getElementById('p-story').value.trim(),
        description: document.getElementById('p-desc').value.trim(),
        tags: splitTags(document.getElementById('p-tags').value)
    };

    // Not changed here: leave it out, so a sale made while this form was open is not undone
    if (isEditMode && payload.stock === loadedStock) delete payload.stock;

    try {
        let res;
        if (isEditMode && currentEditId) {
            res = await API.put(`/products/${currentEditId}`, payload);
        } else {
            res = await API.post('/products', payload);
        }

        if (res.success) {
            if (window.showToast) {
                window.showToast(isEditMode ? 'แก้ไขสินค้าเรียบร้อยแล้ว' : 'เพิ่มสินค้าใหม่ลงในร้านค้าสำเร็จแล้ว', 'success');
            }
            if (statusIndicator) statusIndicator.innerText = '✅ บันทึกสำเร็จ!';

            // Redirect back to seller dashboard after short delay
            setTimeout(() => {
                window.location.href = '/seller-dashboard.html';
            }, 800);
        } else {
            throw new Error(res.message || 'บันทึกไม่สำเร็จ');
        }
    } catch (err) {
        // Shown above the form; everything typed stays in the fields
        FormErrors.showMessage('product-error-summary', `บันทึกไม่สำเร็จ: ${err.message}`);
        if (statusIndicator) statusIndicator.innerText = 'บันทึกไม่สำเร็จ: ' + err.message;
    } finally {
        btnSubmit.disabled = false;
        submitText.innerText = origText;
    }
}

// ==============================================================================
// IMAGE UPLOAD & PREVIEW
// ==============================================================================

async function handleProductImageUpload(inputElement) {
    if (!inputElement || !inputElement.files || !inputElement.files[0]) {
        return;
    }

    const file = inputElement.files[0];
    const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowedTypes.includes(file.type)) {
        FormErrors.flag(document.getElementById('p-image'), 'ไฟล์นี้ไม่ใช่รูปภาพที่รองรับ กรุณาเลือกไฟล์ JPG, PNG, WebP หรือ GIF');
        inputElement.value = '';
        return;
    }

    if (file.size > 10 * 1024 * 1024) {
        FormErrors.flag(document.getElementById('p-image'), 'ไฟล์ใหญ่เกิน 10 MB กรุณาย่อขนาดรูปหรือเลือกรูปอื่น');
        inputElement.value = '';
        return;
    }

    const uploadText = document.getElementById('btn-upload-text');
    const statusMsg = document.getElementById('p-upload-status');
    const prevText = uploadText ? uploadText.innerText : 'อัปโหลดรูป';

    try {
        if (uploadText) uploadText.innerText = 'กำลังอัปโหลด...';
        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.style.background = 'var(--color-info-soft)';
            statusMsg.style.color = 'var(--color-info)';
            statusMsg.innerHTML = `⏳ กำลังอัปโหลดไฟล์ <strong>${TJFormat.esc(file.name)}</strong> เข้าสู่ระบบ...`;
        }

        const formData = new FormData();
        formData.append('image', file);

        const res = await API.request('/products/upload', {
            method: 'POST',
            body: formData
        });

        if (res.success && res.imageUrl) {
            const imageUrl = res.imageUrl;
            document.getElementById('p-image').value = imageUrl;
            syncProductImagePreview(imageUrl, file.name);
            remindImageAlt();

            if (statusMsg) {
                statusMsg.style.background = 'var(--color-success-soft)';
                statusMsg.style.color = 'var(--color-success)';
                const nameEmpty = !document.getElementById('p-name').value.trim();
                statusMsg.innerHTML = `✅ <strong>อัปโหลดสำเร็จ!</strong> ${nameEmpty ? 'คุณสามารถคลิกปุ่ม <strong>"✨ ให้ AI วิเคราะห์จากรูปนี้"</strong> เพื่อให้ AI ช่วยกรอกข้อมูลสินค้าทั้งหมดได้ทันที' : 'รูปภาพพร้อมใช้งานและพร้อมแปลงเป็น 3D'}`;
            }

            if (window.showToast) {
                window.showToast('อัปโหลดรูปภาพสินค้าเรียบร้อยแล้ว', 'success');
            }

            // If 3D preview is active, update poster
            const glb = document.getElementById('p-3d').value.trim();
            if (glb) show3DPreview(glb, imageUrl);
        } else {
            throw new Error(res.message || 'ไม่สามารถอัปโหลดรูปภาพได้');
        }
    } catch (err) {
        console.error('Image Upload Error:', err);
        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.style.background = 'var(--color-error-soft)';
            statusMsg.style.color = 'var(--color-error)';
            statusMsg.innerHTML = `❌ อัปโหลดไม่สำเร็จ: ${TJFormat.esc(err.message)}`;
        }
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาดในการอัปโหลด: ${err.message}`, 'error');
    } finally {
        if (uploadText) uploadText.innerText = prevText;
        inputElement.value = '';
    }
}

function handleProductImageInputChanged() {
    const url = document.getElementById('p-image').value.trim();
    remindImageAlt();
    if (url) {
        syncProductImagePreview(url);
    } else {
        clearProductImage();
    }
}

// A new picture: the description that is already there may belong to the old one
function remindImageAlt() {
    const written = document.getElementById('p-image-alt').value.trim();
    document.getElementById('p-image-alt-check').textContent = written ? 'เปลี่ยนรูปแล้ว กรุณาตรวจว่าคำอธิบายรูปภาพยังตรงกับรูปใหม่' : '';
}

function syncProductImagePreview(url, customTitle = '') {
    FormErrors.recheck(document.getElementById('product-page-form'), 'product-error-summary');   // a picture was set by script
    const wrapper = document.getElementById('p-image-preview-wrapper');
    const img = document.getElementById('p-image-preview-img');
    const titleEl = document.getElementById('p-image-preview-title');
    if (!wrapper || !img) return;

    if (url) {
        img.src = url;
        img.onerror = () => {
            img.src = 'https://images.unsplash.com/photo-1513519245088-0e12902e5a38?w=200&auto=format&fit=crop&q=80';
        };
        if (titleEl) titleEl.innerText = customTitle || (url.startsWith('/uploads/') ? 'รูปภาพอัปโหลดจากเครื่อง' : 'รูปภาพสินค้า');
        wrapper.style.display = 'flex';
    } else {
        wrapper.style.display = 'none';
    }
}

function clearProductImage() {
    const input = document.getElementById('p-image');
    const fileInput = document.getElementById('p-image-file');
    const wrapper = document.getElementById('p-image-preview-wrapper');
    const statusMsg = document.getElementById('p-upload-status');

    if (input) input.value = '';
    if (fileInput) fileInput.value = '';
    if (wrapper) wrapper.style.display = 'none';
    if (statusMsg) statusMsg.style.display = 'none';
}

// ==============================================================================
// TRELLIS.2 3D GENERATOR & LIVE PREVIEW
// ==============================================================================

async function aiGenerate3DModelTrellis() {
    const imageUrl = document.getElementById('p-image').value.trim();
    if (!imageUrl) {
        FormErrors.flag(document.getElementById('p-image'), 'กรุณาเลือกรูปหรือวางลิงก์รูปภาพสินค้าก่อน แล้วจึงสร้างโมเดล 3 มิติ', null, v => v.trim() ? '' : 'กรุณาเลือกรูปหรือวางลิงก์รูปภาพสินค้า');
        return;
    }

    const prodName = document.getElementById('p-name').value.trim() || 'ชิ้นงานหัตถศิลป์';
    const catSelect = document.getElementById('p-category');
    const catName = catSelect.options[catSelect.selectedIndex]?.text || '';
    const btn = document.getElementById('btn-trellis-generate');
    const statusMsg = document.getElementById('trellis-status-msg');

    const originalBtnHtml = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span style="display:inline-block; animation:spin 1s linear infinite;">⏳</span> กำลังประมวลผล 3D...`;

    if (statusMsg) {
        statusMsg.style.display = 'block';
        statusMsg.style.background = 'var(--color-info-soft)';
        statusMsg.style.color = 'var(--color-info)';
        statusMsg.innerHTML = `⚙️ กำลังสร้างโมเดล 3 มิติจากรูป...`;
    }

    if (window.showToast) window.showToast('กำลังสร้างโมเดล 3 มิติจากรูป...', 'info');

    try {
        const res = await API.post('/ai/generate-3d', {
            imageUrl,
            prompt: prodName,
            artisanName: currentSellerStore ? currentSellerStore.store_name : '',
            craftCategory: catName
        });

        if (res.success && res.data && res.data.modelUrl) {
            const modelUrl = res.data.modelUrl;
            document.getElementById('p-3d').value = modelUrl;

            if (statusMsg) {
                statusMsg.style.background = 'var(--color-success-soft)';
                statusMsg.style.color = 'var(--color-success)';
                statusMsg.innerHTML = `✅ <strong>สร้างโมเดลสำเร็จ!</strong> ผลิตไฟล์ GLB พร้อมพื้นผิว (Texture & PBR) เรียบร้อยแล้ว`;
            }

            // Render live preview on page
            show3DPreview(modelUrl, imageUrl);

            if (window.showToast) {
                window.showToast('สร้างโมเดล 3 มิติสำเร็จแล้ว! หมุนดูรอบทิศทางได้ทันที', 'success');
            }
        } else {
            throw new Error(res.message || 'ไม่สามารถสร้างโมเดลได้');
        }
    } catch (err) {
        console.error('TRELLIS.2 Error:', err);
        if (statusMsg) {
            statusMsg.style.background = 'var(--color-error-soft)';
            statusMsg.style.color = 'var(--color-error)';
            statusMsg.innerHTML = `❌ ขออภัย ไม่สามารถสร้างโมเดลได้: ${TJFormat.esc(err.message)}`;
        }
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error');
    } finally {
        btn.disabled = false;
        btn.innerHTML = originalBtnHtml;
    }
}

function update3DPreviewFromInput() {
    const url = document.getElementById('p-3d').value.trim();
    const poster = document.getElementById('p-image').value.trim();
    if (url && (url.endsWith('.glb') || url.endsWith('.gltf') || url.includes('modelviewer.dev'))) {
        show3DPreview(url, poster);
    } else if (!url) {
        hide3DPreview();
    }
}

function show3DPreview(glbUrl, posterUrl = '') {
    const container = document.getElementById('page-3d-preview-container');
    const wrapper = document.getElementById('page-model-viewer-wrapper');
    if (!container || !wrapper) return;

    container.style.display = 'block';
    wrapper.innerHTML = `
        <model-viewer loading="lazy"
            src="${glbUrl}"
            ${posterUrl ? `poster="${posterUrl}"` : ''}
            alt="พรีวิวโมเดล 3 มิติ"
            auto-rotate
            camera-controls
            shadow-intensity="1"
            style="width:100%; height:100%; min-height:260px; background:var(--color-surface-alt);">
        </model-viewer>
    `;
}

function hide3DPreview() {
    const container = document.getElementById('page-3d-preview-container');
    const wrapper = document.getElementById('page-model-viewer-wrapper');
    const statusMsg = document.getElementById('trellis-status-msg');
    if (container) container.style.display = 'none';
    if (wrapper) wrapper.innerHTML = '';
    if (statusMsg) statusMsg.style.display = 'none';
}

// ==============================================================================
// GEMINI FLASH STORYTELLING
// ==============================================================================

async function aiGenerateProductStory() {
    const prodName = document.getElementById('p-name').value.trim();
    if (!prodName) {
        FormErrors.flag(document.getElementById('p-name'), 'กรุณากรอกชื่อสินค้าก่อน แล้วจึงให้ AI ช่วยเขียนเรื่องราว', null, v => v.trim() ? '' : 'กรุณากรอกชื่อสินค้า');
        return;
    }

    const catSelect = document.getElementById('p-category');
    const catName = catSelect.options[catSelect.selectedIndex]?.text || '';
    const currentNotes = document.getElementById('p-story').value.trim();

    if (window.showToast) window.showToast('น้องใจดีกำลังเขียนเรื่องราวชิ้นงาน...', 'info');

    try {
        const res = await API.post('/ai/generate-story', {
            artisanName: currentSellerStore ? currentSellerStore.store_name : 'ช่างฝีมือ',
            disabilityType: currentSellerStore ? currentSellerStore.disability_type : 'ช่างฝีมือ',
            craftName: `${prodName} (${catName})`,
            rawNotes: currentNotes || `ผลิตด้วยมือทุกขั้นตอน ประณีต แข็งแรง ทนทาน`,
            goalTitle: currentSellerStore ? currentSellerStore.support_goal_title : 'สนับสนุนอาชีพ'
        });

        if (res.success && res.data) {
            const d = res.data;
            document.getElementById('p-story').value = `${d.quote ? d.quote + ' ' : ''}${d.story_paragraph_1 || ''}`.trim();
            if (d.story_paragraph_2 && !document.getElementById('p-desc').value) {
                document.getElementById('p-desc').value = d.story_paragraph_2;
            }
            if (window.showToast) window.showToast('สร้างเรื่องราวสินค้าด้วยน้องใจดีเรียบร้อยแล้ว', 'success');
        }
    } catch (err) {
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error');
    }
}

// ==============================================================================
// GEMINI MAGIC AUTOFILL & VOICE ASSISTANT
// ==============================================================================

let speechRecognitionInstance = null;
let isRecordingVoice = false;

async function triggerMagicAutofill(fromImageOnly = false) {
    const imageUrl = document.getElementById('p-image').value.trim();
    const promptInput = document.getElementById('ai-quick-prompt');
    const promptText = promptInput ? promptInput.value.trim() : '';

    if (!imageUrl && !promptText) {
        // Message under the AI row (inside the dark AI card)
        if (promptInput) FormErrors.flag(promptInput, 'กรุณาเลือกรูปสินค้า หรือพิมพ์/กดไมค์บอกลักษณะสินค้าสั้นๆ ก่อน', promptInput.closest('.ai-magic-card'), v => v.trim() || document.getElementById('p-image').value.trim() ? '' : 'กรุณาพิมพ์หรือพูดบอกลักษณะสินค้าสั้นๆ');
        return;
    }

    const btn = document.getElementById('btn-magic-autofill');
    const btnText = document.getElementById('btn-magic-autofill-text');
    const statusMsg = document.getElementById('ai-autofill-status');
    const originalText = btnText ? btnText.innerText : 'ให้ AI ช่วยกรอกข้อมูลสินค้า';

    try {
        if (btn) btn.disabled = true;
        if (btnText) btnText.innerText = 'กำลังวิเคราะห์ด้วยน้องใจดี...';

        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.style.background = 'var(--color-info-soft)';
            statusMsg.style.color = 'var(--color-info)';
            statusMsg.style.border = '1px solid var(--color-divider)';
            statusMsg.innerHTML = `
                <div style="display:flex; align-items:center; gap:8px;">
                    <span style="display:inline-block; animation:spin 1s linear infinite;">⏳</span>
                    <span><strong>น้องใจดีกำลังทำงาน:</strong> สแกนและวิเคราะห์คุณลักษณะสินค้า คัดเลือกหมวดหมู่ แนะนำราคา และสร้างเรื่องราวประณีต...</span>
                </div>
            `;
        }

        if (window.showToast) window.showToast('น้องใจดีกำลังวิเคราะห์และจัดทำข้อมูลสินค้า...', 'info');

        const payload = {
            imageUrl: imageUrl || null,
            prompt: fromImageOnly ? (promptText ? `${promptText} (เน้นวิเคราะห์จากรูปภาพ)` : 'ช่วยวิเคราะห์จากรูปภาพนี้อย่างละเอียด') : promptText,
            sellerContext: currentSellerStore || {}
        };

        const res = await API.post('/ai/autofill-product', payload);

        if (res.success && res.data) {
            const d = res.data;

            // 1. Populate form fields
            const fieldsToHighlight = [];

            if (d.name) {
                const nameEl = document.getElementById('p-name');
                nameEl.value = d.name;
                fieldsToHighlight.push(nameEl);
            }

            if (d.category_id) {
                const catEl = document.getElementById('p-category');
                catEl.value = d.category_id;
                fieldsToHighlight.push(catEl);
            }

            if (d.price) {
                const priceEl = document.getElementById('p-price');
                priceEl.value = d.price;
                fieldsToHighlight.push(priceEl);
            }

            if (d.stock) {
                const stockEl = document.getElementById('p-stock');
                stockEl.value = d.stock;
                fieldsToHighlight.push(stockEl);
            }

            if (d.dimensions) {
                const dimEl = document.getElementById('p-dimensions');
                dimEl.value = d.dimensions;
                fieldsToHighlight.push(dimEl);
            }

            if (d.story) {
                const storyEl = document.getElementById('p-story');
                storyEl.value = d.story;
                fieldsToHighlight.push(storyEl);
            }

            if (d.description) {
                const descEl = document.getElementById('p-desc');
                descEl.value = d.description;
                fieldsToHighlight.push(descEl);
            }

            // 2. Trigger glow highlight animation on updated fields
            fieldsToHighlight.forEach(el => {
                el.classList.remove('ai-field-highlight');
                void el.offsetWidth; // force browser reflow
                el.classList.add('ai-field-highlight');
            });

            // 3. Update status message
            if (statusMsg) {
                statusMsg.style.display = 'block';
                statusMsg.style.background = 'var(--color-success-soft)';
                statusMsg.style.color = 'var(--color-success)';
                statusMsg.style.border = '1px solid var(--color-divider)';
                statusMsg.innerHTML = `
                    <div style="display:flex; flex-direction:column; gap:4px;">
                        <div style="font-weight:700; display:flex; align-items:center; gap:6px;">
                            <span>✅ AI ช่วยกรอกข้อมูลให้ครบทุกช่องแล้ว!</span>
                            <span style="font-weight:normal; font-size: 1rem; background:var(--color-success-soft); padding:1px 8px; border-radius:9999px;">${TJFormat.esc(d.category_name) || 'วิเคราะห์สำเร็จ'}</span>
                        </div>
                        <div style="font-size: 1rem; color:var(--color-success);">
                            ชื่อสินค้า: "<strong>${TJFormat.esc(d.name)}</strong>" | ราคาแนะนำ: <strong>${TJFormat.number(d.price)} บาท</strong> | ขนาด: <strong>${TJFormat.esc(d.dimensions || 'ตามสัดส่วน')}</strong>
                        </div>
                    </div>
                `;
            }

            FormErrors.recheck(document.getElementById('product-page-form'), 'product-error-summary');   // AI filled fields
            if (window.showToast) {
                window.showToast('AI ช่วยจัดเตรียมข้อมูลสินค้าเรียบร้อยแล้ว!', 'success');
            }
        } else {
            throw new Error(res.message || 'ไม่สามารถประมวลผลข้อมูลได้');
        }
    } catch (err) {
        console.error('Magic Autofill Error:', err);
        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.style.background = 'var(--color-error-soft)';
            statusMsg.style.color = 'var(--color-error)';
            statusMsg.style.border = '1px solid var(--color-error)';
            statusMsg.innerHTML = `❌ เกิดข้อผิดพลาด: ${TJFormat.esc(err.message)}`;
        }
        if (window.showToast) window.showToast(`เกิดข้อผิดพลาด: ${err.message}`, 'error');
    } finally {
        if (btn) btn.disabled = false;
        if (btnText) btnText.innerText = originalText;
    }
}

// ==============================================================================
// VOICE INPUT (SPEECH-TO-TEXT WITH WEB SPEECH API)
// ==============================================================================

function toggleVoiceInputForAI() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        window.showToast?.('เบราว์เซอร์นี้ไม่รองรับการพูดสั่งงาน กรุณาใช้ Google Chrome หรือ Microsoft Edge หรือพิมพ์แทน', 'warning');
        return;
    }

    const btn = document.getElementById('btn-voice-input');
    const promptInput = document.getElementById('ai-quick-prompt');
    const statusMsg = document.getElementById('ai-autofill-status');

    if (isRecordingVoice) {
        if (speechRecognitionInstance) {
            speechRecognitionInstance.stop();
        }
        return;
    }

    try {
        speechRecognitionInstance = new SpeechRecognition();
        speechRecognitionInstance.lang = 'th-TH';
        speechRecognitionInstance.continuous = false;
        speechRecognitionInstance.interimResults = true;

        speechRecognitionInstance.onstart = () => {
            isRecordingVoice = true;
            if (btn) {
                btn.classList.add('mic-recording');
                btn.title = 'กำลังฟังเสียง... (กดเพื่อหยุด)';
            }
            if (statusMsg) {
                statusMsg.style.display = 'block';
                statusMsg.style.background = 'var(--color-error-soft)';
                statusMsg.style.color = 'var(--color-error)';
                statusMsg.style.border = '1px solid var(--color-error)';
                statusMsg.innerHTML = `🎙️ <strong>กำลังฟังเสียงพูดภาษาไทย...</strong> พูดบอกรายละเอียดสินค้า เช่น <em>"กระเป๋าสะพายผักตบชวา ราคา 450 บาท"</em>`;
            }
        };

        speechRecognitionInstance.onresult = (event) => {
            let finalTranscript = '';
            for (let i = event.resultIndex; i < event.results.length; ++i) {
                if (event.results[i].isFinal) {
                    finalTranscript += event.results[i][0].transcript;
                }
            }

            if (finalTranscript && promptInput) {
                promptInput.value = (promptInput.value ? promptInput.value + ' ' : '') + finalTranscript;
                FormErrors.recheck(promptInput.closest('.ai-magic-card'));   // spoken text fixes the "say something first" message
            }
        };

        speechRecognitionInstance.onerror = (event) => {
            console.warn('Speech Recognition Error:', event.error);
            if (statusMsg) {
                statusMsg.style.display = 'block';
                statusMsg.style.background = 'var(--color-error-soft)';
                statusMsg.style.color = 'var(--color-error)';
                statusMsg.innerHTML = `⚠️ ระบบเสียง: ${event.error === 'no-speech' ? 'ไม่พบเสียงพูด กรุณาลองใหม่อีกครั้ง' : event.error}`;
            }
        };

        speechRecognitionInstance.onend = () => {
            isRecordingVoice = false;
            if (btn) {
                btn.classList.remove('mic-recording');
                btn.title = 'กดเพื่อพูดด้วยเสียงภาษาไทย';
            }
            if (promptInput && promptInput.value.trim() && statusMsg) {
                statusMsg.style.display = 'block';
                statusMsg.style.background = 'var(--color-info-soft)';
                statusMsg.style.color = 'var(--color-info)';
                statusMsg.style.border = '1px solid var(--color-divider)';
                statusMsg.innerHTML = `💬 ได้รับข้อความเสียง: "<strong>${promptInput.value.trim()}</strong>" - คลิกปุ่ม <strong>"ให้ AI ช่วยกรอกข้อมูลสินค้า"</strong> เพื่อให้ AI เริ่มประมวลผลได้ทันทีครับ!`;
            }
        };

        speechRecognitionInstance.start();
    } catch (err) {
        console.error('Speech Init Error:', err);
        window.showToast?.('เปิดไมโครโฟนไม่ได้: ' + err.message + ' (พิมพ์แทนได้)', 'error');
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProductAddPage);
} else {
    initProductAddPage();
}

