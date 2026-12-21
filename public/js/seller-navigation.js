// Shared only by the seller dashboard and order details.
(() => {
    const sidebar = document.getElementById('dashboard-sidebar');
    const toggle = sidebar.querySelector('.seller-menu-toggle');
    const expanded = () => toggle.getAttribute('aria-expanded') === 'true';
    toggle.hidden = false;
    toggle.addEventListener('click', () => {
        toggle.setAttribute('aria-expanded', String(!expanded()));
    });
    sidebar.addEventListener('keydown', event => {
        if (event.key === 'Escape' && toggle.offsetWidth && expanded()) {
            toggle.setAttribute('aria-expanded', 'false');
            toggle.focus();
        }
    });
    sidebar.addEventListener('click', event => {
        if (toggle.offsetWidth && event.target.closest('.dash-menu-link')) {
            toggle.setAttribute('aria-expanded', 'false');
        }
    });
    document.querySelector('.nav-notif').addEventListener('focusout', event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    });
})();
