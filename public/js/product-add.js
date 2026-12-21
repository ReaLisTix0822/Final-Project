// ==============================================================================
// PRODUCT ADD & EDIT CONTROLLER (STANDALONE PAGE)
// Handles creation, edit, 3D model from a picture, image upload & Gemini Story
// ==============================================================================

let currentSellerStore = null;
let isEditMode = false;
let currentEditId = null;

function setEditorStatus(id, message, kind = 'info') {
    const status = document.getElementById(id);
    status.dataset.kind = kind;
    status.textContent = message;
}

const productErrors = {
    'p-name': 'กรุณากรอกชื่อสินค้า',
    'p-category': 'กรุณาเลือกหมวดหมู่สินค้า',
    'p-price': 'กรุณากรอกราคาตั้งแต่ 1 บาท โดยเพิ่มทีละ 0.50 บาท เช่น 49 หรือ 49.50',
    'p-stock': 'กรุณากรอกจำนวนสินค้าเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป',
    'p-image': 'กรุณาเลือกรูปจากเครื่องหรือกรอกลิงก์รูปภาพ'
};

// Optional fields with their own rules (same as the server): an empty value is fine
const productChecks = {
    'p-tags': checkTags,
    'p-image-alt': v => v.trim().length > 255 ? 'คำอธิบายรูปต้องไม่เกิน 255 ตัวอักษร' : ''
};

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

function validateProductField(field) {
    const check = productChecks[field.id];
    const message = check ? check(field.value) : field.validity.valid && field.value.trim() ? '' : productErrors[field.id];
    const valid = !message;
    const errorId = field.id + '-error';
    let error = document.getElementById(errorId);
    if (error && !valid) error.textContent = message;
    if (!valid && !error) {
        error = document.createElement('p');
        error.className = 'field-error';
        error.id = errorId;
        error.textContent = message;
        field.closest('.form-group').append(error);
        field.setAttribute('aria-invalid', 'true');
        field.setAttribute('aria-describedby', (errorId + ' ' + (field.getAttribute('aria-describedby') || '')).trim());
    } else if (valid && error) {
        error.remove();
        field.removeAttribute('aria-invalid');
        const hint = field.getAttribute('aria-describedby').replace(errorId, '').trim();
        if (hint) field.setAttribute('aria-describedby', hint);
        else field.removeAttribute('aria-describedby');
    }
    return valid;
}

function focusProductField(id) {
    const field = document.getElementById(id);
    validateProductField(field);
    field.focus();
}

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

    const assistant = document.getElementById('chatbot-trigger-btn');
    if (assistant) document.querySelector('.page-header-card').append(assistant);
    const form = document.getElementById('product-page-form');
    form.noValidate = true;
    form.inert = true;
    form.addEventListener('input', event => {
        if (event.target.getAttribute('aria-invalid') === 'true') validateProductField(event.target);
    });
    form.addEventListener('focusin', event => {
        const field = event.target;
        if (!field.matches('input, textarea, select, button')) return;
        requestAnimationFrame(() => {
            const rect = field.getBoundingClientRect();
            if (document.activeElement === field && (rect.top < 0 || rect.bottom > window.innerHeight)) {
                field.scrollIntoView({ block: 'center', behavior: 'instant' });
            }
        });
    });
    document.getElementById('model-controls').addEventListener('click', changeModelView);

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
        document.title = 'แก้ไขสินค้า #' + productId + ' | ตลาดใจ';
        document.getElementById('page-title').innerText = 'แก้ไขข้อมูลสินค้าและโมเดล 3 มิติ';
        document.getElementById('page-subtitle').innerText = 'อัปเดตรายละเอียด ราคา สต็อก เรื่องราว และไฟล์โมเดล 3 มิติของชิ้นงาน';
        document.getElementById('breadcrumb-current-action').innerText = 'แก้ไขสินค้า #' + productId;
        document.getElementById('btn-submit-text').innerText = 'บันทึกการแก้ไขสินค้า';
        document.getElementById('edit-product-id').value = productId;
        await loadExistingProduct(productId);
        return;
    }
    form.inert = false;
}

async function loadExistingProduct(productId) {
    const form = document.getElementById('product-page-form');
    const retry = document.getElementById('product-load-retry');
    if (retry.getAttribute('aria-disabled') === 'true') return;
    retry.setAttribute('aria-disabled', 'true');
    setEditorStatus('product-load-status', 'กำลังโหลดข้อมูลสินค้า…');
    try {
        const res = await API.get(`/products/${encodeURIComponent(productId)}`);
        if (!res.success || !res.data) throw new Error(res.message || 'ไม่พบข้อมูลสินค้านี้');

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
        form.inert = false;
        setEditorStatus('product-load-status', '');
        if (document.activeElement === retry) document.getElementById('p-name').focus();
        retry.hidden = true;
    } catch (err) {
        setEditorStatus('product-load-status', 'โหลดสินค้าไม่สำเร็จ ' + err.message + ' กรุณาลองอีกครั้ง', 'error');
        retry.hidden = false;
        retry.onclick = () => loadExistingProduct(productId);
    } finally {
        retry.removeAttribute('aria-disabled');
    }
}

// ==============================================================================
// FORM SUBMISSION (CREATE OR UPDATE)
// ==============================================================================

async function handleProductFormSubmit(e) {
    e.preventDefault();

    const btnSubmit = document.getElementById('btn-submit-product');
    if (btnSubmit.getAttribute('aria-disabled') === 'true') return;
    if (document.getElementById('p-image-file').disabled) {
        setEditorStatus('save-status-indicator', 'กรุณารอให้อัปโหลดรูปภาพเสร็จก่อนบันทึก', 'error');
        return;
    }
    const invalid = [...e.currentTarget.querySelectorAll('[required], #p-tags, #p-image-alt')].filter(field => !validateProductField(field));
    if (invalid.length) {
        setEditorStatus('save-status-indicator', 'ยังไม่ได้บันทึก กรุณาแก้ไขช่องที่ระบุ', 'error');
        invalid[0].focus();
        return;
    }
    btnSubmit.setAttribute('aria-disabled', 'true');
    setEditorStatus('save-status-indicator', 'กำลังบันทึกข้อมูลสินค้า…');

    const payload = {
        name: document.getElementById('p-name').value.trim(),
        category_id: parseInt(document.getElementById('p-category').value, 10),
        price: parseFloat(document.getElementById('p-price').value),
        stock: document.getElementById('p-stock').valueAsNumber,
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

        if (!res.success) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        setEditorStatus('save-status-indicator', isEditMode ? 'บันทึกการแก้ไขแล้ว' : 'เพิ่มสินค้าแล้ว', 'success');
        sessionStorage.setItem('seller-product-saved', isEditMode ? 'edit' : 'add');
        setTimeout(() => {
            window.location.href = '/seller-dashboard.html?tab=products';
        }, 1500);
    } catch (err) {
        setEditorStatus('save-status-indicator', 'บันทึกไม่สำเร็จ ' + err.message, 'error');
        btnSubmit.removeAttribute('aria-disabled');
        document.getElementById('save-status-indicator').focus();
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
    if (!allowedTypes.includes(file.type) || file.size > 10 * 1024 * 1024) {
        setEditorStatus('p-upload-status', 'อัปโหลดไม่ได้ กรุณาเลือกไฟล์ JPG, PNG, WebP หรือ GIF ขนาดไม่เกิน 10 MB', 'error');
        inputElement.value = '';
        return;
    }

    const uploadButton = document.getElementById('btn-upload-image');
    const imageInput = document.getElementById('p-image');
    inputElement.disabled = true;
    document.getElementById('btn-clear-image').disabled = true;
    uploadButton.setAttribute('aria-disabled', 'true');
    imageInput.readOnly = true;
    setEditorStatus('p-upload-status', 'กำลังอัปโหลด ' + file.name);

    try {
        const formData = new FormData();
        formData.append('image', file);

        const res = await API.request('/products/upload', {
            method: 'POST',
            body: formData
        });

        if (!res.success || !res.imageUrl) throw new Error(res.message || 'กรุณาเลือกไฟล์ใหม่');
        imageInput.value = res.imageUrl;
        validateProductField(imageInput);
        setEditorStatus('p-upload-status', 'อัปโหลด ' + file.name + ' สำเร็จแล้ว ระบบเติมลิงก์ให้แล้ว', 'success');
        syncProductImagePreview(res.imageUrl, file.name);
        remindImageAlt();
    } catch (err) {
        setEditorStatus('p-upload-status', 'อัปโหลดไม่สำเร็จ ' + err.message, 'error');
    } finally {
        inputElement.disabled = false;
        document.getElementById('btn-clear-image').disabled = false;
        uploadButton.removeAttribute('aria-disabled');
        imageInput.readOnly = false;
        inputElement.value = '';
    }
}

function handleProductImageInputChanged() {
    const url = document.getElementById('p-image').value.trim();
    setEditorStatus('p-upload-status', '');
    remindImageAlt();
    syncProductImagePreview(url);
}

// A new picture: the description that is already there may belong to the old one
function remindImageAlt() {
    const written = document.getElementById('p-image-alt').value.trim();
    document.getElementById('p-image-alt-check').textContent = written ? 'เปลี่ยนรูปแล้ว กรุณาตรวจว่าคำอธิบายรูปภาพยังตรงกับรูปใหม่' : '';
}

function syncProductImagePreview(url, customTitle = '') {
    const wrapper = document.getElementById('p-image-preview-wrapper');
    const img = document.getElementById('p-image-preview-img');
    const viewer = document.querySelector('#page-model-viewer-wrapper model-viewer');
    if (viewer) viewer.poster = url || null;
    setEditorStatus('image-ai-status', '');
    wrapper.hidden = !url;
    if (!url) {
        img.removeAttribute('src');
        return;
    }
    img.alt = 'ตัวอย่างรูปภาพสินค้า ' + document.getElementById('p-name').value.trim();
    img.hidden = false;
    img.onerror = () => {
        if (wrapper.hidden) return;
        img.hidden = true;
        setEditorStatus('p-upload-status', 'แสดงรูปภาพไม่ได้ กรุณาตรวจสอบลิงก์หรือเลือกรูปใหม่', 'error');
    };
    img.src = url;
    document.getElementById('p-image-preview-title').textContent = customTitle || 'รูปภาพหลักของสินค้า';
}

function clearProductImage() {
    const input = document.getElementById('p-image');
    input.value = '';
    syncProductImagePreview('');
    document.getElementById('btn-upload-image').focus();
    setEditorStatus('p-upload-status', 'ลบรูปภาพออกจากแบบฟอร์มแล้ว');
}

// ==============================================================================
// TRELLIS.2 3D GENERATOR & LIVE PREVIEW
// ==============================================================================

async function aiGenerate3DModelTrellis() {
    const imageUrl = document.getElementById('p-image').value.trim();
    if (!imageUrl) {
        focusProductField('p-image');
        return;
    }

    const prodName = document.getElementById('p-name').value.trim() || 'ชิ้นงานหัตถศิลป์';
    const catSelect = document.getElementById('p-category');
    const catName = catSelect.options[catSelect.selectedIndex]?.text || '';
    const btn = document.getElementById('btn-trellis-generate');
    if (btn.getAttribute('aria-disabled') === 'true') return;
    btn.setAttribute('aria-disabled', 'true');
    setEditorStatus('trellis-status-msg', 'กำลังสร้างโมเดล 3 มิติจากรูปภาพ…');
    const model = document.getElementById('p-3d');
    const originalModel = model.value;
    try {
        const res = await API.post('/ai/generate-3d', {
            imageUrl,
            prompt: prodName,
            artisanName: currentSellerStore ? currentSellerStore.store_name : '',
            craftCategory: catName
        });

        if (!res.success || !res.data?.modelUrl) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        if (model.value !== originalModel || document.getElementById('p-image').value.trim() !== imageUrl) {
            setEditorStatus('trellis-status-msg', 'รูปภาพหรือลิงก์เปลี่ยนไประหว่างสร้างโมเดล จึงเก็บข้อมูลล่าสุดไว้');
            return;
        }
        model.value = res.data.modelUrl;
        setEditorStatus('trellis-status-msg', 'สร้างโมเดลและเติมลิงก์ให้แล้ว', 'success');
        show3DPreview(model.value, imageUrl);
    } catch (err) {
        setEditorStatus('trellis-status-msg', 'สร้างโมเดลไม่สำเร็จ ' + err.message, 'error');
    } finally {
        btn.removeAttribute('aria-disabled');
    }
}

function update3DPreviewFromInput() {
    const url = document.getElementById('p-3d').value.trim();
    setEditorStatus('trellis-status-msg', '');
    show3DPreview(url, document.getElementById('p-image').value.trim());
}

function show3DPreview(glbUrl, posterUrl = '') {
    const container = document.getElementById('page-3d-preview-container');
    const wrapper = document.getElementById('page-model-viewer-wrapper');
    const controls = document.getElementById('model-controls');
    controls.hidden = true;
    wrapper.replaceChildren();
    container.hidden = true;
    setEditorStatus('model-preview-status', '');
    if (!glbUrl) return;
    if (!customElements.get('model-viewer')) {
        setEditorStatus('model-preview-status', 'เปิดตัวแสดงโมเดลไม่ได้ ยังสามารถกรอกลิงก์และบันทึกสินค้าได้', 'error');
        return;
    }

    container.hidden = false;
    const viewer = document.createElement('model-viewer');
    viewer.setAttribute('alt', 'โมเดล 3 มิติ ' + document.getElementById('p-name').value.trim());
    viewer.setAttribute('camera-controls', '');
    viewer.setAttribute('interaction-prompt', 'none');
    viewer.setAttribute('shadow-intensity', '1');
    if (posterUrl) viewer.poster = posterUrl;
    viewer.src = glbUrl;
    viewer.addEventListener('load', () => {
        if (!viewer.isConnected) return;
        controls.hidden = false;
        setEditorStatus('model-preview-status', 'โหลดโมเดลแล้ว ใช้ปุ่มใต้ภาพเพื่อหมุนและปรับขนาดได้');
    });
    viewer.addEventListener('error', () => {
        if (!viewer.isConnected) return;
        container.hidden = true;
        setEditorStatus('model-preview-status', 'แสดงโมเดลไม่ได้ โปรดตรวจสอบลิงก์ไฟล์ .glb หรือ .gltf', 'error');
    });
    wrapper.append(viewer);
}

function changeModelView(event) {
    const viewer = document.querySelector('#page-model-viewer-wrapper model-viewer');
    const action = event.target.closest('button')?.dataset.view;
    if (!viewer || !action) return;
    if (action === 'reset') {
        viewer.cameraOrbit = 'auto auto auto';
        viewer.cameraTarget = 'auto auto auto';
        viewer.fieldOfView = 'auto';
    } else if (action === 'in' || action === 'out') {
        viewer.zoom(action === 'in' ? 2 : -2);
    } else {
        const { theta, phi, radius } = viewer.getCameraOrbit();
        const turn = action === 'left' ? -Math.PI / 6 : Math.PI / 6;
        viewer.cameraOrbit = (theta + turn) + 'rad ' + phi + 'rad ' + radius + 'm';
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.classList.contains('a11y-stop-motion')) {
        viewer.jumpCameraToGoal();
    }
}


// ==============================================================================
// GEMINI FLASH STORYTELLING
// ==============================================================================

async function aiGenerateProductStory() {
    const prodName = document.getElementById('p-name').value.trim();
    if (!prodName) {
        focusProductField('p-name');
        return;
    }

    const catSelect = document.getElementById('p-category');
    const catName = catSelect.options[catSelect.selectedIndex]?.text || '';
    const currentNotes = document.getElementById('p-story').value.trim();

    const btn = document.getElementById('btn-ai-story');
    if (btn.getAttribute('aria-disabled') === 'true') return;
    btn.setAttribute('aria-disabled', 'true');
    setEditorStatus('story-status', 'กำลังเขียนเรื่องราวจากข้อมูลสินค้า…');

    try {
        const res = await API.post('/ai/generate-story', {
            artisanName: currentSellerStore ? currentSellerStore.store_name : 'ช่างฝีมือ',
            disabilityType: currentSellerStore ? currentSellerStore.disability_type : 'ช่างฝีมือ',
            craftName: `${prodName} (${catName})`,
            rawNotes: currentNotes || `ผลิตด้วยมือทุกขั้นตอน ประณีต แข็งแรง ทนทาน`,
            goalTitle: currentSellerStore ? currentSellerStore.support_goal_title : 'สนับสนุนอาชีพ'
        });

        if (!res.success || !res.data?.story_paragraph_1) throw new Error(res.message || 'กรุณาลองใหม่อีกครั้ง');
        if (document.getElementById('p-story').value.trim() === currentNotes) {
            const d = res.data;
            document.getElementById('p-story').value = `${d.quote ? d.quote + ' ' : ''}${d.story_paragraph_1 || ''}`.trim();
            if (d.story_paragraph_2 && !document.getElementById('p-desc').value) {
                document.getElementById('p-desc').value = d.story_paragraph_2;
            }
            setEditorStatus('story-status', 'เขียนเรื่องราวแล้ว โปรดตรวจสอบข้อความก่อนบันทึก', 'success');
        } else {
            setEditorStatus('story-status', 'เก็บข้อความที่คุณเพิ่งแก้ไขไว้แล้ว');
        }
    } catch (err) {
        setEditorStatus('story-status', 'เขียนเรื่องราวไม่สำเร็จ ' + err.message, 'error');
    } finally {
        btn.removeAttribute('aria-disabled');
    }
}

// ==============================================================================
// GEMINI MAGIC AUTOFILL & VOICE ASSISTANT
// ==============================================================================

let speechRecognitionInstance = null;

async function triggerMagicAutofill(fromImageOnly = false) {
    const imageUrl = document.getElementById('p-image').value.trim();
    const promptInput = document.getElementById('ai-quick-prompt');
    const promptText = promptInput ? promptInput.value.trim() : '';

    const statusId = fromImageOnly ? 'image-ai-status' : 'ai-autofill-status';
    if (!imageUrl && !promptText) {
        setEditorStatus(statusId, 'กรุณาพิมพ์หรือพูดลักษณะสินค้า หรือเพิ่มรูปภาพเพื่อให้ AI ช่วยร่าง');
        promptInput.focus();
        return;
    }

    const buttons = document.querySelectorAll('#btn-magic-autofill, #btn-image-autofill');
    if (buttons[0].getAttribute('aria-disabled') === 'true') return;
    buttons.forEach(button => button.setAttribute('aria-disabled', 'true'));
    setEditorStatus(statusId, 'กำลังวิเคราะห์ข้อมูลสินค้า…');
    const fields = {name: 'p-name', category_id: 'p-category', price: 'p-price', stock: 'p-stock',
        dimensions: 'p-dimensions', story: 'p-story', description: 'p-desc'};
    const previous = {};
    for (const id of Object.values(fields)) previous[id] = document.getElementById(id).value;
    try {
        const payload = {
            imageUrl: imageUrl || null,
            prompt: fromImageOnly ? (promptText ? `${promptText} (เน้นวิเคราะห์จากรูปภาพ)` : 'ช่วยวิเคราะห์จากรูปภาพนี้อย่างละเอียด') : promptText,
            sellerContext: currentSellerStore || {}
        };

        const res = await API.post('/ai/autofill-product', payload);

        if (!res.success || !res.data) throw new Error(res.message || 'กรุณาลองอีกครั้ง');
        const changed = [];
        for (const [key, id] of Object.entries(fields)) {
            const field = document.getElementById(id);
            const value = res.data[key];
            // Preserve any field the seller changed while the assistant was working.
            if (value == null || value === '' || field.value !== previous[id]) continue;
            field.value = value;
            if (field.required) validateProductField(field);
            if (field.value !== previous[id]) {
                field.classList.add('ai-field-highlight');
                changed.push(field.labels[0].textContent.replace('*', '').trim());
            }
        }
        setEditorStatus(statusId, changed.length
            ? 'AI ปรับข้อมูลแล้ว ได้แก่ ' + changed.join(' · ') + ' โปรดตรวจสอบก่อนบันทึก'
            : 'ไม่มีการเปลี่ยนแปลงข้อมูลสินค้า', 'success');
    } catch (err) {
        setEditorStatus(statusId, 'AI ร่างข้อมูลไม่สำเร็จ ' + err.message, 'error');
    } finally {
        buttons.forEach(button => button.removeAttribute('aria-disabled'));
    }
}

// ==============================================================================
// VOICE INPUT (SPEECH-TO-TEXT WITH WEB SPEECH API)
// ==============================================================================

function toggleVoiceInputForAI() {
    const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognition) {
        setEditorStatus('voice-status', 'เบราว์เซอร์ไม่รองรับเสียง กรุณาพิมพ์ลักษณะสินค้าแทน', 'error');
        return;
    }

    const btn = document.getElementById('btn-voice-input');
    const promptInput = document.getElementById('ai-quick-prompt');
    if (speechRecognitionInstance) {
        speechRecognitionInstance.stop();
        return;
    }

    try {
        const recognition = new SpeechRecognition();
        speechRecognitionInstance = recognition;
        recognition.lang = 'th-TH';
        let result = '';
        let failed = false;
        recognition.onstart = () => {
            btn.setAttribute('aria-pressed', 'true');
            setEditorStatus('voice-status', 'กำลังฟังภาษาไทย กดปุ่มพูดภาษาไทยอีกครั้งเพื่อหยุด');
        };
        recognition.onresult = event => {
            for (let i = event.resultIndex; i < event.results.length; i++) {
                if (event.results[i].isFinal) result += event.results[i][0].transcript;
            }
        };
        recognition.onerror = event => {
            failed = true;
            const reason = event.error === 'not-allowed' ? 'ไม่ได้รับอนุญาตให้ใช้ไมโครโฟน' : 'รับเสียงไม่สำเร็จ';
            setEditorStatus('voice-status', reason + ' ลองอีกครั้งหรือพิมพ์ลักษณะสินค้าแทน', 'error');
        };
        recognition.onend = () => {
            speechRecognitionInstance = null;
            btn.setAttribute('aria-pressed', 'false');
            if (failed) return;
            if (result) {
                promptInput.value = (promptInput.value + ' ' + result).trim();
                setEditorStatus('voice-status', 'ได้รับข้อความ “' + result + '” ตรวจสอบข้อความก่อนให้ AI ช่วยกรอกข้อมูลสินค้า');
            } else {
                setEditorStatus('voice-status', 'ไม่พบเสียงพูด กรุณาลองอีกครั้งหรือพิมพ์ลักษณะสินค้าแทน');
            }
        };
        recognition.start();
    } catch (err) {
        speechRecognitionInstance = null;
        btn.setAttribute('aria-pressed', 'false');
        setEditorStatus('voice-status', 'เปิดไมโครโฟนไม่ได้ กรุณาพิมพ์ลักษณะสินค้าแทน', 'error');
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initProductAddPage);
} else {
    initProductAddPage();
}

