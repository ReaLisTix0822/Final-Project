// เงื่อนไขเดียวของ "โหมดเดโม" ใช้ร่วมกันทั้งระบบ
// โหมดเดโมเปิดได้เฉพาะตอนพัฒนา: ใน production ปิดเสมอ แม้ .env จะตั้ง DEMO_MODE=true
const isProduction = () => process.env.NODE_ENV === 'production';

const isDemoModeEnabled = () => process.env.DEMO_MODE === 'true' && !isProduction();

// เตือนเมื่อตั้งค่าขัดกัน (production แต่ DEMO_MODE=true) จะได้รู้ว่าค่านั้นถูกเมินอยู่
const warnIfDemoFlagInProduction = () => {
    if (isProduction() && process.env.DEMO_MODE === 'true') {
        console.warn('⚠️  DEMO_MODE=true ถูกเมินในโหมด production (ปุ่มบัญชีเดโมและ demo-login ปิดอยู่) ควรลบออกจาก .env');
    }
};

module.exports = { isProduction, isDemoModeEnabled, warnIfDemoFlagInProduction };