// Sends e-mail. With SMTP_HOST, SMTP_USER and SMTP_PASS in .env it sends real mail (e.g. Gmail with an App Password).
// Without them it runs as a mock: the mail is only written to the server log (docker compose logs app), nothing leaves
// the machine. The address is masked in the log, the text (with the code) is kept so a demo can go on without internet.
const nodemailer = require('nodemailer');

let customSender = null;   // tests put a fake sender here
let transport = null;

const isMock = () => !(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);

function maskEmail(address) {
    const [name, domain] = String(address).split('@');
    return `${(name || '').slice(0, 1)}***@${domain || ''}`;
}

function getTransport() {
    if (!transport) {
        const port = Number(process.env.SMTP_PORT) || 465;
        transport = nodemailer.createTransport({
            host: process.env.SMTP_HOST,
            port,
            secure: process.env.SMTP_SECURE ? process.env.SMTP_SECURE === 'true' : port === 465,
            auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS }
        });
    }
    return transport;
}

// { to, subject, text, html } -> resolves when handed over (throws on a real sending error)
async function send(mail) {
    if (customSender) return customSender(mail);
    if (isMock()) {
        console.log(`[mail:mock] to=${maskEmail(mail.to)} subject="${mail.subject}"\n${mail.text}`);
        return;
    }
    const from = process.env.MAIL_FROM || `ตลาดใจ <${process.env.SMTP_USER}>`;
    await getTransport().sendMail({ from, ...mail });
}

function setSender(fn) {
    customSender = fn;
}

module.exports = { send, isMock, setSender, maskEmail };
