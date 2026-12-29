// ==============================================================================
// API HELPER MODULE
// ==============================================================================

const API = {
    baseUrl: '/api',

    getToken() {
        return localStorage.getItem('token');
    },

    setToken(token) {
        if (token) {
            localStorage.setItem('token', token);
        } else {
            localStorage.removeItem('token');
        }
    },

    getHeaders() {
        const headers = {
            'Content-Type': 'application/json'
        };
        const token = this.getToken();
        if (token) {
            headers['Authorization'] = `Bearer ${token}`;
        }
        return headers;
    },

    // Nothing the person typed is wrong: forms show this above the form, not under a field
    connectionError(message) {
        return Object.assign(new Error(message), { isConnection: true });
    },

    async request(endpoint, options = {}) {
        const url = `${this.baseUrl}${endpoint}`;
        const headers = {
            ...this.getHeaders(),
            ...(options.headers || {})
        };

        // If body is FormData, delete Content-Type so browser sets correct boundary
        if (options.body instanceof FormData) {
            delete headers['Content-Type'];
        }

        const config = {
            ...options,
            headers
        };

        try {
            let response;
            try {
                response = await fetch(url, config);
            } catch (err) {
                if (err.name === 'AbortError') throw err;
                throw this.connectionError('เชื่อมต่อไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต แล้วลองใหม่อีกครั้ง');
            }
            const data = await response.json().catch(() => null);   // e.g. an HTML error page from a proxy

            if (!response.ok || data === null) {
                const error = data?.message
                    ? new Error(data.message)
                    : this.connectionError(`ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้งในอีกสักครู่ (รหัส ${response.status})`);
                throw Object.assign(error, { status: response.status });
            }

            return data;
        } catch (err) {
            console.error(`[API Error] [${endpoint}]:`, err);
            throw err;
        }
    },

    upload(endpoint, formData) {
        return this.request(endpoint, {
            method: 'POST',
            body: formData
        });
    },

    get(endpoint, params = {}) {
        const urlParams = new URLSearchParams();
        Object.keys(params).forEach(key => {
            if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
                urlParams.append(key, params[key]);
            }
        });
        const queryString = urlParams.toString();
        return this.request(queryString ? `${endpoint}?${queryString}` : endpoint, { method: 'GET' });
    },

    post(endpoint, body = {}) {
        return this.request(endpoint, {
            method: 'POST',
            body: body instanceof FormData ? body : JSON.stringify(body)
        });
    },

    put(endpoint, body = {}) {
        return this.request(endpoint, {
            method: 'PUT',
            body: body instanceof FormData ? body : JSON.stringify(body)
        });
    },

    delete(endpoint, body) {
        return this.request(endpoint, body === undefined ? { method: 'DELETE' } : { method: 'DELETE', body: JSON.stringify(body) });
    }
};

if (typeof window !== 'undefined') {
    window.API = API;
}
