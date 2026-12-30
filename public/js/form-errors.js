// ==============================================================================
// ONE ERROR SYSTEM FOR EVERY FORM (WCAG 3.3.1 Error Identification / 3.3.3 Error Suggestion)
// - a message under the field: <p id="<field id>-error" class="field-error">, linked with aria-describedby
// - the field gets aria-invalid="true" (red border + ✕/⚠ in the message, not colour alone)
// - on submit: a summary box above the form lists every problem as a link to the field, and takes focus
// - what the person typed is never cleared on an error
// Used by login.js, product-add.js, profile.js, seller.js, admin.js and stores.js.
// ==============================================================================
const FormErrors = {
    set(field, message) {
        field.closest('details:not([open])')?.setAttribute('open', '');   // a folded section opens so the error is seen
        const box = this.box(field);
        if (box) box.textContent = message;
        field.setAttribute('aria-invalid', 'true');
    },
    clear(field) {
        const box = document.getElementById(`${field.id}-error`);
        if (box) box.textContent = '';
        field.removeAttribute('aria-invalid');
    },

    // The message box for a field: the one in the HTML, or one made at the end of the field's group
    box(field, anchor) {
        let box = document.getElementById(`${field.id}-error`);
        if (!box) {
            box = document.createElement('p');
            box.id = `${field.id}-error`;
            box.className = 'field-error';
            const place = anchor || field.closest('.form-group, .modern-form-group, .dash-form-group, .form-field') || field.parentElement;
            place.appendChild(box);
        }
        const described = (field.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
        if (!described.includes(box.id)) field.setAttribute('aria-describedby', [...described, box.id].join(' '));
        return box;
    },

    // errors: [{ field, label, message }] (field may be null for a message that belongs to no field)
    showSummary(summaryId, errors) {
        const summary = document.getElementById(summaryId);
        if (!summary) return;
        const esc = v => String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
        summary.innerHTML = `
            <h2><span aria-hidden="true">⚠</span> พบข้อผิดพลาด ${errors.length} รายการ</h2>
            <ul>${errors.map(err => err.field
                ? `<li><a href="#${err.field.id}" data-error-target="${err.field.id}">${esc(err.label)}: ${esc(err.message)}</a></li>`
                : `<li>${esc(err.message)}</li>`).join('')}</ul>`;
        summary.hidden = false;
        summary.focus();
        // The new box pushes the page down, and Safari's engine then corrects the scroll position over the one focus() chose
        // (a box taller than the screen starts at its heading, not at its last line)
        summary.scrollIntoView({ block: summary.offsetHeight > window.innerHeight * .7 ? 'start' : 'nearest' });
    },
    hideSummary(summaryId) {
        const summary = document.getElementById(summaryId);
        if (summary) { summary.hidden = true; summary.innerHTML = ''; }
    },

    // A message from the server that belongs to no field (the form keeps what was typed)
    showMessage(summaryId, message) {
        this.showSummary(summaryId, [{ field: null, message }]);
    },

    // rules: [{ field, label, check: value => '' | message }]. Shows or clears every message,
    // then the summary. Returns true when nothing is wrong. Fields fix themselves while typing.
    validate(summaryId, rules) {
        const errors = [];
        rules.forEach(rule => {
            if (!rule.field) return;
            rule.field._formErrorCheck = () => rule.check(rule.field.value || '', rule.field);
            const message = rule.field._formErrorCheck();
            if (message) { this.set(rule.field, message); errors.push({ field: rule.field, label: rule.label, message }); }
            else this.clear(rule.field);
        });
        if (errors.length) this.showSummary(summaryId, errors);
        else this.hideSummary(summaryId);
        return errors.length === 0;
    },

    // One message for one field, outside a submit (e.g. a wrong file type): shows it and moves focus there.
    // check decides when it goes away while typing (default: as soon as the field changes).
    flag(field, message, anchor, check = () => '') {
        this.box(field, anchor);
        field._formErrorCheck = () => check(field.value || '', field);
        this.set(field, message);
        field.focus();
    },

    // Change-password forms (profile and seller dashboard): same rules as PUT /api/auth/password
    checkPasswordChange(summaryId, current, next, confirm) {
        return this.validate(summaryId, [
            { field: current, label: 'รหัสผ่านปัจจุบัน', check: v => !v ? 'กรุณากรอกรหัสผ่านปัจจุบันเพื่อยืนยันว่าเป็นคุณ' : '' },
            { field: next, label: 'รหัสผ่านใหม่', check: v => !v ? 'กรุณากรอกรหัสผ่านใหม่ อย่างน้อย 8 ตัวอักษร' : v.length < 8 ? `รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร (ตอนนี้ ${v.length} ตัว)` : '' },
            { field: confirm, label: 'ยืนยันรหัสผ่านใหม่', check: v => !v ? 'กรุณากรอกรหัสผ่านใหม่อีกครั้ง' : v !== next.value ? 'ไม่ตรงกับรหัสผ่านใหม่ กรุณาพิมพ์ให้เหมือนกัน' : '' }
        ]);
    },
    // A server answer about the current password goes under that field; anything else above the form
    showPasswordServerError(summaryId, current, message) {
        if (/ปัจจุบัน/.test(message)) {
            this.set(current, message);
            this.showSummary(summaryId, [{ field: current, label: 'รหัสผ่านปัจจุบัน', message }]);
        } else this.showMessage(summaryId, `เปลี่ยนรหัสผ่านไม่สำเร็จ: ${message}`);
    },

    // After a script fills fields (AI autofill, an upload): check the marked fields again without moving focus
    recheck(scope = document, summaryId) {
        scope.querySelectorAll('[aria-invalid="true"]').forEach(field => {
            if (!field._formErrorCheck) return;
            const message = field._formErrorCheck();
            if (message) this.set(field, message); else this.clear(field);
        });
        if (summaryId && !scope.querySelector('[aria-invalid="true"]')) this.hideSummary(summaryId);
    }
};

// Summary links move focus to the field (file inputs are visually hidden: focus them all the same)
document.addEventListener('click', e => {
    const link = e.target.closest('[data-error-target]');
    if (!link) return;
    e.preventDefault();
    const field = document.getElementById(link.dataset.errorTarget);
    if (!field) return;
    field.closest('details:not([open])')?.setAttribute('open', '');
    field.scrollIntoView({ block: 'center' });
    field.focus();
});

// A field marked wrong is checked again while the person fixes it, so the message goes away by itself
['input', 'change'].forEach(type => document.addEventListener(type, e => {
    const field = e.target;
    if (!(field instanceof HTMLElement) || field.getAttribute('aria-invalid') !== 'true' || !field._formErrorCheck) return;
    const message = field._formErrorCheck();
    if (message) FormErrors.set(field, message); else FormErrors.clear(field);
}));

window.FormErrors = FormErrors;
