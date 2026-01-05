// Тест инициализации AI клиента в боте
const settings = require('./settings');
const tokenPool = require('./tokenPool');
const OpenAI = require('openai');

console.log("🧪 Тестирование инициализации AI клиента\n");

// Имитация переменных бота
let tokens = [];
let tokenModels = [];
let openaiClient = null;
let selectedModel = null;

// Загрузка токенов (как в Bot.js)
function loadTokens() {
    try {
        if (Array.isArray(tokenPool) && tokenPool.length > 0) {
            tokens = tokenPool.map(t => t.token).filter(Boolean);
            tokenModels = tokenPool.map(t => t.model || settings.OPENROUTER_MODEL);
            console.log(`🔑 Загружено ${tokens.length} токенов из tokenPool.js`);
            if (tokens.length > 0) {
                console.log(`🔑 Первый токен: ${tokens[0].substring(0, 20)}...`);
                console.log(`🧠 Модель для токена: ${tokenModels[0]}`);
            }
        } else {
            console.log('⚠️ Не найден tokenPool.js');
        }
    } catch (error) {
        console.error('❌ Ошибка загрузки токенов:', error.message);
    }
}

// Инициализация OpenAI клиента (как в Bot.js)
function initializeOpenAIClient(tokenIndex = 0) {
    if (tokens.length === 0 || tokenIndex >= tokens.length) {
        console.log('⚠️ Нет доступных токенов, используется бесплатный перевод');
        return null;
    }
    
    const token = tokens[tokenIndex];
    const model = tokenModels[tokenIndex] || settings.OPENROUTER_MODEL;
    
    try {
        const isOpenRouterKey = token.startsWith('sk-or-');
        const client = new OpenAI({
            apiKey: token,
            baseURL: isOpenRouterKey ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1',
            defaultHeaders: isOpenRouterKey ? {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            } : undefined
        });
        
        console.log(`🤖 OpenAI клиент инициализирован с токеном ${tokenIndex + 1}/${tokens.length}`);
        console.log(`🔑 Токен: ${token.substring(0, 20)}...`);
        console.log(`🧠 Модель: ${model}`);
        console.log(`🌐 Тип API: ${isOpenRouterKey ? 'OpenRouter' : 'OpenAI'}`);
        console.log(`🔗 Base URL: ${isOpenRouterKey ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1'}`);
        
        selectedModel = model;
        return client;
    } catch (error) {
        console.error(`❌ Ошибка инициализации токена ${tokenIndex + 1}:`, error.message);
        return null;
    }
}

// Тест инициализации
console.log("📋 Настройки:");
console.log(`   USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
console.log(`   OPENROUTER_MODEL: ${settings.OPENROUTER_MODEL}`);
console.log("");

// Загружаем токены
loadTokens();

// Проверяем загрузку токенов
if (tokens.length === 0) {
    console.log('❌ Токены не загружены! Проверьте tokenPool.js');
} else {
    console.log(`✅ Загружено ${tokens.length} токенов`);
    
    // Инициализируем AI клиент с рабочими токенами (уже в начале списка)
    if (settings.USE_OPENROUTER && tokens.length > 0) {
        console.log('🤖 Инициализирую AI клиент с рабочими токенами...');
        openaiClient = initializeOpenAIClient(0);
        if (openaiClient) {
            console.log('✅ OpenRouter клиент успешно инициализирован');
        } else {
            console.log('❌ Не удалось инициализировать OpenRouter клиент');
        }
    } else {
        console.log('⚠️ OpenRouter API не настроен, используется только Google Translate');
    }
    
    // Всегда выводим статус AI клиента
    console.log(`🤖 Статус AI клиента: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
    console.log(`🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
    
    // Тестируем простой запрос
    if (openaiClient) {
        console.log('\n🧪 Тестирую простой запрос...');
        openaiClient.chat.completions.create({
            model: selectedModel,
            messages: [
                { role: 'system', content: 'Ты помощник для перевода.' },
                { role: 'user', content: 'Переведи слово "hello" на русский' }
            ],
            max_tokens: 10,
            temperature: 0.1
        }).then(response => {
            console.log('✅ Запрос выполнен успешно!');
            console.log(`📝 Ответ: ${response.choices[0]?.message?.content}`);
        }).catch(error => {
            console.log('❌ Ошибка при запросе:');
            console.log(`   ${error.message}`);
        });
    }
}

console.log('\n🔍 Тест инициализации завершен!');

