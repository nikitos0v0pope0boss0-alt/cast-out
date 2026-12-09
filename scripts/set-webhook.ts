/** Регистрирует webhook и кнопку меню у BotFather-бота. Запуск: npm run webhook */
import { loadEnv } from '../server/env.ts';
import { telegramApi } from '../server/services/payments.ts';

const env = loadEnv();
if (!env.botToken || !env.publicUrl || env.webhookSecret.length < 16) throw new Error('Нужны BOT_TOKEN, PUBLIC_URL (https) и WEBHOOK_SECRET');
const bot = telegramApi(env.botToken);
await bot('setWebhook', { url: `${env.publicUrl}/api/telegram/webhook`, secret_token: env.webhookSecret, allowed_updates: ['message', 'pre_checkout_query'] });
await bot('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Играть', web_app: { url: env.publicUrl } } });
await bot('setMyCommands', { commands: [{ command: 'start', description: 'Играть' }, { command: 'paysupport', description: 'Помощь с оплатой' }, { command: 'terms', description: 'Условия' }] });
console.log('Готово');
