// "การแจ้งเตือน" settings (table notification_preferences), used on profile.html and the seller dashboard.
// Fills every element with [data-notification-prefs]. Each change is saved at once and the result is read out.
(function () {
    const CATEGORIES = [
        ['orders', 'คำสั่งซื้อและการสนับสนุน', 'คำสั่งซื้อใหม่ สถานะการจัดส่ง และทิปที่ได้รับ'],
        ['messages', 'ข้อความแชต', 'เมื่อมีคนส่งข้อความถึงคุณ'],
        ['stores', 'ร้านที่ติดตาม', 'ประกาศและสินค้าใหม่จากร้านที่คุณติดตาม'],
        ['reviews', 'รีวิวและคำถาม', 'รีวิวใหม่ คำถามใต้สินค้า และคำตอบ']
    ];

    function render(box, prefs, pushReady) {
        const id = box.id || 'notif-prefs';
        box.innerHTML = `
            ${pushReady ? `
            <div class="notif-push-device">
                <p class="notif-pref-hint" id="${id}-push-hint">แจ้งเตือนบนเครื่องนี้ แม้ปิดหน้าเว็บอยู่ (ตอนนี้ใช้กับเรื่องคำสั่งซื้อ) ต้องกดอนุญาตในเบราว์เซอร์</p>
                <button type="button" class="btn btn-outline-dark notif-push-btn" data-push-toggle aria-describedby="${id}-push-hint">เปิดแจ้งเตือนบนเครื่องนี้</button>
                <p class="notif-pref-note" data-push-help hidden></p>
            </div>` : ''}
            ${CATEGORIES.map(([key, label, hint]) => `
                <fieldset class="notif-pref-group">
                    <legend>${label}</legend>
                    <p class="notif-pref-hint">${hint}</p>
                    <div class="notif-pref-options">
                        <label><input type="checkbox" data-pref="${key}" data-channel="in_app"${prefs[key].in_app ? ' checked' : ''}> แจ้งในเว็บ (กระดิ่ง)</label>
                        ${key === 'orders' ? `<label${pushReady ? '' : ' hidden'}><input type="checkbox" data-pref="${key}" data-channel="push"${prefs[key].push ? ' checked' : ''}> แจ้งบนเครื่องนี้ (push)</label>` : ''}
                    </div>
                </fieldset>`).join('')}
            <p class="notif-pref-note">การแจ้งเตือนเรื่องบัญชีและความปลอดภัย เช่น ผลการตรวจร้าน หรือการตั้งรหัสผ่านใหม่ จะส่งถึงคุณเสมอ ปิดไม่ได้</p>
            <p id="${id}-status" class="notif-pref-status" role="status" aria-live="polite"></p>`;
        box.addEventListener('change', async event => {
            const input = event.target.closest('input[data-pref]');
            if (!input) return;
            const category = input.dataset.pref;
            const boxes = box.querySelectorAll(`input[data-pref="${category}"]`);
            const body = { category };
            boxes.forEach(b => { body[b.dataset.channel] = b.checked; });
            const status = document.getElementById(`${id}-status`);
            const name = CATEGORIES.find(c => c[0] === category)[1];
            boxes.forEach(b => { b.disabled = true; });
            try {
                await API.put('/notifications/preferences', body);
                status.textContent = `บันทึกแล้ว: ${name} ${input.checked ? 'เปิด' : 'ปิด'}${input.dataset.channel === 'push' ? 'การแจ้งบนเครื่องนี้' : 'การแจ้งในเว็บ'}`;
            } catch (err) {
                input.checked = !input.checked;
                status.textContent = `บันทึกไม่สำเร็จ: ${err.message}`;
            } finally {
                boxes.forEach(b => { b.disabled = false; });
                input.focus();
            }
        });
    }

    // ---------- Push on this device (push_subscriptions). Permission is asked only after a press ----------
    let pushKey = '';
    const keyBytes = key => {
        const raw = atob((key + '='.repeat((4 - key.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/'));
        return Uint8Array.from(raw, ch => ch.charCodeAt(0));
    };
    const deniedHelp = 'เบราว์เซอร์บล็อกการแจ้งเตือนของเว็บนี้ไว้ ถ้าต้องการเปิด ให้กดรูปแม่กุญแจข้างช่องที่อยู่เว็บ เลือก "การแจ้งเตือน" แล้วเปลี่ยนเป็น "อนุญาต" จากนั้นกดปุ่มนี้อีกครั้ง';

    async function currentSubscription() {
        const reg = await navigator.serviceWorker.getRegistration('/');
        return reg ? reg.pushManager.getSubscription() : null;
    }

    function showPushState(on, help = '') {
        document.querySelectorAll('[data-push-toggle]').forEach(button => {
            button.textContent = on ? 'ปิดแจ้งเตือนบนเครื่องนี้' : 'เปิดแจ้งเตือนบนเครื่องนี้';
            button.dataset.on = on ? '1' : '';
        });
        document.querySelectorAll('[data-push-help]').forEach(p => { p.textContent = help; p.hidden = !help; });
    }

    async function togglePush(button, status) {
        button.disabled = true;
        try {
            if (button.dataset.on) {
                const sub = await currentSubscription();
                if (sub) {
                    await API.delete('/notifications/push/subscribe', { endpoint: sub.endpoint });
                    await sub.unsubscribe();
                }
                showPushState(false);
                status.textContent = 'ปิดแจ้งเตือนบนเครื่องนี้แล้ว';
                return;
            }
            const permission = await Notification.requestPermission();
            if (permission !== 'granted') {
                showPushState(false, permission === 'denied' ? deniedHelp : 'ยังไม่ได้อนุญาต กดปุ่มอีกครั้งแล้วเลือก "อนุญาต"');
                status.textContent = 'ยังไม่ได้เปิดแจ้งเตือนบนเครื่องนี้';
                return;
            }
            status.textContent = 'กำลังเปิดแจ้งเตือนบนเครื่องนี้ อาจใช้เวลาสักครู่';
            const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
            await navigator.serviceWorker.ready;
            const sub = (await reg.pushManager.getSubscription()) || await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(pushKey) });
            const json = sub.toJSON();
            await API.post('/notifications/push/subscribe', { endpoint: json.endpoint, keys: json.keys });
            showPushState(true);
            status.textContent = 'เปิดแจ้งเตือนบนเครื่องนี้แล้ว';
        } catch (err) {
            status.textContent = `เปิดแจ้งเตือนไม่สำเร็จ: ${err.message}`;
        } finally {
            button.disabled = false;
            button.focus();
        }
    }

    async function init() {
        const boxes = document.querySelectorAll('[data-notification-prefs]');
        if (!boxes.length || typeof API === 'undefined' || !API.getToken?.()) return;
        let prefs;
        try {
            prefs = (await API.get('/notifications/preferences')).data;
        } catch (err) {
            boxes.forEach(box => { box.textContent = `โหลดการตั้งค่าการแจ้งเตือนไม่สำเร็จ: ${err.message}`; });
            return;
        }
        // The push column shows only when this browser can receive push and the server has its key (push_subscriptions)
        let pushReady = false;
        if ('serviceWorker' in navigator && 'PushManager' in window) {
            try {
                const key = (await API.get('/notifications/push/key')).data || {};
                pushKey = key.enabled && key.publicKey ? key.publicKey : '';
                pushReady = Boolean(pushKey);
            } catch (err) { pushReady = false; }
        }
        boxes.forEach(box => {
            render(box, prefs, pushReady);
            box.querySelector('[data-push-toggle]')?.addEventListener('click', event => togglePush(event.currentTarget, document.getElementById(`${box.id || 'notif-prefs'}-status`)));
        });
        if (pushReady) {
            const sub = await currentSubscription().catch(() => null);
            showPushState(Boolean(sub && Notification.permission === 'granted'), Notification.permission === 'denied' ? deniedHelp : '');
        }
    }

    document.addEventListener('DOMContentLoaded', init);
})();
