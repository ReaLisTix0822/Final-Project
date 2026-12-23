// ==============================================================================
// 3D MODEL REQUEST STATUS (seller edit page and admin page)
// renderStatus() draws the status line; while a model is being generated it shows a slowly turning cube,
// the real elapsed time and, only when Tripo reports it, the real percentage. Nothing is made up.
// The turning stops with the system "reduce motion" setting and the accessibility menu (main.css rules).
// Screen readers: the caller's aria-live box gets the status text only when the status changes.
// ==============================================================================
(function (root) {
    const TEXT = {
        pending: 'รอผู้ดูแล',
        generating: 'กำลังสร้างโมเดล 3 มิติ',
        ready: 'รอผู้ดูแลตรวจ',
        published: 'เผยแพร่แล้ว',
        rejected: 'ไม่ได้รับการอนุมัติ',
        failed: 'สร้างไม่สำเร็จ',
        cancelled: 'ยกเลิกแล้ว'
    };

    function formatElapsed(seconds) {
        const s = Math.max(0, Math.floor(Number(seconds) || 0));
        const min = Math.floor(s / 60);
        const sec = s % 60;
        if (!min) return `${sec} วินาที`;
        return sec ? `${min} นาที ${sec} วินาที` : `${min} นาที`;
    }

    function statusText(request) {
        if (!request) return '';
        const base = TEXT[request.status] || request.status;
        if ((request.status === 'rejected' || request.status === 'failed') && request.reject_reason) return `${base}: ${request.reject_reason}`;
        return base;
    }

    const CUBE = '<svg class="model3d-cube" viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true" focusable="false"><path d="M24 5 41 14.5v19L24 43 7 33.5v-19Z"/><path d="m7 14.5 17 9.5 17-9.5M24 24v19"/></svg>';

    // Draws the status into container (plain text nodes, so names and reasons can never become markup)
    function renderStatus(container, request) {
        if (!container) return;
        const current = container.querySelector('.model3d-status--generating');
        if (current && request && request.status === 'generating') return updateGenerating(current, request);
        container.replaceChildren();
        if (!request) return;
        const box = document.createElement('div');
        box.className = `model3d-status model3d-status--${request.status}`;
        if (request.status === 'generating') box.insertAdjacentHTML('afterbegin', CUBE);
        const body = document.createElement('div');
        body.className = 'model3d-status-body';
        const title = document.createElement('strong');
        title.className = 'model3d-status-text';
        title.textContent = statusText(request);
        body.append(title);
        if (request.status === 'generating') {
            const time = document.createElement('span');
            time.className = 'model3d-elapsed';
            time.dataset.elapsed = String(request.elapsed_seconds || 0);
            time.textContent = `เริ่มเมื่อ ${formatElapsed(request.elapsed_seconds)}ที่แล้ว`;
            body.append(time);
            const bar = progressRow(request);
            if (bar) body.append(bar);
        }
        box.append(body);
        container.append(box);
    }

    // The same request still generating: new text, time and percentage, but the cube is not redrawn
    function updateGenerating(box, request) {
        box.querySelector('.model3d-status-text').textContent = statusText(request);
        const time = box.querySelector('.model3d-elapsed');
        if (time && request.elapsed_seconds !== null && request.elapsed_seconds !== undefined) {
            time.dataset.elapsed = String(request.elapsed_seconds);
            time.textContent = `เริ่มเมื่อ ${formatElapsed(request.elapsed_seconds)}ที่แล้ว`;
        }
        const old = box.querySelector('.model3d-progress-row');
        const next = progressRow(request);
        if (old && next) old.replaceWith(next);
        else if (old) old.remove();
        else if (next) box.querySelector('.model3d-status-body').append(next);
    }

    // A progress bar only when Tripo sent a real percentage
    function progressRow(request) {
        if (request.progress === null || request.progress === undefined) return null;
        const value = Math.max(0, Math.min(100, Math.round(request.progress)));
        const bar = document.createElement('div');
        bar.className = 'model3d-progress';
        bar.setAttribute('role', 'progressbar');
        bar.setAttribute('aria-label', 'ความคืบหน้าการสร้างโมเดล 3 มิติ');
        bar.setAttribute('aria-valuemin', '0');
        bar.setAttribute('aria-valuemax', '100');
        bar.setAttribute('aria-valuenow', String(value));
        const fill = document.createElement('span');
        fill.className = 'model3d-progress-fill';
        fill.style.width = value + '%';
        const label = document.createElement('span');
        label.className = 'model3d-progress-label';
        label.textContent = value + '%';
        const row = document.createElement('div');
        row.className = 'model3d-progress-row';
        bar.append(fill);
        row.append(bar, label);
        return row;
    }

    // While the request is 'generating': asks fetchFn every 4 seconds and moves the elapsed time on every second.
    // onChange(request) runs on every answer; watching stops by itself when the status is no longer 'generating'.
    function watch(container, fetchFn, onChange) {
        let stopped = false;
        let ask = null;
        const clock = setInterval(() => {
            const time = container && container.querySelector('.model3d-elapsed');
            if (!time) return;
            const next = Number(time.dataset.elapsed || 0) + 1;
            time.dataset.elapsed = String(next);
            time.textContent = `เริ่มเมื่อ ${formatElapsed(next)}ที่แล้ว`;
        }, 1000);
        const stop = () => { stopped = true; clearInterval(clock); clearTimeout(ask); };
        const poll = async () => {
            if (stopped) return;
            try {
                const request = await fetchFn();
                if (stopped) return;
                onChange(request);
                if (!request || request.status !== 'generating') return stop();
            } catch (err) {
                // keep the last status on screen and try again
            }
            ask = setTimeout(poll, 4000);
        };
        ask = setTimeout(poll, 4000);
        return { stop };
    }

    const api = { formatElapsed, statusText, renderStatus, watch, TEXT };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.Model3dStatus = api;
})(typeof window !== 'undefined' ? window : globalThis);
