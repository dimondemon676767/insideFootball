// Диагностика проблем с переводом
const fs = require('fs-extra');
const OpenAI = require('openai');

// Загружаем настройки
const settings = require('./settings');
const tokenPool = require('./tokenPool');

console.log("🔍 Диагностика проблем с переводом\n");

// Проверяем настройки
console.log("📋 Настройки:");
console.log(`   ENABLE_TRANSLATION: ${settings.ENABLE_TRANSLATION}`);
console.log(`   USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
console.log(`   MAX_WORDS_TO_TRANSLATE: ${settings.MAX_WORDS_TO_TRANSLATE}`);
console.log(`   MIN_WORD_LENGTH: ${settings.MIN_WORD_LENGTH}`);
console.log(`   OPENROUTER_MODEL: ${settings.OPENROUTER_MODEL}`);
console.log(`   OPENROUTER_BASE_URL: ${settings.OPENROUTER_BASE_URL}`);
console.log("");

// Проверяем токены
console.log("🔑 Проверка токенов:");
if (Array.isArray(tokenPool) && tokenPool.length > 0) {
    console.log(`   Загружено токенов из tokenPool.js: ${tokenPool.length}`);
    console.log(`   Первый токен: ${tokenPool[0].token.substring(0, 20)}...`);
    console.log(`   Модель первого токена: ${tokenPool[0].model}`);
} else {
    console.log("   ❌ Токены не найдены в tokenPool.js");
}

// Проверяем файл tokens.txt
if (fs.existsSync('tokens.txt')) {
    const tokensFile = fs.readFileSync('tokens.txt', 'utf8');
    const raw = tokensFile
        .split('\n')
        .map(line => line.trim())
        .filter(line => line && !line.startsWith('#'));
    console.log(`   Токенов в tokens.txt: ${raw.length}`);
} else {
    console.log("   ❌ Файл tokens.txt не найден");
}
console.log("");

// Тестируем инициализацию клиента
console.log("🤖 Тестирование инициализации OpenAI клиента:");
if (Array.isArray(tokenPool) && tokenPool.length > 0) {
    try {
        const token = tokenPool[0].token;
        const model = tokenPool[0].model || settings.OPENROUTER_MODEL;
        const isOpenRouterKey = token.startsWith('sk-or-');
        
        console.log(`   Тип токена: ${isOpenRouterKey ? 'OpenRouter' : 'OpenAI'}`);
        console.log(`   Модель: ${model}`);
        console.log(`   Base URL: ${isOpenRouterKey ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1'}`);
        
        const client = new OpenAI({
            apiKey: token,
            baseURL: isOpenRouterKey ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1',
            defaultHeaders: isOpenRouterKey ? {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            } : undefined
        });
        
        console.log("   ✅ OpenAI клиент создан успешно");
        
        // Тестируем простой запрос
        console.log("   🧪 Тестируем простой запрос...");
        client.chat.completions.create({
            model: model,
            messages: [
                { role: 'system', content: 'Ты помощник для перевода.' },
                { role: 'user', content: 'Переведи слово "hello" на русский' }
            ],
            max_tokens: 50,
            temperature: 0.1
        }).then(response => {
            console.log("   ✅ Запрос выполнен успешно!");
            console.log(`   Ответ: ${response.choices[0]?.message?.content}`);
        }).catch(error => {
            console.log("   ❌ Ошибка при запросе:");
            console.log(`   ${error.message}`);
            if (error.response) {
                console.log(`   Статус: ${error.response.status}`);
                console.log(`   Данные: ${JSON.stringify(error.response.data)}`);
            }
        });
        
    } catch (error) {
        console.log("   ❌ Ошибка создания клиента:");
        console.log(`   ${error.message}`);
    }
} else {
    console.log("   ❌ Нет токенов для тестирования");
}

console.log("\n🔍 Диагностика завершена!");

