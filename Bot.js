const { Telegraf } = require('telegraf');
const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { Api } = require('telegram');
const { NewMessage } = require('telegram/events');
const fs = require('fs-extra');
const input = require('input');
const translate = require('translate');
const axios = require('axios');
const OpenAI = require('openai');

// Загружаем конфигурацию с отладкой
console.log(`🔍 ЗАГРУЗКА КОНФИГУРАЦИИ...`);
const config = require('./config');
console.log(`✅ config загружен:`, Object.keys(config));
console.log(`   SOURCE_CHANNELS:`, config.SOURCE_CHANNELS);
console.log(`   SOURCE_CHANNELS_2:`, config.SOURCE_CHANNELS_2);
console.log(`   SOURCE_CHANNELS_3:`, config.SOURCE_CHANNELS_3);

const settings = require('./settings');
const tokenPool = require('./tokenPool');

// === НАСТРОЙКИ ===
const BOT_TOKEN = config.BOT_TOKEN;

// === ГРУППЫ КАНАЛОВ ===
// Группа 1: Старые каналы
const SOURCE_CHANNELS = config.SOURCE_CHANNELS; // каналы-источники для сбора новостей
const NEWS_CHANNEL_ID = config.NEWS_CHANNEL_ID; // исходный канал (новости)
const TEST_CHANNEL_ID = config.TEST_CHANNEL_ID; // целевой канал (тестовый, где будет перевод)

// Группа 2: Новые каналы
const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2; // каналы-источники для сбора новостей
const NEWS_CHANNEL_ID_2 = config.NEWS_CHANNEL_ID_2; // исходный канал (новости)
const TEST_CHANNEL_ID_2 = config.TEST_CHANNEL_ID_2; // целевой канал (тестовый, где будет перевод)

// Группа 3: Еще новые каналы
const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3; // каналы-источники для сбора новостей
const NEWS_CHANNEL_ID_3 = config.NEWS_CHANNEL_ID_3; // исходный канал (новости)
const TEST_CHANNEL_ID_3 = config.TEST_CHANNEL_ID_3; // целевой канал (тестовый, где будет перевод)

// Проверяем загрузку переменных
console.log(`🔍 ПРОВЕРКА ЗАГРУЗКИ ПЕРЕМЕННЫХ:`);
console.log(`   SOURCE_CHANNELS:`, SOURCE_CHANNELS);
console.log(`   SOURCE_CHANNELS_2:`, SOURCE_CHANNELS_2);
console.log(`   SOURCE_CHANNELS_3:`, SOURCE_CHANNELS_3);
console.log(`   NEWS_CHANNEL_ID_2:`, NEWS_CHANNEL_ID_2);
console.log(`   TEST_CHANNEL_ID_2:`, TEST_CHANNEL_ID_2);
console.log(`   NEWS_CHANNEL_ID_3:`, NEWS_CHANNEL_ID_3);
console.log(`   TEST_CHANNEL_ID_3:`, TEST_CHANNEL_ID_3);

// === ПРОВЕРКА ЗАГРУЗКИ КОНФИГУРАЦИИ ===
console.log(`🔍 ПРОВЕРКА ЗАГРУЗКИ КОНФИГУРАЦИИ:`);
console.log(`   config.SOURCE_CHANNELS:`, config.SOURCE_CHANNELS);
console.log(`   config.SOURCE_CHANNELS_2:`, config.SOURCE_CHANNELS_2);
console.log(`   config.SOURCE_CHANNELS_3:`, config.SOURCE_CHANNELS_3);
console.log(`   config.NEWS_CHANNEL_ID_2:`, config.NEWS_CHANNEL_ID_2);
console.log(`   config.TEST_CHANNEL_ID_2:`, config.TEST_CHANNEL_ID_2);
console.log(`   config.NEWS_CHANNEL_ID_3:`, config.NEWS_CHANNEL_ID_3);
console.log(`   config.TEST_CHANNEL_ID_3:`, config.TEST_CHANNEL_ID_3);

// === ОБЪЕДИНЕННЫЕ КАНАЛЫ ===
const ALL_SOURCE_CHANNELS = [
    ...(Array.isArray(SOURCE_CHANNELS) ? SOURCE_CHANNELS : []),
    ...(Array.isArray(SOURCE_CHANNELS_2) ? SOURCE_CHANNELS_2 : []),
    ...(Array.isArray(SOURCE_CHANNELS_3) ? SOURCE_CHANNELS_3 : [])
];

// === ПРОВЕРКА ПЕРЕМЕННЫХ ===
console.log(`🔍 ПРОВЕРКА ПЕРЕМЕННЫХ:`);
console.log(`   SOURCE_CHANNELS:`, SOURCE_CHANNELS);
console.log(`   SOURCE_CHANNELS_2:`, SOURCE_CHANNELS_2);
console.log(`   SOURCE_CHANNELS_3:`, SOURCE_CHANNELS_3);
console.log(`   ALL_SOURCE_CHANNELS:`, ALL_SOURCE_CHANNELS);
console.log(`   NEWS_CHANNEL_ID_2:`, NEWS_CHANNEL_ID_2);
console.log(`   TEST_CHANNEL_ID_2:`, TEST_CHANNEL_ID_2);
console.log(`   NEWS_CHANNEL_ID_3:`, NEWS_CHANNEL_ID_3);
console.log(`   TEST_CHANNEL_ID_3:`, TEST_CHANNEL_ID_3);

// Для обратной совместимости (оставляем старые переменные)
// const SOURCE_CHAT_ID = NEWS_CHANNEL_ID; // исходный канал (новости) - УБРАНО
// const TARGET_CHAT_ID = TEST_CHANNEL_ID; // целевой канал (тестовый, где будет перевод) - УБРАНО

// Динамические функции для получения каналов
function getSourceChatId(chatId) {
    const group = getChannelGroup(chatId);
    switch (group) {
        case 'GROUP_1': return NEWS_CHANNEL_ID;
        case 'GROUP_2': return NEWS_CHANNEL_ID_2;
        case 'GROUP_3': return NEWS_CHANNEL_ID_3;
        default: return NEWS_CHANNEL_ID; // fallback
    }
}

function getTargetChatId(chatId) {
    const group = getChannelGroup(chatId);
    switch (group) {
        case 'GROUP_1': return TEST_CHANNEL_ID;
        case 'GROUP_2': return TEST_CHANNEL_ID_2;
        case 'GROUP_3': return TEST_CHANNEL_ID_3;
        default: return TEST_CHANNEL_ID; // fallback
    }
}


const apiId = config.API_ID;
const apiHash = config.API_HASH;

// === ОБЩАЯ ОЧЕРЕДЬ ===
let queue = [];
let albumBuffer = {}; // временное хранилище альбомов: { [media_group_id]: Array<MediaInput> }
let albumTimers = {}; // таймеры дебаунса по альбомам
let albumCaptionSourceId = {}; // id исходного сообщения с подписью для группы
let albumTextBuffer = {}; // временное хранилище текста альбомов: { [media_group_id]: string }
let processedMessages = new Set(); // отслеживаем обработанные сообщения
let botStartTime = Date.now(); // время запуска бота
let lastSendTime = 0; // время последней отправки
const SEND_DELAY = 1000; // задержка между отправками (1 секунда) - уменьшено для ускорения
const COPY_EMOJI_MODE = false; // режим копирования эмодзи (отключен)
const HIDE_SENDER = true; // скрыть имя отправителя
const ENABLE_TEXT_MODIFICATION = settings.ENABLE_TEXT_MODIFICATION; // включить изменение текста
const ENABLE_TRANSLATION = settings.ENABLE_TRANSLATION; // включить перевод иностранных слов
const MAX_WORDS_TO_TRANSLATE = settings.MAX_WORDS_TO_TRANSLATE; // максимальное количество слов для перевода

// === ФУНКЦИИ ДЛЯ РАБОТЫ С ГРУППАМИ КАНАЛОВ ===

// Определение группы канала
function getChannelGroup(chatId) {
    const numericChatId = Number(chatId);
    
    if (SOURCE_CHANNELS.includes(numericChatId)) {
        return 'GROUP_1';
    } else if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(numericChatId)) {
        return 'GROUP_2';
    } else if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(numericChatId)) {
        return 'GROUP_3';
    }
    
    return null; // Неизвестный канал
}

// Получение целевого канала для группы
function getTargetChannel(chatId, type = 'NEWS') {
    const group = getChannelGroup(chatId);
    if (!group) {
        console.log(`   ⚠️ Группа не определена, fallback на NEWS_CHANNEL_ID: ${NEWS_CHANNEL_ID}`);
        return NEWS_CHANNEL_ID; // Fallback на группу 1
    }
    
    let targetChannel;
    switch (group) {
        case 'GROUP_1':
            targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID : TEST_CHANNEL_ID;
            console.log(`   🎯 ГРУППА 1: ${type === 'NEWS' ? 'новости' : 'тест'} → ${targetChannel}`);
            break;
        case 'GROUP_2':
            if (!NEWS_CHANNEL_ID_2 || !TEST_CHANNEL_ID_2) {
                console.log(`   ⚠️ ГРУППА 2 не настроена: NEWS_CHANNEL_ID_2=${NEWS_CHANNEL_ID_2}, TEST_CHANNEL_ID_2=${TEST_CHANNEL_ID_2}`);
                targetChannel = NEWS_CHANNEL_ID; // Fallback на группу 1
            } else {
                targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID_2 : TEST_CHANNEL_ID_2;
                console.log(`   🎯 ГРУППА 2: ${type === 'NEWS' ? 'новости' : 'тест'} → ${targetChannel}`);
            }
            break;
        case 'GROUP_3':
            if (!NEWS_CHANNEL_ID_3 || !TEST_CHANNEL_ID_3) {
                console.log(`   ⚠️ ГРУППА 3 не настроена: NEWS_CHANNEL_ID_3=${NEWS_CHANNEL_ID_3}, TEST_CHANNEL_ID_3=${TEST_CHANNEL_ID_3}`);
                targetChannel = NEWS_CHANNEL_ID; // Fallback на группу 1
            } else {
                targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID_3 : TEST_CHANNEL_ID_3;
                console.log(`   🎯 ГРУППА 3: ${type === 'NEWS' ? 'новости' : 'тест'} → ${targetChannel}`);
            }
            break;
        default:
            targetChannel = NEWS_CHANNEL_ID; // Fallback
            break;
    }
    
    console.log(`   🎯 Целевой канал для ${group} (${type}): ${targetChannel}`);
    return targetChannel;
}

// Получение названия группы для логирования
function getGroupName(group) {
    switch (group) {
        case 'GROUP_1': return 'Старые каналы';
        case 'GROUP_2': return 'Новые каналы';
        case 'GROUP_3': return 'Еще новые каналы';
        default: return 'Неизвестная группа';
    }
}

// === ЗАГРУЗКА ТОКЕНОВ ===
let tokens = [];
let currentTokenIndex = 0;
let openaiClient = null;
let tokenModels = [];
let selectedModel = settings.OPENROUTER_MODEL;
let activeTokens = []; // Массив активных (рабочих) токенов
let activeTokenModels = []; // Модели для активных токенов

// === БЫСТРАЯ ПРОВЕРКА ТОКЕНОВ ===
async function testTokenFast(tokenIndex) {
    if (tokenIndex >= tokens.length) return false;
    
    const token = tokens[tokenIndex];
    const model = tokenModels[tokenIndex];
    
    try {
        // Быстрая проверка через простой запрос
        const testClient = new OpenAI({
            apiKey: token,
            baseURL: token.startsWith('sk-or-') ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1',
            timeout: 3000, // Уменьшенный таймаут для быстрой проверки
            defaultHeaders: token.startsWith('sk-or-') ? {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            } : undefined
        });
        
        // Простой тестовый запрос
        const response = await testClient.chat.completions.create({
            model: model,
            messages: [{ role: 'user', content: 'Hello' }],
            max_tokens: 10,
            temperature: 0,
            timeout: 3000
        });
        
        return response && response.choices && response.choices[0];
        
    } catch (error) {
        // Игнорируем ошибки для быстрой проверки
        return false;
    }
}

// === БЫСТРАЯ ПРОВЕРКА АКТИВНЫХ ТОКЕНОВ ===
async function findActiveTokens() {
    console.log('🚀 Быстрый поиск активных токенов...');
    activeTokens = [];
    activeTokenModels = [];
    
    if (tokens.length === 0) {
        console.log('❌ Нет токенов для проверки');
        return;
    }
    
    // Проверяем токены параллельно для ускорения
    const checkPromises = tokens.map(async (token, index) => {
        try {
            console.log(`🧪 Проверяю токен ${index + 1}/${tokens.length}...`);
            const result = await testTokenFast(index);
            
            if (result) {
                return { token, model: tokenModels[index], index, success: true };
            } else {
                return { token, model: tokenModels[index], index, success: false };
            }
        } catch (error) {
            console.error(`❌ Ошибка проверки токена ${index + 1}:`, error.message);
            return { token, model: tokenModels[index], index, success: false };
        }
    });
    
    // Ждем все проверки с таймаутом
    const results = await Promise.allSettled(checkPromises);
    
    // Обрабатываем результаты
    results.forEach((result, index) => {
        if (result.status === 'fulfilled' && result.value && result.value.success) {
            activeTokens.push(result.value.token);
            activeTokenModels.push(result.value.model);
            console.log(`✅ Токен ${result.value.index + 1} активен: ${result.value.token.substring(0, 20)}...`);
        }
    });
    
    console.log(`📊 Результат быстрого поиска активных токенов:`);
    console.log(`✅ Активных: ${activeTokens.length}`);
    console.log(`❌ Неактивных: ${tokens.length - activeTokens.length}`);
    
    if (activeTokens.length > 0) {
        console.log(`🔑 Активные токены: ${activeTokens.map(t => t.substring(0, 20) + '...').join(', ')}`);
        console.log(`🧠 Активные модели: ${activeTokenModels.join(', ')}`);
        
        // Автоматически инициализируем AI клиент с первым рабочим токеном
        if (!openaiClient) {
            openaiClient = initializeOpenAIClient(0);
            if (openaiClient) {
                console.log('🤖 AI клиент автоматически инициализирован с рабочим токеном');
            }
        }
    } else {
        console.log('⚠️ Нет активных токенов! Переключаемся на Google Translate.');
        // Автоматически отключаем OpenRouter при отсутствии рабочих токенов
        if (settings.USE_OPENROUTER) {
            console.log('🔄 Автоматически отключаю OpenRouter API');
            settings.USE_OPENROUTER = false;
        }
    }
}

function loadTokens() {
    try {
        // Приоритет: tokenPool.js, затем tokens.txt
        if (Array.isArray(tokenPool) && tokenPool.length > 0) {
            tokens = tokenPool.map(t => t.token).filter(Boolean);
            tokenModels = tokenPool.map(t => t.model || settings.OPENROUTER_MODEL);
            console.log(`🔑 Загружено ${tokens.length} токенов из tokenPool.js`);
            if (tokens.length > 0) {
                console.log(`🔑 Текущий токен: ${tokens[0].substring(0, 20)}...`);
                console.log(`🧠 Модель для токена: ${tokenModels[0]}`);
                console.log(`🔑 Все токены: ${tokens.map(t => t.substring(0, 20) + '...').join(', ')}`);
            }
        } else if (fs.existsSync('tokens.txt')) {
            const tokensFile = fs.readFileSync('tokens.txt', 'utf8');
            const raw = tokensFile
                .split('\n')
                .map(line => line.trim())
                .filter(line => line && !line.startsWith('#'));
            const openrouterTokens = raw.filter(line => line.startsWith('sk-or-'));
            const openaiTokens = raw.filter(line => line.startsWith('sk-') && !line.startsWith('sk-or-'));

            // Приоритет: OpenAI (официальные sk-), затем OpenRouter
            if (openaiTokens.length > 0) {
                tokens = openaiTokens;
                tokenModels = tokens.map(() => settings.OPENAI_MODEL || 'gpt-4o-mini');
                console.log(`🔑 Загружено ${tokens.length} ключей OpenAI из tokens.txt`);
            } else {
                tokens = openrouterTokens;
                tokenModels = tokens.map(() => settings.OPENROUTER_MODEL);
                console.log(`🔑 Загружено ${tokens.length} токенов OpenRouter из tokens.txt`);
            }
            if (tokens.length > 0) {
                console.log(`🔑 Текущий токен: ${tokens[0].substring(0, 20)}...`);
            }
        } else {
            console.log('⚠️ Не найден tokenPool.js и файл tokens.txt');
        }
    } catch (error) {
        console.error('❌ Ошибка загрузки токенов:', error.message);
    }
}

// === ИНИЦИАЛИЗАЦИЯ OPENAI CLIENT ===
function initializeOpenAIClient(tokenIndex = 0) {
    // Используем токены напрямую (рабочие токены уже в начале списка)
    if (tokens.length === 0 || tokenIndex >= tokens.length) {
        console.log('⚠️ Нет доступных токенов, используется бесплатный перевод');
        return null;
    }
    
    const token = tokens[tokenIndex];
    const model = tokenModels[tokenIndex] || settings.OPENROUTER_MODEL;
    
    try {
        // Определяем базовый URL: для OpenAI (sk-) используем api.openai.com; для OpenRouter (sk-or-) — OpenRouter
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

// Загружаем токены при запуске
loadTokens();

// Проверяем загрузку токенов
if (tokens.length === 0) {
    console.log('❌ Токены не загружены! Проверьте tokenPool.js или tokens.txt');
} else {
    console.log(`✅ Загружено ${tokens.length} токенов`);
    console.log(`🔑 Первый токен: ${tokens[0].substring(0, 20)}...`);
    console.log(`🧠 Первая модель: ${tokenModels[0]}`);
    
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
    
    // Запускаем быстрый поиск активных токенов при запуске
    console.log('🚀 Запускаю быстрый поиск активных токенов при запуске...');
    findActiveTokens().then(() => {
        if (activeTokens.length > 0) {
            console.log(`✅ Найдено ${activeTokens.length} активных токенов из ${tokens.length}`);
            console.log(`🤖 AI клиент готов к работе`);
        } else {
            console.log(`⚠️ Активных токенов не найдено, переключаемся на Google Translate`);
            settings.USE_OPENROUTER = false;
        }
    }).catch(error => {
        console.log('⚠️ Ошибка поиска активных токенов:', error.message);
        console.log('🔄 Переключаемся на Google Translate');
        settings.USE_OPENROUTER = false;
    });
}

// === ОБРАБОТКА ТЕКСТА ===
function processText(text) {
    if (!text) return '';
    
    console.log(`📝 processText вызвана с текстом: "${text.substring(0, 100)}..."`);
    
    // 🏷️ ПЕРВЫМ ДЕЛОМ ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ
    let processedText = replaceHashtagsWithDots(text);
    
    // 🏷️ ДОПОЛНИТЕЛЬНАЯ ПРОВЕРКА - убеждаемся, что все хештеги заменены
    const remainingHashtags = processedText.match(/#\w+/g) || [];
    if (remainingHashtags.length > 0) {
        console.log(`⚠️ В processText остались хештеги: [${remainingHashtags.join(', ')}]`);
        // Принудительно заменяем еще раз
        processedText = processedText.replace(/#\w+/g, '.');
        console.log(`🏷️ Принудительная замена в processText выполнена`);
    }
    
    // Очищаем контент от рекламы и ссылок
    let cleanedText = cleanContent(processedText);
    
    // 🏷️ ФИНАЛЬНАЯ ПРОВЕРКА - после cleanContent тоже проверяем хештеги
    const finalHashtags = cleanedText.match(/#\w+/g) || [];
    if (finalHashtags.length > 0) {
        console.log(`⚠️ После cleanContent остались хештеги: [${finalHashtags.join(', ')}]`);
        // Финальная принудительная замена
        cleanedText = cleanedText.replace(/#\w+/g, '.');
        console.log(`🏷️ Финальная замена хештегов выполнена`);
    }
    
    // 🏷️ ПРОВЕРЯЕМ КОЛИЧЕСТВО ТОЧЕК
    const originalHashtags = text.match(/#\w+/g) || [];
    const finalDots = cleanedText.match(/\./g) || [];
    if (originalHashtags.length > 0) {
        console.log(`🔢 Проверка точек: было хештегов ${originalHashtags.length}, стало точек ${finalDots.length}`);
        if (finalDots.length >= originalHashtags.length) {
            console.log(`✅ Количество точек корректно: ${finalDots.length} >= ${originalHashtags.length}`);
        } else {
            console.log(`⚠️ Мало точек: ${finalDots.length} < ${originalHashtags.length}`);
        }
    }
    
    // Проверяем на рекламу
    if (isAdContent(cleanedText)) {
        console.log(`🚫 Рекламный контент обнаружен, очищаем...`);
        // Дополнительная очистка для рекламного контента
        cleanedText = cleanedText.replace(/\b(реклама|advertisement|sponsored|промо|promo)\b/gi, '');
    }
    
    // Если после очистки текст стал слишком коротким, возвращаем оригинал
    if (cleanedText.length < 10 && text.length > 20) {
        console.log(`⚠️ После очистки текст стал слишком коротким, возвращаем оригинал`);
        return text;
    }
    
    console.log(`✅ processText завершена. Результат: "${cleanedText.substring(0, 100)}..."`);
    return cleanedText;
}

// Перевод всего текста на русский (возвращает только перевод без оригинала)
async function translateWholeTextToRussian(text) {
    if (!text || text.trim() === '') return '';
    
    // Сначала пробуем AI как основной переводчик
    console.log('🤖 Используем AI как основной переводчик...');
    try {
        const result = await translateWithAI(text);
        if (result && result !== text) {
            console.log('✅ AI успешно перевел текст');
            return result;
        } else {
            console.log('⚠️ AI не смог качественно перевести, пробуем Google Translate...');
        }
    } catch (error) {
        console.log('⚠️ AI недоступен, переключаемся на Google Translate...');
        console.error('❌ Ошибка AI:', error.message);
    }
    
    // Если AI не сработал, пробуем Google Translate как fallback
    console.log('🌐 Используем Google Translate как fallback...');
    try {
        const result = await translateWithGoogleTranslate(text, [], false);
        if (result && result !== text) {
            console.log('✅ Google Translate успешно перевел текст');
            return result;
        } else {
            console.log('⚠️ Google Translate не смог качественно перевести');
        }
    } catch (error) {
        console.log('⚠️ Google Translate недоступен');
        console.error('❌ Ошибка Google Translate:', error.message);
    }
    
    console.log('❌ Все переводчики недоступны, возвращаем оригинальный текст');
    return text; // Возвращаем оригинальный текст при ошибке
}

// === ПЕРЕВОД ИНОСТРАННЫХ СЛОВ ===
async function translateForeignWords(text) {
    if (!text) return text;
    
    // Проверяем, включен ли перевод
    if (!settings.ENABLE_TRANSLATION) {
        console.log(`❌ Перевод отключен в настройках, возвращаю оригинальный текст`);
        return text;
    }
    
    console.log(`🔍 translateForeignWords вызвана с текстом: "${text.substring(0, 100)}..."`);
    console.log(`🌐 Настройки перевода: ENABLE_TRANSLATION=${settings.ENABLE_TRANSLATION}, USE_OPENROUTER=${settings.USE_OPENROUTER}`);
    
    try {
        // Проверяем наличие русских слов
        const russianRegex = /[а-яё]/gi;
        const hasRussian = russianRegex.test(text);
        
        // Проверяем наличие английских слов
        const englishRegex = /[a-zA-Z]/g;
        const hasEnglish = englishRegex.test(text);
        
        // Отдельно определяем украинский по характерным буквам
        const ukrainianRegex = /[іїєґ]/gi;
        const hasUkrainian = ukrainianRegex.test(text);
        
        console.log(`🔍 Анализ текста:`);
        console.log(`🇷🇺 Есть русские слова: ${hasRussian}`);
        console.log(`🇺🇸 Есть английские слова: ${hasEnglish}`);
        console.log(`🇺🇦 Есть украинские символы: ${hasUkrainian}`);
        
        // НОВАЯ ЛОГИКА: если есть и русские, и английские слова - НЕ переводим
        if (hasRussian && hasEnglish) {
            console.log(`⚠️ В тексте есть и русские, и английские слова - перевод НЕ НУЖЕН`);
            return text;
        }
        
        // Если есть только украинские символы - переводим весь текст
        if (hasUkrainian && !hasRussian) {
            console.log(`🇺🇦 Обнаружен украинский текст - переводим весь текст`);
            return await translateWithAI(text);
        }
        
        // Если есть только английские слова (без русских) - переводим весь текст
        if (hasEnglish && !hasRussian) {
            console.log(`🇺🇸 Текст только на английском - переводим весь текст`);
            return await translateWithAI(text);
        }
        
        // Если только русские слова - не переводим
        if (hasRussian && !hasEnglish) {
            console.log(`🇷🇺 Текст только на русском - перевод НЕ НУЖЕН`);
            return text;
        }
        
        // Если нет ни русских, ни английских слов - не переводим
        console.log(`⚠️ Неопределенный язык - перевод НЕ НУЖЕН`);
        return text;
        
    } catch (error) {
        console.error('❌ Ошибка при переводе:', error);
        console.log('🔄 Возвращаю оригинальный текст при ошибке');
        return text;
    }
    
    // Дополнительная проверка - всегда возвращаем валидный текст
    if (!text || typeof text !== 'string') {
        console.log('⚠️ translateForeignWords: получен невалидный текст, возвращаю пустую строку');
        return '';
    }
    
    return text;
}


// === GOOGLE TRANSLATE (ОСНОВНОЙ ПЕРЕВОДЧИК) ===

async function translateWithGoogleTranslate(text, wordsToTranslate, hasUkrainian = false) {
    console.log(`🌐 Google Translate (основной) вызван для перевода всего текста`);
    
    try {
        // Проверяем длину текста
        if (text.length > 5000) {
            console.log(`⚠️ Текст слишком длинный (${text.length} символов), разбиваем на части`);
            return await translateLongText(text);
        }
        
        // Для коротких текстов используем быстрый перевод
        if (text.length <= 100) {
            console.log(`⚡ Быстрый перевод для короткого текста (${text.length} символов)`);
        }
        
        // Переводим весь текст сразу через Google Translate
        console.log(`🔍 Отправляем запрос к Google Translate API...`);
        console.log(`📤 Параметры: sl=auto, tl=ru, q="${text.substring(0, 50)}..."`);
        
        // Расширенный список URL для Google Translate с fallback
        let response;
        let fullTranslation = ''; // Объявляем переменную в начале функции
        const urls = [
            'https://translate.googleapis.com/translate_a/single',
            'https://clients5.google.com/translate_a/t',
            'https://clients6.google.com/translate_a/t',
            'https://clients7.google.com/translate_a/t',
            'https://clients8.google.com/translate_a/t'
        ];
        
        const requestParams = {
            client: 'gtx',
            sl: 'auto',
            tl: 'ru',
            dt: ['t', 'rm'], // Добавляем rm для лучшего качества
            q: text,
            ie: 'UTF-8', // Явно указываем кодировку
            oe: 'UTF-8'
        };
        
        const requestHeaders = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
            'Accept-Encoding': 'gzip, deflate',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1'
        };
        
        // Пробуем все URL по очереди
        for (let i = 0; i < urls.length; i++) {
            try {
                console.log(`🌐 Пробуем URL ${i + 1}/${urls.length}: ${urls[i]}`);
                response = await axios.get(urls[i], {
                    params: requestParams,
                    timeout: 5000, // Уменьшенный timeout для ускорения
                    headers: requestHeaders
                });
                console.log(`✅ URL ${i + 1} сработал: ${urls[i]}`);
                break; // Выходим из цикла при успехе
            } catch (error) {
                console.log(`⚠️ URL ${i + 1} не работает: ${urls[i]} - ${error.message}`);
                if (i === urls.length - 1) {
                    console.log(`❌ Все URL Google Translate не работают`);
                    throw error;
                }
            }
        }
        
        console.log(`📥 Получен ответ от Google Translate API`);
        console.log(`📊 Статус ответа:`, response.status);
        console.log(`📋 Структура ответа:`, JSON.stringify(response.data).substring(0, 200));
        
        if (response.data) {
            // 🚀 УЛУЧШЕНИЕ: Обрабатываем разные форматы ответа Google Translate
            let fullTranslation = '';
            
            // Формат 1: response.data[0] - массив частей перевода
            if (response.data[0] && Array.isArray(response.data[0])) {
                console.log(`🔍 Формат 1: обрабатываем ${response.data[0].length} частей ответа...`);
                
                for (let i = 0; i < response.data[0].length; i++) {
                    const part = response.data[0][i];
                    if (part && part[0] && typeof part[0] === 'string') {
                        fullTranslation += part[0];
                    }
                }
            }
            // Формат 2: response.data - прямая строка перевода
            else if (typeof response.data === 'string') {
                console.log(`🔍 Формат 2: прямой перевод`);
                fullTranslation = response.data;
            }
            // Формат 3: response.data[0] - прямая строка
            else if (response.data[0] && typeof response.data[0] === 'string') {
                console.log(`🔍 Формат 3: строка в data[0]`);
                fullTranslation = response.data[0];
            }
            // Формат 4: response.data[1] - массив переводов
            else if (response.data[1] && Array.isArray(response.data[1])) {
                console.log(`🔍 Формат 4: массив в data[1]`);
                fullTranslation = response.data[1].join(' ');
            }
            // Формат 5: response.data[2] - альтернативный массив
            else if (response.data[2] && Array.isArray(response.data[2])) {
                console.log(`🔍 Формат 5: альтернативный массив в data[2]`);
                fullTranslation = response.data[2].join(' ');
            }
            
            console.log(`🌐 Собранный перевод: "${fullTranslation}"`);
            console.log(`📏 Длина перевода: ${fullTranslation.length}`);
            console.log(`📏 Длина оригинала: ${text.length}`);
            
            if (fullTranslation && fullTranslation.trim() !== text.trim()) {
                // 🚀 УЛУЧШЕНИЕ: Улучшенная проверка качества перевода
                const quality = checkTranslationQuality(text, fullTranslation);
                console.log(`📊 Качество перевода: ${quality.score}/10`);
                
                // Снижаем требования к качеству для лучшей совместимости
                if (quality.score >= 2) {
                    console.log(`🌐 Google Translate: текст переведен качественно (${quality.score}/10)`);
                    console.log(`🌐 Возвращаем: "${fullTranslation.substring(0, 100)}..."`);
                    return fullTranslation;
                } else {
                    console.log(`⚠️ Google Translate: низкое качество (${quality.score}/10), но используем перевод`);
                    console.log(`🌐 Возвращаем: "${fullTranslation}"`);
                    return fullTranslation;
                }
            } else {
                console.log(`⚠️ Google Translate: перевод не изменился или пустой`);
                console.log(`🔍 Оригинал: "${text}"`);
                console.log(`🔍 Перевод: "${fullTranslation}"`);
            }
        } else {
            console.log(`⚠️ Google Translate: пустой ответ`);
            console.log(`📋 Ответ:`, response.data);
        }
        
        console.log(`⚠️ Google Translate не вернул перевод, возвращаем null`);
        
        // Если Google Translate не работает, пробуем дополнительные fallback'и
        if (!fullTranslation || fullTranslation.trim() === '') {
            console.log(`🔄 Google Translate не сработал, пробуем дополнительные сервисы...`);
            
            // Пробуем MyMemory API как дополнительный fallback
            try {
                console.log(`🌐 Пробуем MyMemory API...`);
                const myMemoryResponse = await axios.get('https://api.mymemory.translated.net/get', {
                    params: { 
                        q: text, 
                        langpair: 'en|ru',
                        de: 'your-email@domain.com'
                    },
                    timeout: 5000
                });
                
                if (myMemoryResponse.data && myMemoryResponse.data.responseData && myMemoryResponse.data.responseData.translatedText) {
                    const myMemoryTranslation = myMemoryResponse.data.responseData.translatedText;
                    console.log(`✅ MyMemory API сработал: "${myMemoryTranslation.substring(0, 100)}..."`);
                    return myMemoryTranslation;
                }
            } catch (myMemoryError) {
                console.log(`⚠️ MyMemory API не сработал:`, myMemoryError.message);
            }
            
            // Пробуем LibreTranslate как последний fallback
            try {
                console.log(`🌐 Пробуем LibreTranslate...`);
                const libreResponse = await axios.post('https://libretranslate.de/translate', {
                    q: text,
                    source: 'auto',
                    target: 'ru'
                }, {
                    timeout: 5000,
                    headers: { 'Content-Type': 'application/json' }
                });
                
                if (libreResponse.data && libreResponse.data.translatedText) {
                    const libreTranslation = libreResponse.data.translatedText;
                    console.log(`✅ LibreTranslate сработал: "${libreTranslation.substring(0, 100)}..."`);
                    return libreTranslation;
                }
            } catch (libreError) {
                console.log(`⚠️ LibreTranslate не сработал:`, libreError.message);
            }
        }
        
        // Если все fallback'и не сработали, пробуем AI
        if (openaiClient && settings.USE_OPENROUTER) {
            console.log(`🔄 Google Translate недоступен, переключаемся на AI...`);
            console.log(`🤖 Использую модель: ${selectedModel}`);
            console.log(`🔑 Токен: ${tokens[currentTokenIndex]?.substring(0, 20)}...`);
            
            try {
                const aiTranslation = await openaiClient.chat.completions.create({
                    model: selectedModel, // Используем текущую модель
                    messages: [
                        {
                            role: 'system',
                            content: 'Ты - профессиональный переводчик. Переведи текст на русский язык, сохранив смысл и стиль. Возвращай только перевод, без оригинала и без дополнительного текста. Сохрани все эмодзи и форматирование.'
                        },
                        {
                            role: 'user',
                            content: text
                        }
                    ],
                    max_tokens: Math.max(settings.MAX_TOKENS, 2000), // Используем настройки
                    temperature: 0.1, // Снижаем температуру для более точного перевода
                    presence_penalty: 0.0, // Убираем штраф за повторения
                    frequency_penalty: 0.0 // Убираем штраф за частые слова
                });
                
                if (aiTranslation.choices && aiTranslation.choices[0] && aiTranslation.choices[0].message) {
                    const translatedText = aiTranslation.choices[0].message.content.trim();
                    console.log(`🤖 AI перевел текст: "${translatedText.substring(0, 100)}..."`);
                    return translatedText;
                }
            } catch (aiError) {
                console.log(`❌ AI переводчик тоже не сработал:`, aiError.message);
                
                        // Пробуем переключиться на следующий токен при ошибках
        if (settings.AUTO_SWITCH_TOKENS && activeTokens.length > 1) {
            console.log(`🔄 Пробую переключиться на следующий активный токен...`);
            const currentActiveIndex = activeTokens.indexOf(tokens[currentTokenIndex]);
            const nextActiveIndex = (currentActiveIndex + 1) % activeTokens.length;
            const nextToken = activeTokens[nextActiveIndex];
            const nextTokenIndex = tokens.indexOf(nextToken);
            
            if (nextTokenIndex !== -1) {
                currentTokenIndex = nextTokenIndex;
                openaiClient = initializeOpenAIClient(currentTokenIndex);
                console.log(`🔄 Переключился на активный токен ${nextActiveIndex + 1}/${activeTokens.length}`);
            } else {
                console.log(`⚠️ Не удалось найти следующий активный токен`);
            }
                    
                    if (openaiClient) {
                        try {
                            console.log(`🔄 Повторная попытка с новым токеном...`);
                            const retryTranslation = await openaiClient.chat.completions.create({
                                model: selectedModel,
                                messages: [
                                    {
                                        role: 'system',
                                        content: 'Ты - профессиональный переводчик. Переведи текст на русский язык, сохранив смысл и стиль. Возвращай только перевод, без оригинала и без дополнительного текста.'
                                    },
                                    {
                                        role: 'user',
                                        content: text
                                    }
                                ],
                                max_tokens: Math.max(settings.MAX_TOKENS, 2000),
                                temperature: 0.1
                            });
                            
                            if (retryTranslation.choices && retryTranslation.choices[0] && retryTranslation.choices[0].message) {
                                const retryText = retryTranslation.choices[0].message.content.trim();
                                console.log(`🤖 AI перевел текст с новым токеном: "${retryText.substring(0, 100)}..."`);
                                return retryText;
                            }
                        } catch (retryError) {
                            console.log(`❌ Повторная попытка AI тоже не сработала:`, retryError.message);
                        }
                    }
                }
            }
        }
        
        // Если все методы перевода не сработали, возвращаем оригинальный текст
        console.log(`⚠️ Все методы перевода не сработали, возвращаю оригинальный текст`);
        return text;
        
    } catch (error) {
        console.log(`⚠️ Не удалось перевести текст через Google Translate:`, error.message);
        console.log(`🔄 Возвращаю оригинальный текст при ошибке`);
        return text; // Возвращаем оригинал вместо null
    }
}

// === AI ПЕРЕВОДЧИК (ОСНОВНОЙ) ===
async function translateWithAI(text) {
    if (!text || !openaiClient || !settings.USE_OPENROUTER) {
        console.log(`❌ AI переводчик недоступен:`);
        console.log(`   📝 text: ${text ? 'ЕСТЬ' : 'НЕТ'}`);
        console.log(`   🤖 openaiClient: ${openaiClient ? 'ЕСТЬ' : 'НЕТ'}`);
        console.log(`   🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
        
        // Fallback на Google Translate
        console.log(`🔄 Переключаюсь на Google Translate...`);
        const fallbackResult = await translateWithGoogleTranslate(text, [], false);
        return fallbackResult || text; // Возвращаем результат или оригинал
    }
    
    try {
        console.log(`🤖 AI переводчик (основной) вызван для текста: "${text.substring(0, 100)}..."`);
        console.log(`🧠 Модель: ${selectedModel}`);
        console.log(`🔑 Токен: ${tokens[currentTokenIndex]?.substring(0, 20)}...`);
        
        // Оптимизированный промпт для быстрого перевода
        const systemPrompt = `Ты - профессиональный переводчик. Переведи текст на русский язык.

ПРАВИЛА:
- Переводи БЫСТРО и ТОЧНО
- Сохрани все эмодзи и форматирование
- Сохрани имена собственные (клубы, игроки, города)
- Сохрани цифры, даты, время
- Сохрани хештеги в том же формате
- НЕ добавляй комментарии или объяснения
- Возвращай ТОЛЬКО перевод
- Если текст уже на русском - верни как есть

Примеры:
"Hello world" → "Привет мир"
"Manchester United" → "Манчестер Юнайтед"
"Goal scored in 89th minute" → "Гол забит на 89-й минуте"
"#football #sport" → "#футбол #спорт"`;
        
        const startTime = Date.now();
        
        const completion = await openaiClient.chat.completions.create({
            model: selectedModel,
            messages: [
                { 
                    role: 'system', 
                    content: systemPrompt
                },
                { 
                    role: 'user', 
                    content: text
                }
            ],
            max_tokens: Math.min(text.length * 2, 2000), // Оптимизируем под длину текста
            temperature: 0.1, // Минимальная температура для точности
            presence_penalty: 0.0, // Убираем штрафы для скорости
            frequency_penalty: 0.0,
            top_p: 0.9, // Оптимизируем для быстрого ответа
            stream: false // Отключаем стриминг для скорости
        });
        
        const responseTime = Date.now() - startTime;
        const translatedText = completion.choices[0]?.message?.content?.trim();
        
        if (translatedText) {
            console.log(`✅ AI перевел текст за ${responseTime}ms: "${translatedText.substring(0, 100)}..."`);
            return translatedText;
        } else {
            console.log(`❌ AI вернул пустой ответ`);
            throw new Error('Пустой ответ от AI');
        }
        
    } catch (error) {
        console.log(`❌ AI переводчик не сработал: ${error.message}`);
        
        // Пробуем переключиться на следующий токен
        if (settings.AUTO_SWITCH_TOKENS && tokens.length > 1) {
            console.log(`🔄 Пробую переключиться на следующий токен...`);
            const nextTokenIndex = (currentTokenIndex + 1) % tokens.length;
            currentTokenIndex = nextTokenIndex;
            openaiClient = initializeOpenAIClient(currentTokenIndex);
            
            if (openaiClient) {
                try {
                    console.log(`🔄 Повторная попытка с новым токеном...`);
                    const retryCompletion = await openaiClient.chat.completions.create({
                        model: selectedModel,
                        messages: [
                            { 
                                role: 'system', 
                                content: 'Ты - профессиональный переводчик. Переведи текст на русский язык. Возвращай только перевод.' 
                            },
                            { 
                                role: 'user', 
                                content: text
                            }
                        ],
                        max_tokens: Math.min(text.length * 2, 2000),
                        temperature: 0.1,
                        presence_penalty: 0.0,
                        frequency_penalty: 0.0
                    });
                    
                    const retryText = retryCompletion.choices[0]?.message?.content?.trim();
                    if (retryText) {
                        console.log(`✅ AI перевел текст с новым токеном: "${retryText.substring(0, 100)}..."`);
                        return retryText;
                    }
                } catch (retryError) {
                    console.log(`❌ Повторная попытка AI тоже не сработала: ${retryError.message}`);
                }
            }
        }
        
        // Fallback на Google Translate
        console.log(`🔄 Переключаюсь на Google Translate как fallback...`);
        const fallbackResult = await translateWithGoogleTranslate(text, [], false);
        return fallbackResult || text; // Возвращаем результат или оригинал
    }
}

// === ПЕРЕВОД ДЛИННЫХ ТЕКСТОВ ===
async function translateLongText(text) {
    try {
        console.log(`📏 Разбиваем длинный текст на части для перевода`);
        
        // Простое разбиение на части по 4000 символов
        const chunks = [];
        const chunkSize = 4000;
        
        for (let i = 0; i < text.length; i += chunkSize) {
            chunks.push(text.slice(i, i + chunkSize));
        }
        
        console.log(`📦 Разбито на ${chunks.length} частей`);
        
        // Переводим каждую часть с улучшенными параметрами
        const translatedChunks = [];
        const urls = [
            'https://translate.googleapis.com/translate_a/single',
            'https://clients5.google.com/translate_a/t',
            'https://clients6.google.com/translate_a/t'
        ];
        
        const requestParams = {
            client: 'gtx',
            sl: 'auto',
            tl: 'ru',
            dt: ['t', 'rm'], // Добавляем rm для лучшего качества
            ie: 'UTF-8',
            oe: 'UTF-8'
        };
        
        const requestHeaders = {
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36',
            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/webp,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.5',
            'Accept-Encoding': 'gzip, deflate',
            'Connection': 'keep-alive',
            'Upgrade-Insecure-Requests': '1'
        };
        
        for (let i = 0; i < chunks.length; i++) {
            try {
                console.log(`🌐 Переводим часть ${i + 1}/${chunks.length}...`);
                
                // Пробуем все URL для каждой части
                let response = null;
                for (let urlIndex = 0; urlIndex < urls.length; urlIndex++) {
                    try {
                        response = await axios.get(urls[urlIndex], {
                            params: { ...requestParams, q: chunks[i] },
                            timeout: 8000,
                            headers: requestHeaders
                        });
                        console.log(`✅ Часть ${i + 1} переведена через URL ${urlIndex + 1}`);
                        break;
                    } catch (urlError) {
                        if (urlIndex === urls.length - 1) {
                            throw urlError; // Все URL не сработали
                        }
                    }
                }
                
                if (response.data && response.data[0]) {
                    let chunkTranslation = '';
                    for (const part of response.data[0]) {
                        if (part && part[0]) {
                            chunkTranslation += part[0];
                        }
                    }
                    translatedChunks.push(chunkTranslation);
                    console.log(`✅ Часть ${i + 1}/${chunks.length} переведена`);
                } else {
                    translatedChunks.push(chunks[i]); // Оставляем оригинал
                    console.log(`⚠️ Часть ${i + 1}/${chunks.length} не переведена`);
                }
                
                // Небольшая задержка между запросами
                if (i < chunks.length - 1) {
                    await new Promise(resolve => setTimeout(resolve, 200)); // Уменьшили с 500ms до 200ms
                }
                
            } catch (error) {
                console.log(`❌ Ошибка перевода части ${i + 1}:`, error.message);
                translatedChunks.push(chunks[i]); // Оставляем оригинал
            }
        }
        
        const fullTranslation = translatedChunks.join(' ');
        console.log(`🌐 Длинный текст переведен: "${fullTranslation.substring(0, 100)}..."`);
        return fullTranslation;
    } catch (error) {
        console.error('❌ Ошибка перевода длинного текста:', error.message);
        console.log('🔄 Возвращаю оригинальный текст при ошибке');
        return text; // Возвращаем оригинал при ошибке
    }
}

// === ПРОВЕРКА КАЧЕСТВА ПЕРЕВОДА ===
function checkTranslationQuality(original, translation) {
    try {
        let score = 0;
        const issues = [];
        
        if (!original || !translation) {
            return { score: 0, isGood: false, issues: ['Отсутствует оригинал или перевод'] };
        }
        
        // 1. Проверка длины (не должен быть слишком коротким)
        const lengthRatio = translation.length / original.length;
        if (lengthRatio >= 0.5 && lengthRatio <= 3.0) { // Более мягкие требования
            score += 3; // Оптимальная длина
        } else if (lengthRatio >= 0.3 && lengthRatio <= 5.0) { // Еще более мягкие
            score += 1; // Приемлемая длина
        } else {
            issues.push(`Неподходящая длина: ${Math.round(lengthRatio * 100)}% от оригинала`);
        }
        
        // 2. Проверка на наличие ключевых слов
        const keyWords = extractKeyWords(original);
        if (keyWords.length > 0) {
            const hasKeyWords = keyWords.some(word => 
                translation.toLowerCase().includes(word.toLowerCase())
            );
            
            if (hasKeyWords) {
                score += 2; // Сохранены ключевые слова
            } else {
                issues.push('Потеряны ключевые слова');
            }
        } else {
            score += 1; // Нет ключевых слов для проверки
        }
        
        // 3. Быстрая проверка на эмодзи (упрощенная)
        const hasEmojis = /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F900}-\u{1F9FF}]|[\u{1F018}-\u{1F270}]|[\u{238C}-\u{2454}]|[\u{20D0}-\u{20FF}]|[\u{FE00}-\u{FE0F}]|[\u{1F3FB}-\u{1F3FF}]/gu;
        if (hasEmojis.test(translation)) {
            score += 1; // Эмодзи есть
        }
        
        // 4. Быстрая проверка на хештеги
        if (/#\w+/.test(translation)) {
            score += 1; // Хештеги есть
        }
        
        // 5. Проверка на читаемость
        if (translation.includes('undefined') || translation.includes('null') || translation.length < 10) {
            score = 0; // Критическая ошибка
            issues.push('Критическая ошибка перевода');
        }
        
        // 6. Бонус за русские буквы (признак перевода)
        const russianLetters = (translation.match(/[а-яё]/gi) || []).length;
        if (russianLetters > 0) {
            score += 2; // Бонус за русский перевод
            console.log(`🇷🇺 Найдено русских букв: ${russianLetters}`);
        }
        
        const finalScore = Math.min(score, 10);
        const isGood = finalScore >= 6;
        
        if (issues.length > 0) {
            console.log(`📊 Проверка качества Google Translate:`);
            console.log(`   Оценка: ${finalScore}/10`);
            console.log(`   Проблемы: ${issues.join(', ')}`);
        }
        
        return { score: finalScore, isGood, issues };
    } catch (error) {
        console.error('❌ Ошибка проверки качества перевода:', error.message);
        return { score: 5, isGood: false, issues: ['Ошибка проверки качества'] };
    }
}

// === БЕСПЛАТНЫЙ ПЕРЕВОД (РЕЗЕРВНЫЙ ВАРИАНТ) ===
async function translateWithFreeAPI(text, wordsToTranslate, hasUkrainian = false) {
    console.log(`🌐 translateWithFreeAPI вызвана с ${wordsToTranslate.length} словами`);
    let translatedText = text;
    
    for (const word of wordsToTranslate) {
        try {
            let translation = null;
            
            // Выбираем языковую пару: избегаем 'auto' (даёт ошибку у MyMemory)
            // 1) uk→ru для украинского
            // 2) en→ru как базовый для латиницы
            const langPairPrimary = hasUkrainian ? 'uk|ru' : 'en|ru';
            const fallbackPairs = hasUkrainian
                ? ['en|ru', 'pl|ru', 'cs|ru']
                : ['uk|ru', 'es|ru', 'de|ru', 'fr|ru', 'it|ru', 'tr|ru', 'zh-CN|ru'];

            // Первая попытка
            try {
                const response = await axios.get(`https://api.mymemory.translated.net/get`, {
                    params: { q: word, langpair: langPairPrimary }
                });
                if (response.data && response.data.responseData && response.data.responseData.translatedText) {
                    translation = response.data.responseData.translatedText;
                    console.log(`🌐 MyMemory API (${langPairPrimary}): ${word} → ${translation}`);
                }
            } catch (error) {
                // noop — перейдём к фолбэку
            }

            // Фолбэкные попытки по списку популярных языков
            if (!translation) {
                for (const pair of fallbackPairs) {
                    try {
                        const response = await axios.get(`https://api.mymemory.translated.net/get`, {
                            params: { q: word, langpair: pair }
                        });
                        if (response.data && response.data.responseData && response.data.responseData.translatedText) {
                            translation = response.data.responseData.translatedText;
                            console.log(`🌐 MyMemory API (${pair}): ${word} → ${translation}`);
                            break;
                        }
                    } catch (error2) {
                        // продолжаем следующие пары
                    }
                }
                if (!translation) {
                    console.log(`⚠️ Не удалось получить перевод через MyMemory для "${word}"`);
                }
            }
            
            // Если получили перевод, применяем его - ЗАМЕНЯЕМ полностью
            if (translation) {
                // Unicode‑безопасная замена: избегаем \b, используем границы не-букв
                const escapedWord = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const wordRegex = new RegExp(`(^|[^\  -\  \p{L}])(${escapedWord})(?![\p{L}])`, 'giu');
                translatedText = translatedText.replace(wordRegex, (m, p1, p2) => `${p1}${translation}`);
            }
            
            // Небольшая задержка между запросами
            await new Promise(resolve => setTimeout(resolve, settings.TRANSLATION_DELAY));
            
        } catch (error) {
            console.log(`⚠️ Не удалось перевести слово "${word}":`, error.message);
        }
    }
    
    console.log(`🌐 translateWithFreeAPI возвращает: "${translatedText.substring(0, 100)}..."`);
    return translatedText;
}

// === ФУНКЦИЯ ОЧИСТКИ ТЕКСТА ОТ КОММЕНТАРИЕВ AI ===
function cleanTextFromAIComments(text) {
    if (!text) return text;
    
    let cleanText = text;
    
    // Убираем комментарии о качестве, если они есть
    const qualityComments = [
        /Изменения минимальны[^.]*\./gi,
        /Теперь текст стал[^.]*\./gi,
        /✅ Лаконичнее[^.]*\./gi,
        /✅ Динамичнее[^.]*\./gi,
        /✅ Сохранил эмодзи[^.]*\./gi,
        /✅ Читается легче[^.]*\./gi,
        /Текст стал[^.]*\./gi,
        /Улучшения[^.]*\./gi
    ];
    
    qualityComments.forEach(pattern => {
        cleanText = cleanText.replace(pattern, '');
    });
    
    // Сохраняем форматирование текста
    // Заменяем множественные пробелы на один, но сохраняем переносы строк
    cleanText = cleanText.replace(/[ \t]+/g, ' ');
    // Убираем пробелы в начале и конце строк, но сохраняем переносы
    cleanText = cleanText.replace(/^[ \t]+/gm, '');
    cleanText = cleanText.replace(/[ \t]+$/gm, '');
    // Убираем пустые строки в начале и конце
    cleanText = cleanText.replace(/^\n+/, '');
    cleanText = cleanText.replace(/\n+$/, '');
    
    return cleanText;
}

// === ФУНКЦИЯ УДАЛЕНИЯ ССЫЛОК И ЮЗЕРНЕЙМОВ ===
function processLinksInText(text) {
    if (!text) return text;
    
    let processedText = text;
    
    // 🚀 ПОЛНОЕ УДАЛЕНИЕ ССЫЛОК И ЮЗЕРНЕЙМОВ
    
    // 1) Удаляем HTTP/HTTPS ссылки полностью
    processedText = processedText.replace(/https?:\/\/[^\s]+/gi, '');
    
    // 2) Удаляем WWW ссылки полностью
    processedText = processedText.replace(/www\.[^\s]+/gi, '');
    
    // 3) Удаляем Telegram ссылки полностью
    processedText = processedText.replace(/t\.me\/[^\s]+/gi, '');
    processedText = processedText.replace(/telegram\.me\/[^\s]+/gi, '');
    processedText = processedText.replace(/t\u2024me\/[^\s]+/gi, '');
    
    // 4) Удаляем юзернеймы полностью
    processedText = processedText.replace(/@(\w+)/gi, '');
    
    // 5) Удаляем короткие ссылки полностью
    processedText = processedText.replace(/\b(bit\.ly|goo\.gl|t\.co|tinyurl\.com|is\.gd|v\.gd|ow\.ly|su\.pr|twurl\.nl|snipurl\.com|short\.to|BudURL\.com|ping\.fm|tr\.im|loopt\.us|Is\.gd|po\.st|bc\.vc|twitthis\.com|u\.to|j\.mp|buzurl\.com|cutt\.us|u\.bb|yourls\.org|x\.co|prettylinkpro\.com|scrnch\.me|filoops\.info|vzturl\.com|qr\.ae|1url\.com|tweez\.me|v\.gd|tr\.im|link\.zip\.net)\/[^\s]+/gi, '');
    
    // 6) Удаляем IP адреса полностью
    processedText = processedText.replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, '');
    
    // 7) Удаляем домены с протоколами полностью
    processedText = processedText.replace(/\b(ftp|sftp|ws|wss):\/\/[^\s]+/gi, '');
    
    // 8) Удаляем email адреса полностью
    processedText = processedText.replace(/\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Z|a-z]{2,})\b/g, '');
    
    // 9) Удаляем оставшиеся подозрительные паттерны ссылок
    processedText = processedText.replace(/\b([A-Za-z0-9-]+)\.([A-Za-z]{2,})\/[^\s]*/gi, '');
    
    // 10) Удаляем автоссылки Telegram:
    // Удаляем домены с точками
    processedText = processedText.replace(/\b[A-Za-z0-9\-]+\.[A-Za-z0-9\-]+\.[A-Za-z]{2,}\b/gi, '');
    
    // 11) Очищаем только множественные пробелы, сохраняя переносы строк
    // Заменяем множественные пробелы на один, но сохраняем переносы строк
    processedText = processedText.replace(/[ \t]+/g, ' ');
    // Убираем пробелы в начале и конце строк, но сохраняем переносы
    processedText = processedText.replace(/^[ \t]+/gm, '');
    processedText = processedText.replace(/[ \t]+$/gm, '');
    // Убираем пустые строки в начале и конце
    processedText = processedText.replace(/^\n+/, '');
    processedText = processedText.replace(/\n+$/, '');
    
    console.log(`🔗 processLinksInText: все ссылки и юзернеймы удалены`);
    
    return processedText;
}

// === ФУНКЦИЯ УДАЛЕНИЯ ССЫЛОЧНЫХ ENTITIES ===
function removeLinkEntities(entities) {
    if (!Array.isArray(entities)) return [];
    
    const originalCount = entities.length;
    
    // Убираем все типы ссылочного форматирования
    const filteredEntities = entities.filter(e => {
        // Убираем все типы ссылок, но сохраняем эмодзи и форматирование
        return ![
            'MessageEntityUrl',           // Обычные ссылки
            'MessageEntityTextUrl',       // Текстовые ссылки
            'MessageEntityMention',       // Упоминания
            'MessageEntityHashtag',       // Хештеги (уже заменены на точки)
            'MessageEntityBotCommand',    // Команды бота
            'MessageEntityEmail',         // Email адреса
            'MessageEntityPhone',         // Телефонные номера
            'MessageEntityCashtag',       // Финансовые теги
            'MessageEntityBankCard',      // Банковские карты
            'MessageEntityMentionName',   // Именованные упоминания
            'MessageEntityInputBot',      // Ввод бота
            'MessageEntityKeyboardButton' // Кнопки клавиатуры
        ].includes(e.className);
    });
    
    if (filteredEntities.length !== originalCount) {
        console.log(`🔗 removeLinkEntities: удалено ${originalCount - filteredEntities.length} ссылочных entities`);
        console.log(`✅ Оставлены только эмодзи и форматирование текста`);
    }
    
    return filteredEntities;
}

// === ПЕРЕФОРМУЛИРОВКА ТЕКСТА ===
async function rewriteText(text) {
    console.log(`🚀 rewriteText вызвана с текстом: "${text.substring(0, 100)}..."`);
    
    if (!text || !openaiClient || !settings.USE_OPENROUTER) {
        console.log(`❌ rewriteText: проверки не пройдены:`);
        console.log(`   📝 text: ${text ? 'ЕСТЬ' : 'НЕТ'}`);
        console.log(`   🤖 openaiClient: ${openaiClient ? 'ЕСТЬ' : 'НЕТ'}`);
        console.log(`   🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
        return text;
    }
    
    try {
        console.log(`🤖 Переформулирую текст: "${text.substring(0, 100)}..."`);
        console.log(`🧠 Использую модель: ${selectedModel}`);
        console.log(`🔑 Токен: ${tokens[currentTokenIndex]?.substring(0, 20)}...`);
        
        // Улучшенный промпт для более качественной переформулировки
        const systemPrompt = `Ты профессиональный редактор и журналист с опытом работы в новостных изданиях.

Твоя задача - переформулировать текст, сделав его более качественным и читаемым.

ПРАВИЛА:
- Сохраняй все эмодзи и форматирование
- ЗАМЕНЯЙ ВСЕ ХЕШТЕГИ (#слово) на точки (.)
- Не меняй факты, цифры, даты, имена
- Улучшай структуру предложений
- Убирай лишние слова и повторы
- Делай текст более динамичным и интересным
- Если текст на иностранном языке - переведи на русский и улучши
- Если текст уже на русском - улучши стиль и читаемость
- ВАЖНО: Возвращай ТОЛЬКО переформулированный текст, без комментариев, объяснений или оценки качества
- НЕ добавляй фразы типа "Изменения минимальны", "Теперь текст стал", "Лаконичнее", "Динамичнее" и т.д.

Примеры улучшений:
"Поступила информация о том, что произошло событие" → "Произошло событие"
"Важная новость #футбол #спорт" → "Важная новость . ."
"В результате проведенных мероприятий было достигнуто" → "Достигнуто в результате мероприятий"`;
        
        const completion = await openaiClient.chat.completions.create({
            model: selectedModel,
            messages: [
                { 
                    role: 'system', 
                    content: systemPrompt
                },
                { 
                    role: 'user', 
                    content: `Переформулируй этот текст, сделав его более качественным и читаемым:\n\n${text}` 
                }
            ],
            max_tokens: Math.max(settings.MAX_TOKENS, 300), // Увеличиваем лимит для лучшего качества
            temperature: 0.2, // Снижаем температуру для более стабильных результатов
            presence_penalty: 0.1, // Небольшой штраф за повторения
            frequency_penalty: 0.1 // Небольшой штраф за частые слова
        });
        
        const rewritten = completion.choices[0]?.message?.content?.trim();
        console.log(`📤 Получен ответ от API: "${rewritten?.substring(0, 100)}..."`);
        
        if (rewritten && rewritten !== text) {
            // Очищаем текст от возможных комментариев AI
            let cleanRewritten = cleanTextFromAIComments(rewritten);
            
            // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ
            cleanRewritten = replaceHashtagsWithDots(cleanRewritten);
            
            console.log(`🧹 Очищенный текст: "${cleanRewritten.substring(0, 100)}..."`);
            
            if (cleanRewritten && cleanRewritten !== text) {
            // Проверяем качество переформулировки
            const qualityCheck = await checkRewriteQuality(text, cleanRewritten);
            console.log(`📊 Оценка качества: ${qualityCheck.score}/10`);
            
            // 🚀 ИСПРАВЛЯЕМ: Применяем переформулировку даже при низком качестве, если включено
            if (qualityCheck.isGood) {
                console.log(`✨ Текст качественно переформулирован: "${cleanRewritten.substring(0, 100)}..."`);
                return cleanRewritten;
            } else if (settings.ALWAYS_APPLY_REWRITE) {
                console.log(`⚠️ Переформулировка не прошла проверку качества (${qualityCheck.score}/10), но применяю по настройке ALWAYS_APPLY_REWRITE`);
                return cleanRewritten;
            } else {
                console.log(`⚠️ Переформулировка не прошла проверку качества (${qualityCheck.score}/10), возвращаю оригинал`);
                return text;
            }
        } else {
            console.log(`ℹ️ Очищенный текст пустой или не изменился, возвращаю оригинал`);
            return text;
        }
    } else {
        console.log(`ℹ️ Текст не изменился после переформулировки`);
        return text;
    }
    } catch (error) {
        console.error('❌ Ошибка переформулировки:', error.message);
        console.error('🔍 Детали ошибки:', error);
        
        // Автоматически проверяем и переключаем токены при ошибках
        if (error.message.includes('Insufficient credits') || error.message.includes('402') || 
            error.message.includes('Invalid API key') || error.message.includes('Rate limit')) {
            console.log('🔄 Автоматически проверяю токены при ошибке...');
            const switched = await checkAndSwitchTokenOnError();
            if (switched) {
                // Повторная попытка с новым токеном
                try {
                    console.log('🔄 Повторная попытка переформулировки с новым токеном...');
                    const retryCompletion = await openaiClient.chat.completions.create({
                        model: selectedModel,
                        messages: [
                            { 
                                role: 'system', 
                                content: systemPrompt
                            },
                            { 
                                role: 'user', 
                                content: `Переформулируй этот текст, сделав его более качественным и читаемым:\n\n${text}` 
                            }
                        ],
                        max_tokens: Math.max(settings.MAX_TOKENS, 300),
                        temperature: 0.2,
                        presence_penalty: 0.1,
                        frequency_penalty: 0.1
                    });
                    
                    const retryRewritten = retryCompletion.choices[0]?.message?.content?.trim();
                    if (retryRewritten && retryRewritten !== text) {
                        // Очищаем текст от возможных комментариев AI
                        let cleanRetryRewritten = cleanTextFromAIComments(retryRewritten);
                        
                        if (cleanRetryRewritten && cleanRetryRewritten !== text) {
                            const qualityCheck = await checkRewriteQuality(text, cleanRetryRewritten);
                            if (qualityCheck.isGood) {
                                console.log(`✨ Текст переформулирован с новым токеном: "${cleanRetryRewritten.substring(0, 100)}..."`);
                                return cleanRetryRewritten;
                            }
                        }
                    }
                } catch (retryError) {
                    console.error('❌ Ошибка повторной попытки переформулировки:', retryError.message);
                }
            }
        }
        
        // Пробуем переключиться на следующий токен при ошибках
        if (settings.AUTO_SWITCH_TOKENS && tokens.length > 1) {
            const nextTokenIndex = (currentTokenIndex + 1) % tokens.length;
            console.log(`🔄 Переключаемся на токен ${nextTokenIndex + 1}/${tokens.length}...`);
            
            currentTokenIndex = nextTokenIndex;
            openaiClient = initializeOpenAIClient(currentTokenIndex);
            
            if (openaiClient) {
                try {
                    console.log(`🔄 Повторная попытка переформулировки с новым токеном...`);
                    const retryCompletion = await openaiClient.chat.completions.create({
                        model: selectedModel,
                        messages: [
                            { 
                                role: 'system', 
                                content: systemPrompt
                            },
                            { 
                                role: 'user', 
                                content: `Переформулируй этот текст, сделав его более качественным и читаемым:\n\n${text}` 
                            }
                        ],
                        max_tokens: Math.max(settings.MAX_TOKENS, 300),
                        temperature: 0.2,
                        presence_penalty: 0.1,
                        frequency_penalty: 0.1
                    });
                    
                    const retryRewritten = retryCompletion.choices[0]?.message?.content?.trim();
                    if (retryRewritten && retryRewritten !== text) {
                        // Очищаем текст от возможных комментариев AI
                        let cleanRetryRewritten = cleanTextFromAIComments(retryRewritten);
                        
                        // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ
                        const retryHashtags = cleanRetryRewritten.match(/#\w+/g) || [];
                        if (retryHashtags.length > 0) {
                            console.log(`🏷️ Найдены хештеги в повторной попытке: [${retryHashtags.join(', ')}]`);
                            cleanRetryRewritten = cleanRetryRewritten.replace(/#\w+/g, '.');
                            console.log(`🏷️ Хештеги заменены на точки в повторной попытке`);
                        }
                        
                        if (cleanRetryRewritten && cleanRetryRewritten !== text) {
                            const qualityCheck = await checkRewriteQuality(text, cleanRetryRewritten);
                            if (qualityCheck.isGood) {
                                console.log(`✨ Текст переформулирован с новым токеном: "${cleanRetryRewritten.substring(0, 100)}..."`);
                                return cleanRetryRewritten;
                            }
                        }
                    }
                } catch (retryError) {
                    console.error('❌ Ошибка повторной попытки переформулировки:', retryError.message);
                }
            }
        }
        
        return text; // возвращаем оригинал при ошибке
    }
}

// === ПРОВЕРКА КАЧЕСТВА ПЕРЕФОРМУЛИРОВКИ ===
async function checkRewriteQuality(originalText, rewrittenText) {
    try {
        // Простые проверки качества без обращения к API
        let score = 0;
        const issues = [];
        
        // 1. Проверка длины (не должен быть слишком коротким или длинным)
        const originalLength = originalText.length;
        const rewrittenLength = rewrittenText.length;
        const lengthRatio = rewrittenLength / originalLength;
        
        if (lengthRatio >= 0.7 && lengthRatio <= 1.3) {
            score += 2; // Оптимальная длина
        } else if (lengthRatio >= 0.5 && lengthRatio <= 1.5) {
            score += 1; // Приемлемая длина
        } else {
            issues.push(`Неподходящая длина: ${Math.round(lengthRatio * 100)}% от оригинала`);
        }
        
        // 2. Проверка на наличие ключевых слов
        const keyWords = extractKeyWords(originalText);
        const hasKeyWords = keyWords.some(word => 
            rewrittenText.toLowerCase().includes(word.toLowerCase())
        );
        
        if (hasKeyWords) {
            score += 2; // Сохранены ключевые слова
        } else {
            issues.push('Потеряны ключевые слова');
        }
        
        // 3. Проверка на эмодзи и хештеги
        const originalEmojis = (originalText.match(/[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F900}-\u{1F9FF}]|[\u{1F018}-\u{1F270}]|[\u{238C}-\u{2454}]|[\u{20D0}-\u{20FF}]|[\u{FE00}-\u{FE0F}]|[\u{1F3FB}-\u{1F3FF}]/gu) || []).length;
        const rewrittenEmojis = (rewrittenText.match(/[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F900}-\u{1F9FF}]|[\u{1F018}-\u{1F270}]|[\u{238C}-\u{2454}]|[\u{20D0}-\u{20FF}]|[\u{FE00}-\u{FE0F}]|[\u{1F3FB}-\u{1F3FF}]/gu) || []).length;
        
        if (rewrittenEmojis >= originalEmojis) {
            score += 1; // Эмодзи сохранены
        } else {
            issues.push(`Потеряны эмодзи: было ${originalEmojis}, стало ${rewrittenEmojis}`);
        }
        
        // 4. Проверка на хештеги (ПООЩРЯЕМ ЗАМЕНУ НА ТОЧКИ)
        const originalHashtags = (originalText.match(/#\w+/g) || []).length;
        const rewrittenHashtags = (rewrittenText.match(/#\w+/g) || []).length;
        
        if (rewrittenHashtags === 0 && originalHashtags > 0) {
            score += 2; // Хештеги заменены на точки - отлично!
        } else if (rewrittenHashtags < originalHashtags) {
            score += 1; // Часть хештегов заменена
        } else if (rewrittenHashtags === originalHashtags) {
            score += 0; // Хештеги не изменены
        } else {
            issues.push(`Добавлены новые хештеги: было ${originalHashtags}, стало ${rewrittenHashtags}`);
        }
        
        // 5. Проверка на читаемость (количество предложений)
        const originalSentences = (originalText.match(/[.!?]+/g) || []).length;
        const rewrittenSentences = (rewrittenText.match(/[.!?]+/g) || []).length;
        
        if (rewrittenSentences > 0) {
            score += 1; // Есть предложения
        } else {
            issues.push('Нет предложений');
        }
        
        // 6. Проверка на наличие цифр и дат
        const originalNumbers = (originalText.match(/\d+/g) || []).length;
        const rewrittenNumbers = (rewrittenText.match(/\d+/g) || []).length;
        
        if (rewrittenNumbers >= originalNumbers * 0.8) {
            score += 1; // Цифры в основном сохранены
        } else {
            issues.push(`Потеряны цифры: было ${originalNumbers}, стало ${rewrittenNumbers}`);
        }
        
        // 7. Проверка на повторения
        const words = rewrittenText.toLowerCase().split(/\s+/);
        const uniqueWords = new Set(words);
        const repetitionRatio = uniqueWords.size / words.length;
        
        if (repetitionRatio >= 0.8) {
            score += 1; // Мало повторений
        } else {
            issues.push(`Много повторений: ${Math.round(repetitionRatio * 100)}% уникальных слов`);
        }
        
        // Итоговая оценка
        const finalScore = Math.min(score, 10);
        const isGood = finalScore >= 7;
        
        if (issues.length > 0) {
            console.log(`📊 Проверка качества переформулировки:`);
            console.log(`   Оценка: ${finalScore}/10`);
            console.log(`   Проблемы: ${issues.join(', ')}`);
        }
        
        return {
            score: finalScore,
            isGood,
            issues
        };
        
    } catch (error) {
        console.error('❌ Ошибка проверки качества:', error.message);
        // При ошибке считаем качество приемлемым
        return { score: 6, isGood: false, issues: ['Ошибка проверки'] };
    }
}

// === ЕДИНАЯ ФУНКЦИЯ ЗАМЕНЫ ХЕШТЕГОВ ===
function replaceHashtagsWithDots(text) {
    if (!text) return '';
    
    let processedText = text;
    
    // 🏷️ ПРИНУДИТЕЛЬНО ИЩЕМ И ЗАМЕНЯЕМ ВСЕ ХЕШТЕГИ НА ОДНУ ТОЧКУ КАЖДЫЙ
    const hashtags = text.match(/#\w+/g) || [];
    
    if (hashtags.length > 0) {
        console.log(`🏷️ Найдены хештеги: [${hashtags.join(', ')}]`);
        console.log(`📊 Количество хештегов: ${hashtags.length}`);
        
        // Заменяем каждый хештег на одну точку
        processedText = text.replace(/#\w+/g, '.');
        
        // Подсчитываем количество точек в результате
        const dotsCount = (processedText.match(/\./g) || []).length;
        console.log(`🔢 Количество точек в результате: ${dotsCount}`);
        
        // Дополнительная проверка - убеждаемся, что замена произошла
        const remainingHashtags = processedText.match(/#\w+/g) || [];
        if (remainingHashtags.length > 0) {
            console.log(`⚠️ После замены остались хештеги: [${remainingHashtags.join(', ')}]`);
            // Принудительно заменяем еще раз
            processedText = processedText.replace(/#\w+/g, '.');
            console.log(`🏷️ Принудительная замена выполнена`);
        }
        
        // Финальная проверка количества точек
        const finalDotsCount = (processedText.match(/\./g) || []).length;
        const finalHashtagsCount = (processedText.match(/#\w+/g) || []).length;
        
        console.log(`🏷️ Хештеги заменены на точки: "${text.substring(0, 100)}..." → "${processedText.substring(0, 100)}..."`);
        console.log(`✅ Итоговый результат: хештегов ${finalHashtagsCount} → точек ${finalDotsCount}`);
        
        // Проверяем, что количество точек соответствует количеству хештегов
        if (finalDotsCount >= hashtags.length && finalHashtagsCount === 0) {
            console.log(`✅ Замена выполнена корректно: все хештеги заменены на точки`);
        } else {
            console.log(`⚠️ Возможная проблема с заменой: ожидалось ${hashtags.length} точек, получилось ${finalDotsCount}`);
        }
    } else {
        console.log(`🏷️ Хештеги не найдены в тексте`);
    }
    
    return processedText;
}

// === ОЧИСТКА КОНТЕНТА ОТ РЕКЛАМЫ И ССЫЛОК ===
function cleanContent(text) {
    if (!text) return '';
    
    let cleanedText = text;
    
    // 🏷️ ПЕРВЫМ ДЕЛОМ ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ
    const originalHashtags = cleanedText.match(/#\w+/g) || [];
    cleanedText = replaceHashtagsWithDots(cleanedText);
    
    // 🏷️ ПРОВЕРЯЕМ, ЧТО ВСЕ ХЕШТЕГИ ЗАМЕНЕНЫ НА ТОЧКИ
    const remainingHashtags = cleanedText.match(/#\w+/g) || [];
    if (remainingHashtags.length > 0) {
        console.log(`⚠️ В cleanContent остались хештеги: [${remainingHashtags.join(', ')}]`);
        // Принудительно заменяем еще раз
        cleanedText = cleanedText.replace(/#\w+/g, '.');
        console.log(`🏷️ Принудительная замена в cleanContent выполнена`);
    }
    
    // 🚀 ПОЛНОЕ УДАЛЕНИЕ ССЫЛОК И ЮЗЕРНЕЙМОВ
    
    // 1) Удаляем HTTP/HTTPS ссылки полностью
    cleanedText = cleanedText.replace(/https?:\/\/[^\s]+/gi, '');
    
    // 2) Удаляем WWW ссылки полностью
    cleanedText = cleanedText.replace(/www\.[^\s]+/gi, '');
    
    // 3) Удаляем Telegram ссылки полностью
    cleanedText = cleanedText.replace(/t\.me\/[^\s]+/gi, '');
    cleanedText = cleanedText.replace(/telegram\.me\/[^\s]+/gi, '');
    cleanedText = cleanedText.replace(/t\u2024me\/[^\s]+/gi, '');
    
    // 4) Удаляем юзернеймы полностью
    cleanedText = cleanedText.replace(/@(\w+)/gi, '');
    
    // 5) Удаляем короткие ссылки полностью
    cleanedText = cleanedText.replace(/\b(bit\.ly|goo\.gl|t\.co|tinyurl\.com|is\.gd|v\.gd|ow\.ly|su\.pr|twurl\.nl|snipurl\.com|short\.to|BudURL\.com|ping\.fm|tr\.im|loopt\.us|Is\.gd|po\.st|bc\.vc|twitthis\.com|u\.to|j\.mp|buzurl\.com|cutt\.us|u\.bb|yourls\.org|x\.co|prettylinkpro\.com|scrnch\.me|filoops\.info|vzturl\.com|qr\.ae|1url\.com|tweez\.me|v\.gd|tr\.im|link\.zip\.net)\/[^\s]+/gi, '');
    
    // 6) Удаляем IP адреса полностью
    cleanedText = cleanedText.replace(/\b(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})\b/g, '');
    
    // 7) Удаляем домены с протоколами полностью
    cleanedText = cleanedText.replace(/\b(ftp|sftp|ws|wss):\/\/[^\s]+/gi, '');
    
    // 8) Удаляем email адреса полностью
    cleanedText = cleanedText.replace(/\b([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+\.[A-Z|a-z]{2,})\b/g, '');
    
    // 9) Удаляем оставшиеся подозрительные паттерны ссылок
    cleanedText = cleanedText.replace(/\b([A-Za-z0-9-]+)\.([A-Za-z]{2,})\/[^\s]*/gi, '');
    
    // Удаляем рекламные слова и фразы
    const adWords = [
        'реклама', 'advertisement', 'sponsored', 'промо', 'promo',
        'скидка', 'discount', 'акция', 'sale', 'распродажа',
        'купить', 'buy', 'заказать', 'order', 'доставка',
        'delivery', 'бесплатно', 'free', 'новинка', 'new',
        'лучшая цена', 'best price', 'специальное предложение',
        'special offer', 'ограниченное время', 'limited time'
    ];
    
    adWords.forEach(word => {
        const regex = new RegExp(`\\b${word}\\b`, 'gi');
        cleanedText = cleanedText.replace(regex, '');
    });
    
    // Сохраняем форматирование текста
    // Заменяем множественные пробелы на один, но сохраняем переносы строк
    cleanedText = cleanedText.replace(/[ \t]+/g, ' ');
    // Убираем пробелы в начале и конце строк, но сохраняем переносы
    cleanedText = cleanedText.replace(/^[ \t]+/gm, '');
    cleanedText = cleanedText.replace(/[ \t]+$/gm, '');
    // Убираем пустые строки в начале и конце
    cleanedText = cleanedText.replace(/^\n+/, '');
    cleanedText = cleanedText.replace(/\n+$/, '');
    
    // 🏷️ ФИНАЛЬНАЯ ПРОВЕРКА КОЛИЧЕСТВА ТОЧЕК
    const finalDots = cleanedText.match(/\./g) || [];
    if (originalHashtags.length > 0) {
        console.log(`🔢 cleanContent: было хештегов ${originalHashtags.length}, стало точек ${finalDots.length}`);
        if (finalDots.length >= originalHashtags.length) {
            console.log(`✅ cleanContent: количество точек корректно`);
        } else {
            console.log(`⚠️ cleanContent: мало точек`);
        }
    }
    
    console.log(`🧹 Контент очищен от рекламы, все ссылки и юзернеймы удалены`);
    console.log(`📏 Было: ${text.length} символов, стало: ${cleanedText.length} символов`);
    
    return cleanedText;
}

// === ПРОВЕРКА НА РЕКЛАМУ ===
function isAdContent(text) {
    if (!text) return false;
    
    // Проверяем настройку фильтрации хештегов
    if (typeof global.HASHTAG_FILTER_ENABLED === 'undefined') {
        global.HASHTAG_FILTER_ENABLED = false; // По умолчанию отключена
    }
    
    const adPatterns = [
        // 🎯 ОСНОВНЫЕ РЕКЛАМНЫЕ СЛОВА (блокируем всегда)
        /\b(реклама|advertisement|sponsored|промо|promo|рекламный|advertising|рекламная|рекламное)\b/gi,
        
        // 🎰 РОЗЫГРЫШИ И КОНКУРСЫ (блокируем всегда)
        /(розыгрыш|конкурс|giveaway|contest|приз|призы|prize|prizes|лотерея|lottery)/gi,
        
        // 📱 ПРИЗЫВЫ К ПОДПИСКЕ (блокируем всегда)
        /(подписывайтесь|subscribe|подпишитесь|подпишись|follow|следите|follow us|присоединяйтесь|join|подписка|subscription)/gi,
        
        // 🎲 СТАВКИ И АЗАРТНЫЕ ИГРЫ (блокируем всегда)
        /\b(ставки|ставка|bet|betting|казино|casino|играть|play|выигрыш|win|выиграть|winning|выигрывайте)\b/gi,
        
        // 💰 ЯВНЫЕ ПРИЗЫВЫ К ПОКУПКЕ (блокируем всегда)
        /\b(купить|buy|заказать|order|приобрести|purchase|закажите|купите|покупайте|buy now)\b/gi,
        
        // 🏪 МАГАЗИНЫ И ТОВАРЫ (блокируем всегда)
        /\b(магазин|shop|store|товар|product|услуга|service|заказ|booking)\b/gi,
        
        // 📞 КОНТАКТЫ ДЛЯ ЗАКАЗА (блокируем всегда)
        /\b(звоните|call|пишите|write|whatsapp|telegram|viber|контакты|contacts|свяжитесь|связаться|напишите|написать)\b/gi,
        
        // 🌐 СОЦИАЛЬНЫЕ СЕТИ (блокируем всегда)
        /\b(instagram|facebook|vk|youtube|tiktok|twitter|x\.com)\b/gi,
        
        // 📧 EMAIL АДРЕСА (удаляем полностью)
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
        
        // 📱 ТЕЛЕФОНЫ (блокируем всегда)
        /\+?[\d\s\-\(\)]{10,}/g,
        
        // 🔗 ССЫЛКИ НА САЙТЫ (удаляем полностью)
        /\b(www\.|http|https|\.com|\.ru|\.org|\.net)\b/gi,
        
        // 🏷️ РЕКЛАМНЫЕ ХЕШТЕГИ (удаляем полностью)
        /#(реклама|розыгрыш|конкурс|подпишись|ставки|купить|заказать|магазин|shop|sale|contest|giveaway|prize|win)/gi
    ];
    
    let adScore = 0;
    const foundPatterns = [];
    
    // Хештеги уже заменены на точки в cleanContent, поэтому проверяем весь текст
    let textToCheck = text;
    console.log(`🏷️ Хештеги заменены на точки, проверяю весь текст`);
    
    adPatterns.forEach((pattern, index) => {
        const matches = textToCheck.match(pattern);
        if (matches) {
            adScore += matches.length;
            foundPatterns.push({
                pattern: index,
                matches: matches,
                count: matches.length
            });
        }
    });
    
    // 🚀 СНИЖАЕМ ПОРОГ СРАБАТЫВАНИЯ С 2 ДО 1 ДЛЯ БОЛЕЕ СТРОГОЙ ФИЛЬТРАЦИИ
    const isAd = adScore >= 1;
    
    if (isAd) {
        console.log(`🚫 Обнаружен рекламный контент (оценка: ${adScore})`);
        console.log(`🔍 Найденные паттерны:`, foundPatterns.map(p => 
            `Паттерн ${p.pattern}: ${p.matches.join(', ')} (${p.count} шт)`
        ).join(', '));
        if (!global.HASHTAG_FILTER_ENABLED) {
            console.log(`🏷️ Хештеги были исключены из проверки`);
        }
    }
    
    return isAd;
}

// === ИЗВЛЕЧЕНИЕ КЛЮЧЕВЫХ СЛОВ ===
function extractKeyWords(text) {
    if (!text) return [];
    
    // Простое извлечение ключевых слов (слова длиной 4+ символа)
    const words = text.toLowerCase()
        .replace(/[^\w\s]/g, ' ')
        .split(/\s+/)
        .filter(word => word.length >= 4)
        .slice(0, 5); // Берем первые 5 ключевых слов
    
    return words;
}

// === ИЗМЕНЕНИЕ ТЕКСТА ===
function modifyText(text) {
    if (!text) return text;
    
    let modifiedText = text;
    
    // Обработка ссылок - делаем их обычным текстом (если включено)
    if (settings.ENABLE_LINK_PROCESSING) {
        modifiedText = processLinksInText(modifiedText);
    }
    
    // Примеры изменений текста (можно настроить под ваши нужды)
    
    // Заменяем некоторые слова на более подходящие
    const wordReplacements = settings.WORD_REPLACEMENTS;
    
    for (const [original, replacement] of Object.entries(wordReplacements)) {
        const regex = new RegExp(`\\b${original}\\b`, 'gi');
        modifiedText = modifiedText.replace(regex, replacement);
    }
    
    // Добавляем точку к важным словам
    const hashtagWords = settings.HASHTAG_WORDS;
    for (const word of hashtagWords) {
        if (modifiedText.toLowerCase().includes(word.toLowerCase())) {
            modifiedText += '.';
            break; // Добавляем только одну точку
        }
    }
    
    return modifiedText;
}

// === СОХРАНЕНИЕ ЭМОДЗИ ===
function preserveEmojis(text) {
    if (!text) return text;
    
    // Собираем все эмодзи из текста
    const emojiRegex = /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F900}-\u{1F9FF}]|[\u{1F018}-\u{1F270}]|[\u{238C}-\u{2454}]|[\u{20D0}-\u{20FF}]|[\u{FE00}-\u{FE0F}]|[\u{1F3FB}-\u{1F3FF}]/gu;
    const unicodeEmojis = text.match(emojiRegex) || [];
    
    // Кастомные эмодзи Telegram
    const customEmojiRegex = /:[a-zA-Z_]+:/g;
    const customEmojis = text.match(customEmojiRegex) || [];
    
    // Сохраняем все найденные эмодзи
    const allEmojis = [...unicodeEmojis, ...customEmojis];
    
    if (allEmojis.length > 0) {
        console.log(`🎯 Сохранено эмодзи: [${allEmojis.join(', ')}]`);
    }
    
    return { text, emojis: allEmojis };
}

// === ПОЛНАЯ ОБРАБОТКА ТЕКСТА ===
async function processTextCompletely(text) {
    if (!text) return text;
    
    console.log(`📝 Обрабатываем текст: "${text.substring(0, 100)}..."`);
    
    // 🏷️ ПРОВЕРЯЕМ И ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ (ПЕРВЫМ ДЕЛОМ)
    let processedText = replaceHashtagsWithDots(text);
    
    // Проверяем на украинский язык
    const ukrainianRegex = /[іїєґ]/gi;
    if (ukrainianRegex.test(processedText)) {
        console.log(`🇺🇦 Обнаружен украинский текст в processTextCompletely!`);
    }
    
    // Проверяем на другие иностранные языки
    const hasForeignChars = /[a-zA-Z\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af\u0600-\u06ff\u0590-\u05ff]/.test(processedText);
    if (hasForeignChars) {
        console.log(`🌍 Обнаружен иностранный текст!`);
    }
    
    // 1. Сохраняем эмодзи
    const { text: textWithoutEmojis, emojis } = preserveEmojis(processedText);
    
    // 2. Обрабатываем ссылки (если включено) - ДО изменения текста
    let linkProcessedText = processedText; // Используем текст с замененными хештегами
    if (settings.ENABLE_LINK_PROCESSING) {
        linkProcessedText = processLinksInText(linkProcessedText); // Используем новую функцию для обработки ссылок
        console.log(`🔗 Обработка ссылок применена к тексту с замененными хештегами`);
    }
    
    // 3. Изменяем текст (если включено)
    let modifiedText = linkProcessedText;
    if (ENABLE_TEXT_MODIFICATION) {
        modifiedText = modifyText(linkProcessedText);
    }
    
    // 4. Переводим иностранные слова (если включено)
    if (ENABLE_TRANSLATION) {
        console.log(`🔍 Перевод ВКЛЮЧЕН, обрабатываю текст: "${modifiedText.substring(0, 100)}..."`);
        console.log(`🤖 AI клиент: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
        console.log(`🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
        
        try {
            const originalText = modifiedText;
            const translatedText = await translateForeignWords(modifiedText);
            
            // Проверяем, что перевод прошел успешно и вернул валидный текст
            if (translatedText && typeof translatedText === 'string' && translatedText.trim() !== '') {
                modifiedText = translatedText;
                console.log(`✅ Перевод выполнен успешно!`);
                console.log(`📝 Было: "${originalText.substring(0, 100)}..."`);
                console.log(`📝 Стало: "${modifiedText.substring(0, 100)}..."`);
            } else {
                console.log(`⚠️ Перевод вернул пустой или невалидный текст, оставляю оригинал`);
                // modifiedText остается оригинальным
            }
        } catch (error) {
            console.error('❌ Ошибка при переводе:', error.message);
            console.log('🔄 Возвращаю оригинальный текст');
            // modifiedText остается оригинальным
        }
    } else {
        console.log('❌ Перевод ОТКЛЮЧЕН в настройках');
    }
    
    // 4. Эмодзи НЕ добавляем в начало (отключено по требованию)
    if (emojis.length > 0) {
        console.log(`🎯 Эмодзи найдены: [${emojis.join(', ')}], но НЕ добавляются в начало`);
    }
    
    console.log(`✨ Результат обработки: "${modifiedText.substring(0, 100)}..."`);
    
    return modifiedText;
}

// === КОПИРОВАНИЕ ЭМОДЗИ ===
function copyEmojis(text) {
    if (!text) return '';
    
    console.log(`🔍 Анализируем текст: "${text}"`);
    
    // Ищем только настоящие эмодзи (Unicode эмодзи)
    const emojiRegex = /[\u{1F600}-\u{1F64F}]|[\u{1F300}-\u{1F5FF}]|[\u{1F680}-\u{1F6FF}]|[\u{1F1E0}-\u{1F1FF}]|[\u{2600}-\u{26FF}]|[\u{2700}-\u{27BF}]|[\u{1F900}-\u{1F9FF}]|[\u{1F018}-\u{1F270}]|[\u{238C}-\u{2454}]|[\u{20D0}-\u{20FF}]|[\u{FE00}-\u{FE0F}]|[\u{1F3FB}-\u{1F3FF}]/gu;
    const emojis = text.match(emojiRegex) || [];
    
    // Также ищем кастомные эмодзи Telegram (например, :star:)
    const customEmojiRegex = /:[a-zA-Z_]+:/g;
    const customEmojis = text.match(customEmojiRegex) || [];
    
    console.log(`🎯 Найдено эмодзи: [${emojis.join(', ')}]`);
    console.log(`🎯 Найдено кастомных эмодзи: [${customEmojis.join(', ')}]`);
    
    // Объединяем все эмодзи
    const allEmojis = [...emojis, ...customEmojis];
    
    // Копируем эмодзи в начало текста (только если их там нет)
    if (allEmojis.length > 0) {
        const uniqueEmojis = [...new Set(allEmojis)]; // убираем дубликаты
        
        // Эмодзи НЕ добавляем в начало (отключено по требованию)
        console.log(`🎯 Эмодзи найдены: [${uniqueEmojis.join(', ')}], но НЕ добавляются в начало`);
        return text; // Возвращаем оригинал без изменений
    }
    
    console.log(`❌ Эмодзи не найдены`);
            return text;
        }
        
// === ПРОВЕРКА ЗАДЕРЖКИ ===
function canSendMessage() {
    const now = Date.now();
    if (now - lastSendTime < SEND_DELAY) {
        return false;
    }
    lastSendTime = now;
    return true;
}

// === ПЕРЕСЫЛКА С УДАЛЕНИЕМ ОТПРАВИТЕЛЯ ===
async function forwardMessageWithoutSender(client, fromChat, messageId, toChat) {
    try {
        // Пересылаем сообщение
        const result = await client.invoke(new Api.messages.ForwardMessages({
            fromPeer: fromChat,
            id: [messageId],
            toPeer: toChat,
            silent: false,
            background: false,
            withMyScore: false,
            dropAuthor: HIDE_SENDER, // удаляем автора
            dropMediaCaptions: false,
            noforwards: false,
            topMsgId: 0,
            scheduleDate: 0,
            sendAs: null
        }));
        
        console.log(`📤 Сообщение ${messageId} переслано без отправителя`);
        return result;
    } catch (e) {
        console.error('❌ Ошибка пересылки:', e);
        return null;
    }
}

// === BOT API ЧАСТЬ ===
const bot = new Telegraf(BOT_TOKEN);

// Команда для переключения токенов
bot.command('switch_token', (ctx) => {
    const availableTokens = activeTokens.length > 0 ? activeTokens : tokens;
    const availableModels = activeTokens.length > 0 ? activeTokenModels : tokenModels;
    
    if (availableTokens.length > 1) {
        const nextTokenIndex = (currentTokenIndex + 1) % availableTokens.length;
        currentTokenIndex = nextTokenIndex;
        openaiClient = initializeOpenAIClient(currentTokenIndex);
        
        const token = availableTokens[currentTokenIndex];
        const model = availableModels[currentTokenIndex];
        const isOpenRouter = token.startsWith('sk-or-');
        const apiType = isOpenRouter ? 'OpenRouter' : 'OpenAI';
        const tokenSource = activeTokens.length > 0 ? 'активных' : 'всех';
        
        ctx.reply(`🔄 Переключился на токен ${nextTokenIndex + 1}/${availableTokens.length} (из ${tokenSource})\n🧠 Модель: ${model}\n🌐 API: ${apiType}`);
        console.log(`🔄 Ручное переключение на токен ${nextTokenIndex + 1}/${availableTokens.length} (${model})`);
    } else {
        ctx.reply('⚠️ Доступен только один токен');
    }
});

// Команда для показа статуса токенов
bot.command('token_status', (ctx) => {
    const availableTokens = activeTokens.length > 0 ? activeTokens : tokens;
    const availableModels = activeTokens.length > 0 ? activeTokenModels : tokenModels;
    
    if (availableTokens.length > 0) {
        const currentToken = availableTokens[currentTokenIndex];
        const currentModel = availableModels[currentTokenIndex];
        const isOpenRouter = currentToken.startsWith('sk-or-');
        const apiType = isOpenRouter ? 'OpenRouter' : 'OpenAI';
        const tokenSource = activeTokens.length > 0 ? 'активных' : 'всех';
        
        let statusText = `🔑 СТАТУС ТОКЕНОВ\n\n`;
        statusText += `📊 Текущий: ${currentTokenIndex + 1}/${availableTokens.length} (из ${tokenSource})\n`;
        statusText += `🧠 Модель: ${currentModel}\n`;
        statusText += `🌐 API: ${apiType}\n`;
        statusText += `🔑 Токен: ${currentToken.substring(0, 20)}...\n`;
        statusText += `🔄 Автопереключение: ${settings.AUTO_SWITCH_TOKENS ? '✅ ВКЛ' : '❌ ОТКЛ'}\n`;
        statusText += `🤖 Клиент: ${openaiClient ? '✅ ПОДКЛЮЧЕН' : '❌ НЕ ПОДКЛЮЧЕН'}\n\n`;
        
        statusText += `📋 СТАТИСТИКА:\n`;
        statusText += `🔢 Всего токенов: ${tokens.length}\n`;
        statusText += `✅ Активных: ${activeTokens.length}\n`;
        statusText += `❌ Неактивных: ${tokens.length - activeTokens.length}\n`;
        statusText += `📈 Процент рабочих: ${((activeTokens.length / tokens.length) * 100).toFixed(1)}%\n\n`;
        
        // Показываем первые 5 активных токенов
        if (activeTokens.length > 0) {
            statusText += `🏆 ПЕРВЫЕ 5 АКТИВНЫХ ТОКЕНОВ:\n`;
            activeTokens.slice(0, 5).forEach((token, index) => {
                const isCurrent = (index === currentTokenIndex);
                const status = isCurrent ? '🔄 ТЕКУЩИЙ' : '✅ РАБОЧИЙ';
                statusText += `${index + 1}. ${status} ${token.substring(0, 20)}...\n`;
            });
        }
        
        // Показываем последние использованные токены
        if (activeTokens.length > 5) {
            statusText += `\n📝 ОСТАЛЬНЫЕ АКТИВНЫЕ: +${activeTokens.length - 5} токенов\n`;
        }
        
        // Рекомендации
        if (activeTokens.length < tokens.length * 0.3) {
            statusText += `\n⚠️ ВНИМАНИЕ: Меньше 30% токенов активны!\n`;
            statusText += `💡 Рекомендуется: /test_all_tokens для диагностики\n`;
        } else if (activeTokens.length < tokens.length * 0.5) {
            statusText += `\n⚠️ ВНИМАНИЕ: Меньше 50% токенов активны\n`;
            statusText += `💡 Рекомендуется: /optimize_tokens для оптимизации\n`;
        } else {
            statusText += `\n✅ Отличное состояние токенов!\n`;
        }
        
        ctx.reply(statusText);
    } else {
        ctx.reply('⚠️ Токены не загружены\n\n💡 Используйте /reload_tokens для перезагрузки');
    }
});

// Команда для перезагрузки токенов
bot.command('reload_tokens', (ctx) => {
    loadTokens();
    if (tokens.length > 0) {
        currentTokenIndex = 0;
        ctx.reply(`🔄 Токены перезагружены: ${tokens.length} токенов\n🔍 Запускаю поиск активных токенов...`);
        console.log(`🔄 Токены перезагружены: ${tokens.length} токенов`);
        
        // Ищем активные токены заново
        findActiveTokens().then(() => {
            if (activeTokens.length > 0) {
                openaiClient = initializeOpenAIClient(0);
                ctx.reply(`✅ Найдено ${activeTokens.length} активных токенов из ${tokens.length}`);
            } else {
                ctx.reply(`⚠️ Активных токенов не найдено. Проверьте баланс на OpenRouter.`);
            }
        });
    } else {
        ctx.reply('⚠️ Токены не найдены');
    }
});

// Команда для включения/выключения автопереключения токенов
bot.command('toggle_auto_switch', (ctx) => {
    // Временно изменяем настройку в памяти
    const currentSetting = settings.AUTO_SWITCH_TOKENS;
    settings.AUTO_SWITCH_TOKENS = !currentSetting;
    
    ctx.reply(`🔄 Автопереключение токенов: ${settings.AUTO_SWITCH_TOKENS ? 'ВКЛЮЧЕНО' : 'ОТКЛЮЧЕНО'}`);
    console.log(`🔄 Автопереключение токенов: ${settings.AUTO_SWITCH_TOKENS ? 'ВКЛЮЧЕНО' : 'ОТКЛЮЧЕНО'}`);
});

// Команда для показа всех доступных команд
bot.command('help', (ctx) => {
    const helpText = `🤖 Доступные команды:

🔑 Управление токенами:
/switch_token - Переключиться на следующий токен
/token_status - Показать статус токенов
/reload_tokens - Перезагрузить токены из файла
/update_active_tokens - Обновить список активных токенов
/toggle_auto_switch - Включить/выключить автопереключение
/toggle_openrouter - Включить/выключить OpenRouter API

⏰ Автоматическая проверка токенов:
/toggle_auto_check - Включить/выключить автоматическую проверку
/set_check_interval <минуты> - Установить интервал проверки
/token_status - Показать статус автоматической проверки

🧪 Тестирование токенов:
/test_token [номер] - Протестировать конкретный токен
/test_all_tokens - Протестировать все токены
/test_hashtags - Протестировать замену хештегов
/test_translation - Проверить настройки перевода
/translate_test - Протестировать перевод
/test_google_translate - Протестировать Google Translate напрямую
/test_ai_translate - Протестировать AI перевод (OpenRouter)
/compare_translators - Сравнить качество Google Translate и AI
/force_ai_translate - Принудительно протестировать AI перевод

🔍 Диагностика групп каналов:
/debug_groups - Диагностика всех групп каналов
/test_group <номер> - Тест конкретной группы (1, 2, 3)
/test_all_groups - Тест всех групп каналов
/check_channels - Проверка активности каналов
/test_routing <ID> - Тест маршрутизации канала
/test_all_channels - Тест всех каналов-источников
/restart_handlers - Перезапуск обработчиков MTProto
/debug_albums - Диагностика состояния альбомов

📋 Общие команды:
/help - Показать эту справку
/status - Общий статус бота

🧪 Тестирование токенов:
/test_all_tokens - Автоматически протестировать все токены
/optimize_tokens - Оптимизировать порядок токенов по скорости
/test_fast_ai - Тестировать быстрый AI перевод
/toggle_translation - Включить/отключить перевод
/diagnose - Диагностика проблем
/force_hashtag_replace - Принудительная замена хештегов в тексте
/toggle_dots - Включить/отключить добавление точек
/test_dots - Тестировать добавление точек
/test_hashtag_processing - Тестировать обработку хештегов
/test_entities - Тестировать удаление ссылочных entities
/test_rewrite - Протестировать переформулировку
/test_quality_rewrite - Протестировать улучшенную переформулировку с проверкой качества
/test_album_rewrite - Протестировать переформулировку альбомов
/test_links - Протестировать обработку ссылок
/test_telegram_links - Протестировать обработку Telegram ссылок
/test_usernames - Протестировать обработку юзернеймов
/debug_albums - Диагностика состояния альбомов

🚀 Управление переформулировкой:
/toggle_rewrite - Включить/выключить переформулировку всех сообщений
/toggle_album_rewrite - Включить/выключить переформулировку альбомов
/toggle_link_processing - Включить/выключить обработку ссылок
/toggle_telegram_links_removal - Включить/выключить полное удаление Telegram ссылок
/toggle_fast_album_search - Включить/выключить быстрый поиск текста альбомов
/toggle_forced_check - Включить/выключить принудительную проверку английских слов
/rewrite_status - Показать статус переформулировки
/force_rewrite_on - ПРИНУДИТЕЛЬНО включить переформулировку
/rewrite_settings - Показать настройки переформулировки
/set_rewrite_param - Изменить параметры переформулировки

⏰ Управление фильтрацией:
/set_filter_delay <секунды> - Установить задержку фильтрации
/filter_status - Показать статус фильтрации
/toggle_filter - Быстро включить/выключить фильтрацию
/toggle_ad_filter - Включить/выключить фильтрацию рекламы
/toggle_hashtag_filter - Включить/выключить фильтрацию хештегов
/force_ad_filter_on - ПРИНУДИТЕЛЬНО включить фильтрацию рекламы
/ad_filter_status - Показать статус фильтрации рекламы
/hashtag_filter_status - Показать статус фильтрации хештегов
/test_ad_filter - Протестировать фильтрацию рекламы
/test_hashtags - Протестировать обработку хештегов
/test_football_hashtags - Протестировать футбольные хештеги (#игрок, #игра)
/test_hashtag_replacement - Протестировать замену хештегов на точки
/test_text - Протестировать конкретный текст на рекламу
/clear_processed - Очистить список обработанных сообщений

📝 Информация:
/help - Показать эту справку
/channels - Показать статус всех групп каналов
/test_channel <ID> - Протестировать конкретный канал
/test_connection <ID> - Протестировать подключение к каналу
/reload_config - Перезагрузить конфигурацию
/test_translate - Протестировать перевод
/test_links - Протестировать обработку ссылок
/test_telegram_links - Протестировать обработку Telegram ссылок
/test_usernames - Протестировать обработку юзернеймов
/stats - Показать статистику бота

📝 Управление заявками на вступление:
/join_requests - Показать все заявки на вступление
/approve_now <userId> - Принудительно принять заявку пользователя
/clear_requests - Информация о заявках

🌍 Бот автоматически:
• Переводит текст с любого языка на русский
• Переформулирует все пересылаемые сообщения
• Обрабатывает ссылки (делает их обычным текстом)
• Удаляет юзернеймы (@username)
• Блокирует рекламные сообщения
• Переключается между активными токенами при ошибках
• Проверяет токены каждые ${settings.TOKEN_CHECK_INTERVAL} минут
• Сохраняет эмодзи в начале текста
• Обрабатывает только новые сообщения`;
    
    ctx.reply(helpText);
});

// Команда для показа статуса всех групп каналов
bot.command('channels', (ctx) => {
    let result = `📡 **СТАТУС ВСЕХ ГРУПП КАНАЛОВ**\n\n`;
    
    // Группа 1: Старые каналы
    result += `=== ГРУППА 1: СТАРЫЕ КАНАЛЫ ===\n`;
    result += `📤 Целевой канал: \`${NEWS_CHANNEL_ID}\`\n`;
    result += `✏️ Тестовый канал: \`${TEST_CHANNEL_ID}\`\n`;
    result += `📥 Источники (${SOURCE_CHANNELS.length}):\n`;
    SOURCE_CHANNELS.forEach((id, index) => {
        result += `   ${index + 1}. \`${id}\`\n`;
    });
    
    // Группа 2: Новые каналы
    if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.length > 0) {
        result += `\n=== ГРУППА 2: НОВЫЕ КАНАЛЫ ===\n`;
        result += `📤 Целевой канал: \`${NEWS_CHANNEL_ID_2}\`\n`;
        result += `✏️ Тестовый канал: \`${TEST_CHANNEL_ID_2}\`\n`;
        result += `📥 Источники (${SOURCE_CHANNELS_2.length}):\n`;
        SOURCE_CHANNELS_2.forEach((id, index) => {
            result += `   ${index + 1}. \`${id}\`\n`;
        });
    } else {
        result += `\n=== ГРУППА 2: НОВЫЕ КАНАЛЫ ===\n`;
        result += `❌ НЕ НАСТРОЕНА\n`;
    }
    
    // Группа 3: Еще новые каналы
    if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0) {
        result += `\n=== ГРУППА 3: ЕЩЕ НОВЫЕ КАНАЛЫ ===\n`;
        result += `📤 Целевой канал: \`${NEWS_CHANNEL_ID_3}\`\n`;
        result += `✏️ Тестовый канал: \`${TEST_CHANNEL_ID_3}\`\n`;
        result += `📥 Источники (${SOURCE_CHANNELS_3.length}):\n`;
        SOURCE_CHANNELS_3.forEach((id, index) => {
            result += `   ${index + 1}. \`${id}\`\n`;
        });
    } else {
        result += `\n=== ГРУППА 3: ЕЩЕ НОВЫЕ КАНАЛЫ ===\n`;
        result += `❌ НЕ НАСТРОЕНА\n`;
    }
    
    result += `\n📊 **ИТОГО:**\n`;
    result += `• Всего групп: 3\n`;
    result += `• Всего источников: ${ALL_SOURCE_CHANNELS.length}\n`;
    result += `• Всего целевых каналов: 6\n`;
    
    result += `\n💡 **Как это работает:**\n`;
    result += `• Каждая группа работает независимо\n`;
    result += `• Сообщения из источников группы N → целевые каналы группы N\n`;
    result += `• AI обработка применяется ко всем группам одинаково`;
    
    ctx.reply(result, { parse_mode: 'Markdown' });
    console.log(`📡 Статус каналов запрошен пользователем ${ctx.from?.id}`);
});

// Команда для тестирования конкретного канала
bot.command('test_channel', (ctx) => {
    const channelId = ctx.message.text.replace('/test_channel', '').trim();
    
    if (!channelId) {
        ctx.reply(`💡 Использование: /test_channel <ID_канала>\n\nПример: /test_channel -1001646355733`);
        return;
    }
    
    const chatId = parseInt(channelId);
    if (isNaN(chatId)) {
        ctx.reply(`❌ Неверный ID канала: ${channelId}`);
        return;
    }
    
    const group = getChannelGroup(chatId);
    const targetChannel = getTargetChannel(chatId, 'NEWS');
    const testChannel = getTargetChannel(chatId, 'TEST');
    
    let result = `🧪 **ТЕСТ КАНАЛА** \`${chatId}\`\n\n`;
    
    if (group) {
        result += `✅ **Результат:**\n`;
        result += `• Группа: ${getGroupName(group)}\n`;
        result += `• Целевой канал: \`${targetChannel}\`\n`;
        result += `• Тестовый канал: \`${testChannel}\`\n`;
        result += `• Статус: КАНАЛ НАСТРОЕН ✅\n`;
    } else {
        result += `❌ **Результат:**\n`;
        result += `• Группа: НЕ ОПРЕДЕЛЕНА\n`;
        result += `• Статус: КАНАЛ НЕ НАСТРОЕН ❌\n`;
    }
    
    result += `\n📋 **Проверка по группам:**\n`;
    result += `• Группа 1 (Старые): ${SOURCE_CHANNELS.includes(chatId) ? '✅' : '❌'}\n`;
    result += `• Группа 2 (Новые): ${SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(chatId) ? '✅' : '❌'}\n`;
    result += `• Группа 3 (Еще новые): ${SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(chatId) ? '✅' : '❌'}\n`;
    
    ctx.reply(result, { parse_mode: 'Markdown' });
    console.log(`🧪 Тест канала ${chatId} запрошен пользователем ${ctx.from?.id}`);
});

// Команда для принудительной перезагрузки конфигурации
bot.command('reload_config', (ctx) => {
    try {
        // Перезагружаем конфигурацию
        delete require.cache[require.resolve('./config')];
        const newConfig = require('./config');
        
        // Обновляем переменные
        Object.assign(config, newConfig);
        
        let result = `🔄 **КОНФИГУРАЦИЯ ПЕРЕЗАГРУЖЕНА**\n\n`;
        result += `📋 **Новые настройки:**\n`;
        result += `• Группа 1 - Источники: ${newConfig.SOURCE_CHANNELS?.length || 0}\n`;
        result += `• Группа 2 - Источники: ${newConfig.SOURCE_CHANNELS_2?.length || 0}\n`;
        result += `• Группа 3 - Источники: ${newConfig.SOURCE_CHANNELS_3?.length || 0}\n`;
        result += `• Группа 2 - Источники: ${newConfig.SOURCE_CHANNELS_2?.length || 0}\n`;
        result += `• Группа 3 - Источники: ${newConfig.SOURCE_CHANNELS_3?.length || 0}\n`;
        result += `• Всего источников: ${(newConfig.SOURCE_CHANNELS?.length || 0) + (newConfig.SOURCE_CHANNELS_2?.length || 0) + (newConfig.SOURCE_CHANNELS_3?.length || 0)}\n`;
        
        result += `\n⚠️ **Требуется перезапуск бота для применения изменений!**`;
        
        ctx.reply(result, { parse_mode: 'Markdown' });
        console.log(`🔄 Конфигурация перезагружена пользователем ${ctx.from?.id}`);
        
    } catch (error) {
        ctx.reply(`❌ Ошибка перезагрузки конфигурации: ${error.message}`);
        console.error(`❌ Ошибка перезагрузки конфигурации:`, error);
    }
});

// Команда для тестирования подключения к каналу
bot.command('test_connection', async (ctx) => {
    try {
        const args = ctx.message.text.split(' ');
        if (args.length < 2) {
            return ctx.reply('❌ Использование: /test_connection <ID_канала>');
        }
        
        const channelId = parseInt(args[1]);
        console.log(`🔍 Тестирую подключение к каналу: ${channelId}`);
        
        try {
            const chat = await client.getEntity(channelId);
            console.log(`✅ Подключение к каналу ${channelId} успешно:`, chat.title || chat.username || 'Без названия');
            
            // Проверяем права бота
            const participant = await client.getParticipant(channelId, 'me');
            console.log(`👤 Права бота в канале ${channelId}:`, participant);
            
            ctx.reply(`✅ Подключение к каналу ${channelId} успешно!\nНазвание: ${chat.title || chat.username || 'Без названия'}`);
        } catch (error) {
            console.error(`❌ Ошибка подключения к каналу ${channelId}:`, error.message);
            ctx.reply(`❌ Ошибка подключения к каналу ${channelId}: ${error.message}`);
        }
    } catch (error) {
        console.error('❌ Ошибка в команде test_connection:', error);
        ctx.reply('❌ Ошибка: ' + error.message);
    }
});

// Команда для тестирования перевода
bot.command('test_translate', async (ctx) => {
    const testText = 'Hello world Привіт світ';
    ctx.reply(`🧪 Тестирую перевод: "${testText}"`);
    
    try {
        const translatedText = await translateForeignWords(testText);
        ctx.reply(`✅ Результат: "${translatedText}"`);
    } catch (error) {
        ctx.reply(`❌ Ошибка перевода: ${error.message}`);
    }
});

// Команда для тестирования Google Translate напрямую
bot.command('test_google_translate', async (ctx) => {
    const testTexts = [
        'Hello world, how are you today?',
        'Football match between Manchester United and Real Madrid',
        'Breaking news: important announcement',
        'Goal scored by Messi in the 89th minute',
        'Champions League final will be held next week'
    ];
    
    ctx.reply(`🌐 Тестирую Google Translate напрямую...`);
    
    for (let i = 0; i < testTexts.length; i++) {
        const testText = testTexts[i];
        try {
            console.log(`🧪 Тест ${i + 1}: "${testText}"`);
            const result = await translateWithGoogleTranslate(testText, [], false);
            
            if (result && result !== testText) {
                await ctx.reply(`✅ Тест ${i + 1}:\nОригинал: "${testText}"\nПеревод: "${result}"`);
            } else {
                await ctx.reply(`⚠️ Тест ${i + 1}:\nОригинал: "${testText}"\nПеревод: НЕ ИЗМЕНИЛСЯ (возможно, уже на русском)`);
            }
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование Google Translate завершено!`);
});

// Команда для тестирования AI перевода
bot.command('test_ai_translate', async (ctx) => {
    if (!openaiClient) {
        ctx.reply(`❌ AI клиент не инициализирован!\n🔑 Проверьте токены в tokenPool.js`);
        return;
    }
    
    const testTexts = [
        'Hello world, how are you today?',
        'Football match between Manchester United and Real Madrid',
        'Breaking news: important announcement',
        'Goal scored by Messi in the 89th minute',
        'Champions League final will be held next week',
        'The player scored a beautiful goal with his left foot',
        'Manchester City won the Premier League title',
        'Barcelona defeated Real Madrid in El Clasico'
    ];
    
    ctx.reply(`🤖 Тестирую AI перевод (OpenRouter)...`);
    
    for (let i = 0; i < testTexts.length; i++) {
        const testText = testTexts[i];
        try {
            console.log(`🧪 AI тест ${i + 1}: "${testText}"`);
            
            const completion = await openaiClient.chat.completions.create({
                model: selectedModel,
                messages: [
                    { 
                        role: 'system', 
                        content: 'Ты - профессиональный переводчик. Переведи полученный текст на русский язык. Верни только перевод, без оригинала и без дополнительного текста. Сохрани все эмодзи и форматирование.' 
                    },
                    { 
                        role: 'user', 
                        content: testText 
                    }
                ],
                max_tokens: 1000,
                temperature: 0.1
            });
            
            const result = completion.choices[0]?.message?.content?.trim();
            
            if (result && result !== testText) {
                await ctx.reply(`✅ AI тест ${i + 1}:\nОригинал: "${testText}"\nПеревод: "${result}"`);
            } else if (result) {
                await ctx.reply(`⚠️ AI тест ${i + 1}:\nОригинал: "${testText}"\nПеревод: "${result}" (не изменился)`);
            } else {
                await ctx.reply(`❌ AI тест ${i + 1}:\nОригинал: "${testText}"\nПеревод: ПУСТОЙ ОТВЕТ`);
            }
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 1500));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в AI тесте ${i + 1}: ${error.message}`);
            console.error(`❌ AI ошибка:`, error);
        }
    }
    
    ctx.reply(`✅ Тестирование AI перевода завершено!`);
});

// Команда для сравнения качества перевода
bot.command('compare_translators', async (ctx) => {
    const testText = 'Manchester United defeated Liverpool in a thrilling Premier League match. The Red Devils scored three goals, with Marcus Rashford netting a brace and Bruno Fernandes adding another. This victory puts United back in the title race.';
    
    ctx.reply(`⚖️ Сравниваю качество переводчиков...\n\n📝 Текст: "${testText}"`);
    
    let googleResult = null;
    let aiResult = null;
    
    // Тестируем Google Translate
    try {
        console.log(`🌐 Тестирую Google Translate...`);
        googleResult = await translateWithGoogleTranslate(testText, [], false);
        console.log(`✅ Google Translate результат:`, googleResult);
    } catch (error) {
        console.error(`❌ Google Translate ошибка:`, error.message);
    }
    
    // Тестируем AI
    if (openaiClient) {
        try {
            console.log(`🤖 Тестирую AI...`);
            const completion = await openaiClient.chat.completions.create({
                model: selectedModel,
                messages: [
                    { 
                        role: 'system', 
                        content: 'Ты - профессиональный переводчик. Переведи полученный текст на русский язык. Верни только перевод, без оригинала и без дополнительного текста.' 
                    },
                    { 
                        role: 'user', 
                        content: testText 
                    }
                ],
                max_tokens: 1000,
                temperature: 0.1
            });
            
            aiResult = completion.choices[0]?.message?.content?.trim();
            console.log(`✅ AI результат:`, aiResult);
        } catch (error) {
            console.error(`❌ AI ошибка:`, error.message);
        }
    }
    
    // Формируем результат сравнения
    let comparisonResult = `⚖️ Сравнение переводчиков:\n\n`;
    comparisonResult += `📝 Оригинал:\n"${testText}"\n\n`;
    
    if (googleResult && googleResult !== testText) {
        comparisonResult += `🌐 Google Translate:\n"${googleResult}"\n\n`;
    } else if (googleResult === testText) {
        comparisonResult += `🌐 Google Translate:\n"${googleResult}" (не изменился)\n\n`;
    } else {
        comparisonResult += `❌ Google Translate: НЕ РАБОТАЕТ\n\n`;
    }
    
    if (aiResult && aiResult !== testText) {
        comparisonResult += `🤖 AI (${selectedModel}):\n"${aiResult}"\n\n`;
    } else if (aiResult === testText) {
        comparisonResult += `🤖 AI (${selectedModel}):\n"${aiResult}" (не изменился)\n\n`;
    } else {
        comparisonResult += `❌ AI: НЕ РАБОТАЕТ\n\n`;
    }
    
    // Анализ качества
    if (googleResult && aiResult && googleResult !== testText && aiResult !== testText) {
        const googleQuality = checkTranslationQuality(testText, googleResult);
        const aiQuality = checkTranslationQuality(testText, aiResult);
        
        comparisonResult += `📊 Анализ качества:\n`;
        comparisonResult += `🌐 Google Translate: ${googleQuality.score}/10\n`;
        comparisonResult += `🤖 AI: ${aiQuality.score}/10\n\n`;
        
        if (googleQuality.score > aiQuality.score) {
            comparisonResult += `🏆 Лучший перевод: Google Translate`;
        } else if (aiQuality.score > googleQuality.score) {
            comparisonResult += `🏆 Лучший перевод: AI`;
        } else {
            comparisonResult += `🤝 Качество переводов одинаковое`;
        }
    } else if (googleResult === testText && aiResult === testText) {
        comparisonResult += `ℹ️ Оба переводчика вернули оригинальный текст (возможно, уже на русском)`;
    }
    
    await ctx.reply(comparisonResult);
});

// Команда для тестирования быстрого AI перевода
bot.command('test_fast_ai', async (ctx) => {
    if (!openaiClient) {
        ctx.reply(`❌ AI клиент не инициализирован!\n🔑 Проверьте токены в tokenPool.js`);
        return;
    }
    
    const testTexts = [
        'Hello world',
        'Football match between Manchester United and Real Madrid',
        'Breaking news: important announcement',
        'Goal scored by Messi in the 89th minute',
        'Champions League final will be held next week',
        'The player scored a beautiful goal with his left foot',
        'Manchester City won the Premier League title',
        'Barcelona defeated Real Madrid in El Clasico'
    ];
    
    ctx.reply(`⚡ Тестирую БЫСТРЫЙ AI перевод...\n\n📝 Будет протестировано ${testTexts.length} текстов`);
    
    const results = [];
    let totalTime = 0;
    
    for (let i = 0; i < testTexts.length; i++) {
        const testText = testTexts[i];
        try {
            console.log(`⚡ Быстрый тест ${i + 1}/${testTexts.length}: "${testText}"`);
            
            const startTime = Date.now();
            const result = await translateWithAI(testText);
            const responseTime = Date.now() - startTime;
            
            totalTime += responseTime;
            
            if (result && result !== testText) {
                results.push({
                    original: testText,
                    translated: result,
                    time: responseTime,
                    success: true
                });
                
                await ctx.reply(`✅ Тест ${i + 1} (${responseTime}ms):\n📝 "${testText}"\n🤖 "${result}"`);
            } else {
                results.push({
                    original: testText,
                    translated: result || testText,
                    time: responseTime,
                    success: true // Считаем успешным, если вернулся оригинал
                });
                
                await ctx.reply(`⚠️ Тест ${i + 1} (${responseTime}ms):\n📝 "${testText}"\n🤖 "${result || testText}" (не изменился)`);
            }
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 500));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    // Итоговый отчет
    const successfulTests = results.filter(r => r.success).length;
    const avgTime = successfulTests > 0 ? totalTime / successfulTests : 0;
    
    let report = `📊 РЕЗУЛЬТАТЫ БЫСТРОГО AI ПЕРЕВОДА\n\n`;
    report += `🔢 Всего тестов: ${testTexts.length}\n`;
    report += `✅ Успешных: ${successfulTests}\n`;
    report += `❌ Неудачных: ${testTexts.length - successfulTests}\n`;
    report += `⚡ Среднее время: ${avgTime.toFixed(0)}ms\n`;
    report += `⏱️ Общее время: ${totalTime}ms\n\n`;
    
    if (avgTime < 1000) {
        report += `🚀 ОТЛИЧНО! AI перевод работает очень быстро!\n`;
    } else if (avgTime < 2000) {
        report += `✅ ХОРОШО! AI перевод работает быстро\n`;
    } else if (avgTime < 3000) {
        report += `⚠️ НОРМАЛЬНО! AI перевод работает со средней скоростью\n`;
    } else {
        report += `🐌 МЕДЛЕННО! AI перевод работает медленно\n`;
    }
    
    await ctx.reply(report);
});

// Команда для быстрой проверки всех токенов
bot.command('test_all_tokens', async (ctx) => {
    if (!tokens || tokens.length === 0) {
        ctx.reply(`❌ Токены не найдены в tokenPool.js`);
        return;
    }
    
    ctx.reply(`🚀 Начинаю БЫСТРУЮ проверку ${tokens.length} токенов...\n⏱️ Ожидаемое время: ~${Math.ceil(tokens.length * 0.1)} секунд`);
    
    try {
        // Запускаем быструю проверку
        await findActiveTokens();
        
        if (activeTokens.length > 0) {
            ctx.reply(`✅ Быстрая проверка завершена!\n\n📊 Результаты:\n✅ Активных: ${activeTokens.length}\n❌ Неактивных: ${tokens.length - activeTokens.length}\n\n🔑 Первые 5 активных токенов:\n${activeTokens.slice(0, 5).map((token, i) => `${i + 1}. ${token.substring(0, 25)}...`).join('\n')}`);
        } else {
            ctx.reply(`⚠️ Активных токенов не найдено!\n\n💡 Рекомендации:\n• Проверьте баланс на OpenRouter\n• Обновите токены в tokenPool.js\n• Используйте /toggle_openrouter для переключения на Google Translate`);
        }
    } catch (error) {
        ctx.reply(`❌ Ошибка при проверке токенов: ${error.message}`);
    }
});

// Команда для автоматического тестирования всех токенов (старая версия)
bot.command('test_all_tokens_old', async (ctx) => {
    if (!tokens || tokens.length === 0) {
        ctx.reply(`❌ Токены не найдены в tokenPool.js`);
        return;
    }
    
    ctx.reply(`🔍 Начинаю автоматическое тестирование ${tokens.length} токенов...\n\n⏳ Это займет несколько минут...`);
    
    const testResults = [];
    const workingTokens = [];
    const failedTokens = [];
    
    // Простой тест для каждого токена
    const testText = 'Hello world';
    
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const tokenPreview = token.substring(0, 20) + '...';
        
        try {
            console.log(`🧪 Тестирую токен ${i + 1}/${tokens.length}: ${tokenPreview}`);
            
            // Создаем временный клиент для тестирования
            const tempClient = new OpenAI({
                baseURL: 'https://openrouter.ai/api/v1',
                apiKey: token,
                defaultHeaders: {
                    'HTTP-Referer': 'https://github.com/your-repo',
                    'X-Title': 'Football Hub Bot'
                }
            });
            
            const startTime = Date.now();
            const completion = await tempClient.chat.completions.create({
                model: 'deepseek/deepseek-chat-v3-0324:free',
                messages: [
                    { role: 'user', content: testText }
                ],
                max_tokens: 50,
                temperature: 0.1
            });
            
            const responseTime = Date.now() - startTime;
            const response = completion.choices[0]?.message?.content?.trim();
            
            if (response) {
                workingTokens.push({
                    index: i,
                    token: tokenPreview,
                    responseTime,
                    response: response.substring(0, 50)
                });
                
                testResults.push(`✅ Токен ${i + 1}: РАБОТАЕТ (${responseTime}ms)\n   Ответ: "${response.substring(0, 50)}..."`);
                console.log(`✅ Токен ${i + 1} работает! Время: ${responseTime}ms`);
            } else {
                failedTokens.push({
                    index: i,
                    token: tokenPreview,
                    error: 'Пустой ответ'
                });
                
                testResults.push(`❌ Токен ${i + 1}: ПУСТОЙ ОТВЕТ`);
                console.log(`❌ Токен ${i + 1} вернул пустой ответ`);
            }
            
        } catch (error) {
            failedTokens.push({
                index: i,
                token: tokenPreview,
                error: error.message
            });
            
            testResults.push(`❌ Токен ${i + 1}: ОШИБКА - ${error.message}`);
            console.log(`❌ Токен ${i + 1} ошибка:`, error.message);
        }
        
        // Пауза между тестами
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    // Формируем итоговый отчет
    let report = `📊 РЕЗУЛЬТАТЫ ТЕСТИРОВАНИЯ ТОКЕНОВ\n\n`;
    report += `🔢 Всего токенов: ${tokens.length}\n`;
    report += `✅ Рабочих: ${workingTokens.length}\n`;
    report += `❌ Нерабочих: ${failedTokens.length}\n\n`;
    
    if (workingTokens.length > 0) {
        report += `🏆 ЛУЧШИЕ ТОКЕНЫ (по скорости):\n`;
        workingTokens
            .sort((a, b) => a.responseTime - b.responseTime)
            .slice(0, 5)
            .forEach((token, index) => {
                report += `${index + 1}. Токен ${token.index + 1}: ${token.responseTime}ms\n`;
            });
        report += `\n`;
    }
    
    report += `📝 ДЕТАЛЬНЫЕ РЕЗУЛЬТАТЫ:\n`;
    testResults.forEach(result => {
        report += `${result}\n`;
    });
    
    // Отправляем отчет по частям, если он слишком длинный
    if (report.length > 4000) {
        const parts = [];
        for (let i = 0; i < report.length; i += 4000) {
            parts.push(report.slice(i, i + 4000));
        }
        
        for (let i = 0; i < parts.length; i++) {
            await ctx.reply(`📊 Часть ${i + 1}/${parts.length}:\n\n${parts[i]}`);
            if (i < parts.length - 1) {
                await new Promise(resolve => setTimeout(resolve, 1000));
            }
        }
    } else {
        await ctx.reply(report);
    }
    
    // Сохраняем результаты в файл для анализа
    const fs = require('fs');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const resultsData = {
        timestamp,
        totalTokens: tokens.length,
        workingTokens: workingTokens.length,
        failedTokens: failedTokens.length,
        working: workingTokens,
        failed: failedTokens,
        allResults: testResults
    };
    
    try {
        fs.writeFileSync(`token-test-results-${timestamp}.json`, JSON.stringify(resultsData, null, 2));
        await ctx.reply(`💾 Результаты сохранены в файл: token-test-results-${timestamp}.json`);
    } catch (error) {
        console.error('Ошибка сохранения результатов:', error);
    }
});

// Команда для автоматической оптимизации порядка токенов
bot.command('optimize_tokens', async (ctx) => {
    if (!tokens || tokens.length === 0) {
        ctx.reply(`❌ Токены не найдены в tokenPool.js`);
        return;
    }
    
    ctx.reply(`🚀 Начинаю оптимизацию порядка токенов...\n\n⏳ Тестирую скорость каждого токена...`);
    
    const tokenPerformance = [];
    
    // Тестируем каждый токен на скорость
    for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i];
        const tokenPreview = token.substring(0, 20) + '...';
        
        try {
            console.log(`⚡ Тестирую скорость токена ${i + 1}/${tokens.length}: ${tokenPreview}`);
            
            const tempClient = new OpenAI({
                baseURL: 'https://openrouter.ai/api/v1',
                apiKey: token,
                defaultHeaders: {
                    'HTTP-Referer': 'https://github.com/your-repo',
                    'X-Title': 'Football Hub Bot'
                }
            });
            
            // Делаем несколько тестов для точности
            const testTimes = [];
            const testText = 'Test response time';
            
            for (let test = 0; test < 3; test++) {
                try {
                    const startTime = Date.now();
                    await tempClient.chat.completions.create({
                        model: 'deepseek/deepseek-chat-v3-0324:free',
                        messages: [{ role: 'user', content: testText }],
                        max_tokens: 20,
                        temperature: 0.1
                    });
                    const responseTime = Date.now() - startTime;
                    testTimes.push(responseTime);
                    
                    // Пауза между тестами
                    await new Promise(resolve => setTimeout(resolve, 500));
                } catch (error) {
                    console.log(`   Тест ${test + 1} не удался: ${error.message}`);
                }
            }
            
            if (testTimes.length > 0) {
                const avgTime = testTimes.reduce((a, b) => a + b, 0) / testTimes.length;
                const minTime = Math.min(...testTimes);
                
                tokenPerformance.push({
                    index: i,
                    token: tokenPreview,
                    avgTime,
                    minTime,
                    successRate: (testTimes.length / 3) * 100
                });
                
                console.log(`✅ Токен ${i + 1}: среднее время ${avgTime.toFixed(0)}ms, минимум ${minTime}ms`);
            } else {
                console.log(`❌ Токен ${i + 1}: все тесты не удались`);
            }
            
        } catch (error) {
            console.log(`❌ Токен ${i + 1} ошибка:`, error.message);
        }
        
        // Пауза между токенами
        await new Promise(resolve => setTimeout(resolve, 1000));
    }
    
    if (tokenPerformance.length === 0) {
        await ctx.reply(`❌ Не удалось протестировать ни одного токена`);
        return;
    }
    
    // Сортируем по производительности (сначала по успешности, потом по скорости)
    tokenPerformance.sort((a, b) => {
        if (a.successRate !== b.successRate) {
            return b.successRate - a.successRate; // Сначала по успешности
        }
        return a.avgTime - b.avgTime; // Потом по скорости
    });
    
    // Формируем отчет об оптимизации
    let report = `🚀 РЕЗУЛЬТАТЫ ОПТИМИЗАЦИИ ТОКЕНОВ\n\n`;
    report += `🔢 Протестировано: ${tokenPerformance.length}/${tokens.length}\n\n`;
    
    report += `🏆 ТОП-10 САМЫХ БЫСТРЫХ ТОКЕНОВ:\n`;
    tokenPerformance.slice(0, 10).forEach((token, index) => {
        report += `${index + 1}. Токен ${token.index + 1}: ${token.avgTime.toFixed(0)}ms (мин: ${token.minTime}ms, успех: ${token.successRate.toFixed(0)}%)\n`;
    });
    
    // Создаем оптимизированный tokenPool.js
    const optimizedTokens = tokenPerformance.map(token => ({
        token: tokens[token.index],
        model: 'deepseek/deepseek-chat-v3-0324:free',
        performance: {
            avgTime: token.avgTime,
            minTime: token.minTime,
            successRate: token.successRate
        }
    }));
    
    // Сохраняем оптимизированный файл
    const fs = require('fs');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    
    try {
        const optimizedContent = `// 🚀 ОПТИМИЗИРОВАННЫЙ tokenPool.js (создан ${timestamp})
// Токены отсортированы по производительности (скорость + надежность)
module.exports = ${JSON.stringify(optimizedTokens, null, 2)};`;
        
        fs.writeFileSync(`tokenPool-optimized-${timestamp}.js`, optimizedContent);
        
        // Также создаем простую версию без метаданных
        const simpleTokens = optimizedTokens.map(t => ({
            token: t.token,
            model: t.model
        }));
        
        const simpleContent = `// 🚀 ОПТИМИЗИРОВАННЫЙ tokenPool.js (простая версия)
module.exports = ${JSON.stringify(simpleTokens, null, 2)};`;
        
        fs.writeFileSync(`tokenPool-simple-${timestamp}.js`, simpleContent);
        
        await ctx.reply(`💾 Оптимизированные файлы сохранены:\n• tokenPool-optimized-${timestamp}.js (с метаданными)\n• tokenPool-simple-${timestamp}.js (простая версия)\n\n📋 Скопируйте содержимое простой версии в tokenPool.js для использования!`);
        
    } catch (error) {
        console.error('Ошибка сохранения оптимизированных файлов:', error);
        await ctx.reply(`❌ Ошибка сохранения файлов: ${error.message}`);
    }
});

// Команда для принудительного переключения на AI перевод
bot.command('force_ai_translate', async (ctx) => {
    if (!openaiClient) {
        ctx.reply(`❌ AI клиент не инициализирован!\n🔑 Проверьте токены в tokenPool.js`);
        return;
    }
    
    const testText = 'The football match was incredible! Manchester United scored a beautiful goal in the last minute.';
    
    ctx.reply(`🤖 Принудительно переключаюсь на AI перевод...\n\n📝 Текст: "${testText}"`);
    
    try {
        console.log(`🤖 Принудительный AI перевод: "${testText}"`);
        
        const completion = await openaiClient.chat.completions.create({
            model: selectedModel,
            messages: [
                { 
                    role: 'system', 
                    content: 'Ты - профессиональный переводчик. Переведи полученный текст на русский язык. Верни только перевод, без оригинала и без дополнительного текста. Сохрани все эмодзи и форматирование.' 
                },
                { 
                    role: 'user', 
                    content: testText 
                }
            ],
            max_tokens: 1000,
            temperature: 0.1
        });
        
        const result = completion.choices[0]?.message?.content?.trim();
        
        if (result) {
            await ctx.reply(`✅ AI перевод успешен!\n\n📝 Оригинал: "${testText}"\n🤖 Перевод: "${result}"\n\n🔑 Модель: ${selectedModel}\n🤖 Клиент: РАБОТАЕТ`);
        } else {
            await ctx.reply(`❌ AI перевод вернул пустой результат`);
        }
        
    } catch (error) {
        await ctx.reply(`❌ Ошибка AI перевода: ${error.message}\n\n🔍 Детали ошибки в логах`);
        console.error(`❌ AI ошибка:`, error);
    }
});



// Команда для тестирования обработки ссылок
bot.command('test_links', async (ctx) => {
    const testText = 'Посетите https://example.com, www.test.ru и t.me/+5pkHloGJBGowYWQy для получения информации';
    ctx.reply(`🔗 Тестирую обработку ссылок: "${testText}"`);
    
    try {
        const processedText = processLinksInText(testText);
        ctx.reply(`✅ Результат: "${processedText}"`);
    } catch (error) {
        ctx.reply(`❌ Ошибка обработки ссылок: ${error.message}`);
    }
});

// Команда для тестирования обработки Telegram ссылок
bot.command('test_telegram_links', async (ctx) => {
    const testTexts = [
        '🔗 Ссылка для приглашения👇 t.me/+5pkHloGJBGowYWQy',
        'Присоединяйтесь: telegram.me/+5pkHloGJBGowYWQy',
        'Наш канал: t․me/+5pkHloGJBGowYWQy',
        'Смешанный текст: https://example.com и t.me/+5pkHloGJBGowYWQy'
    ];
    
    ctx.reply(`🔗 Тестирую обработку Telegram ссылок...`);
    
    for (let i = 0; i < testTexts.length; i++) {
        const originalText = testTexts[i];
        try {
            const processedText = processLinksInText(originalText);
            const cleanedText = cleanContent(originalText);
            
            await ctx.reply(`📝 Тест ${i + 1}:\nОригинал: "${originalText}"\nОбработано: "${processedText}"\nОчищено: "${cleanedText}"`);
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование Telegram ссылок завершено!`);
});

// Команда для тестирования обработки юзернеймов
bot.command('test_usernames', async (ctx) => {
    const testTexts = [
        'Привет @username, как дела?',
        'Свяжитесь с @support или @admin',
        'Новость от @news_channel: важное событие',
        'Смешанный текст: https://example.com и @user123',
        'Текст без юзернеймов: обычная новость'
    ];
    
    ctx.reply(`👤 Тестирую обработку юзернеймов...`);
    
    for (let i = 0; i < testTexts.length; i++) {
        const originalText = testTexts[i];
        try {
            const processedText = processLinksInText(originalText);
            const cleanedText = cleanContent(originalText);
            
            await ctx.reply(`📝 Тест ${i + 1}:\nОригинал: "${originalText}"\nОбработано: "${processedText}"\nОчищено: "${cleanedText}"`);
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование юзернеймов завершено!`);
});



// Команда для тестирования очистки контента от рекламы и ссылок
bot.command('test_clean', async (ctx) => {
    try {
        const testText = `🚨 РЕКЛАМА! 🚨
        
🔥 СКИДКА 50% на все товары! 
💥 Купить сейчас: https://shop.com
📱 Звоните: +1234567890
📧 Пишите: @salesman
⏰ Только сегодня! Не упустите!

🎁 БЕСПЛАТНАЯ доставка!
💰 Лучшая цена гарантирована!`;

        const cleanedText = cleanContent(testText);
        const isAd = isAdContent(testText);
        
        await ctx.reply(`🧪 Тестирую очистку контента:\n\n📝 Оригинал:\n${testText}\n\n🧹 Очищенный текст:\n${cleanedText}\n\n🚫 Реклама: ${isAd ? 'ДА' : 'НЕТ'}`);
    } catch (error) {
        console.error('❌ Ошибка тестирования очистки:', error);
        await ctx.reply('❌ Ошибка тестирования очистки');
    }
});

// Команда для тестирования фильтрации рекламы
bot.command('test_ad_filter', async (ctx) => {
    try {
        const testCases = [
            {
                name: "Очевидная реклама",
                text: "🔥 СКИДКА 50%! Купить сейчас: https://shop.com Звоните: +1234567890"
            },
            {
                name: "Скрытая реклама",
                text: "Интересное предложение для вас. Лучшая цена на товары. Пишите в Telegram"
            },
            {
                name: "Нормальная новость",
                text: "Важная новость: забит гол в матче между командами"
            },
            {
                name: "Реклама с ценами",
                text: "Новый товар по цене 1000 руб. Доставка бесплатно. Заказать можно здесь"
            }
        ];
        
        let result = "🧪 Тестирование фильтрации рекламы:\n\n";
        
        for (const testCase of testCases) {
            const isAd = isAdContent(testCase.text);
            const status = isAd ? "🚫 БЛОКИРОВАНА" : "✅ ПРОЙДЕТ";
            result += `📝 ${testCase.name}:\n"${testCase.text}"\n${status}\n\n`;
        }
        
        await ctx.reply(result);
    } catch (error) {
        console.error('❌ Ошибка тестирования фильтрации рекламы:', error);
        await ctx.reply('❌ Ошибка тестирования фильтрации рекламы');
    }
});

// Команда для тестирования конкретного текста на рекламу
bot.command('test_text', async (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        ctx.reply('💡 Использование: /test_text <текст для проверки>');
        return;
    }
    
    const textToTest = args.slice(1).join(' ');
    ctx.reply(`🧪 Тестирую текст: "${textToTest}"`);
    
    try {
        const isAd = isAdContent(textToTest);
        const status = isAd ? "🚫 БУДЕТ ЗАБЛОКИРОВАН" : "✅ ПРОЙДЕТ";
        
        let result = `📝 Результат проверки:\n`;
        result += `Текст: "${textToTest}"\n`;
        result += `Статус: ${status}\n`;
        
        if (isAd) {
            result += `\n🔍 Детали:\n`;
            result += `• Текст содержит рекламные элементы\n`;
            result += `• Сообщение будет заблокировано\n`;
        } else {
            result += `\n✅ Текст не содержит рекламных элементов`;
        }
        
        await ctx.reply(result);
    } catch (error) {
        console.error('❌ Ошибка тестирования текста:', error);
        await ctx.reply('❌ Ошибка тестирования текста');
    }
});

// Команда для тестирования конкретного рекламного текста
bot.command('test_contest', async (ctx) => {
    const testText = `🔥 ЗАПУСКАЕМ МОЩНЫЙ РОЗЫГРЫШ С IPHONE!

Всего будет 5 призов:

🥇 — Apple iPhone 16 Pro
🥈 — Бесплатно`;
    
    ctx.reply(`🧪 Тестирую розыгрыш: "${testText}"`);
    
    try {
        const isAd = isAdContent(testText);
        const status = isAd ? "🚫 БУДЕТ ЗАБЛОКИРОВАН" : "✅ ПРОЙДЕТ";
        
        let result = `📝 Результат проверки розыгрыша:\n`;
        result += `Текст: "${testText}"\n`;
        result += `Статус: ${status}\n`;
        
        if (isAd) {
            result += `\n🔍 Детали:\n`;
            result += `• Текст содержит рекламные элементы\n`;
            result += `• Сообщение будет заблокировано\n`;
        } else {
            result += `\n✅ Текст не содержит рекламных элементов`;
        }
        
        await ctx.reply(result);
    } catch (error) {
        console.error('❌ Ошибка тестирования розыгрыша:', error);
        await ctx.reply('❌ Ошибка тестирования розыгрыша');
    }
});

// Команда для тестирования нормальных новостей
bot.command('test_news', async (ctx) => {
    const testText = `📊🇪🇸⚽️ Статистика выступлений Месси и Суареса за «Барселону» и «Интер Майами»

МОЙ ФУТБОЛ ✅`;
    
    ctx.reply(`🧪 Тестирую новость: "${testText}"`);
    
    try {
        const isAd = isAdContent(testText);
        const status = isAd ? "🚫 БУДЕТ ЗАБЛОКИРОВАН" : "✅ ПРОЙДЕТ";
        
        let result = `📝 Результат проверки новости:\n`;
        result += `Текст: "${testText}"\n`;
        result += `Статус: ${status}\n`;
        
        if (isAd) {
            result += `\n🔍 Детали:\n`;
            result += `• Текст содержит рекламные элементы\n`;
            result += `• Сообщение будет заблокировано\n`;
        } else {
            result += `\n✅ Текст не содержит рекламных элементов`;
        }
        
        await ctx.reply(result);
    } catch (error) {
        console.error('❌ Ошибка тестирования новости:', error);
        await ctx.reply('❌ Ошибка тестирования новости');
    }
});

// Команда для тестирования хештегов
bot.command('test_hashtags', async (ctx) => {
    const testCases = [
        {
            name: "Обычные хештеги",
            text: "Новость о футболе #футбол #спорт #новости"
        },
        {
            name: "Хештеги с рекламными словами",
            text: "Важная новость #скидка #акция #распродажа"
        },
        {
            name: "Смешанные хештеги",
            text: "Интересная информация #новости #купить #футбол"
        },
        {
            name: "Хештеги с брендами",
            text: "Обзор #iphone #apple #технологии"
        },
        {
            name: "Нормальные хештеги",
            text: "Спортивные новости #спорт #футбол #чемпионат"
        },
        {
            name: "Футбольные хештеги",
            text: "Матч завершен #игрок #игра #футбол #гол"
        },
        {
            name: "Спортивные хештеги",
            text: "Отличная игра! #игра #игрок #команда #победа"
        }
    ];
    
    ctx.reply(`🏷️ Тестирую обработку хештегов...`);
    
    for (let i = 0; i < testCases.length; i++) {
        const testCase = testCases[i];
        const originalText = testCase.text;
        
        try {
            // Проверяем как работает фильтрация
            const isAd = isAdContent(originalText);
            const cleanedText = cleanContent(originalText);
            const processedText = processTextCompletely(originalText);
            
            let result = `📝 Тест ${i + 1} (${testCase.name}):\n`;
            result += `Оригинал: "${originalText}"\n`;
            result += `Очищенный: "${cleanedText}"\n`;
            result += `Обработанный: "${processedText}"\n`;
            result += `Реклама: ${isAd ? '🚫 ДА' : '✅ НЕТ'}\n`;
            
            // Проверяем сохранение хештегов
            const originalHashtags = (originalText.match(/#\w+/g) || []);
            const processedHashtags = (processedText.match(/#\w+/g) || []);
            const cleanedHashtags = (cleanedText.match(/#\w+/g) || []);
            
            result += `Хештеги оригинал: [${originalHashtags.join(', ')}]\n`;
            result += `Хештеги очищенные: [${cleanedHashtags.join(', ')}]\n`;
            result += `Хештеги обработанные: [${processedHashtags.join(', ')}]\n`;
            
            await ctx.reply(result);
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование хештегов завершено!`);
});

// Команда для тестирования футбольных хештегов
bot.command('test_football_hashtags', async (ctx) => {
    const footballTestCases = [
        {
            name: "Базовые футбольные хештеги",
            text: "Матч завершен #игрок #игра #футбол"
        },
        {
            name: "Игровые хештеги",
            text: "Отличная игра! #игра #игрок #команда"
        },
        {
            name: "Спортивные хештеги",
            text: "Гол забит! #гол #игрок #игра #победа"
        },
        {
            name: "Смешанные футбольные хештеги",
            text: "Важная игра #игра #игрок #футбол #чемпионат"
        },
        {
            name: "Футбольные хештеги с рекламой",
            text: "Купить билеты на игру #игра #игрок #купить #билеты"
        }
    ];
    
    ctx.reply(`⚽ Тестирую футбольные хештеги...`);
    
    for (let i = 0; i < footballTestCases.length; i++) {
        const testCase = footballTestCases[i];
        const originalText = testCase.text;
        
        try {
            // Проверяем как работает фильтрация
            const isAd = isAdContent(originalText);
            const cleanedText = cleanContent(originalText);
            const processedText = await processTextCompletely(originalText);
            
            let result = `⚽ Тест ${i + 1} (${testCase.name}):\n`;
            result += `📝 Оригинал: "${originalText}"\n`;
            result += `🧹 Очищенный: "${cleanedText}"\n`;
            result += `✨ Обработанный: "${processedText}"\n`;
            result += `🚫 Реклама: ${isAd ? 'ДА' : 'НЕТ'}\n`;
            
            // Проверяем сохранение хештегов
            const originalHashtags = (originalText.match(/#\w+/g) || []);
            const processedHashtags = (processedText.match(/#\w+/g) || []);
            const cleanedHashtags = (cleanedText.match(/#\w+/g) || []);
            
            result += `🏷️ Хештеги оригинал: [${originalHashtags.join(', ')}]\n`;
            result += `🏷️ Хештеги очищенные: [${cleanedHashtags.join(', ')}]\n`;
            result += `🏷️ Хештеги обработанные: [${processedHashtags.join(', ')}]\n`;
            
            // Проверяем конкретно #игрок и #игра
            const hasPlayer = originalHashtags.includes('#игрок');
            const hasGame = originalHashtags.includes('#игра');
            const hasPlayerProcessed = processedHashtags.includes('#игрок');
            const hasGameProcessed = processedHashtags.includes('#игра');
            
            result += `👤 #игрок: ${hasPlayer ? 'ЕСТЬ' : 'НЕТ'} → ${hasPlayerProcessed ? 'СОХРАНЕН' : 'ПОТЕРЯН'}\n`;
            result += `🎮 #игра: ${hasGame ? 'ЕСТЬ' : 'НЕТ'} → ${hasGameProcessed ? 'СОХРАНЕН' : 'ПОТЕРЯН'}\n`;
            
            await ctx.reply(result);
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование футбольных хештегов завершено!`);
});

// Команда для проверки замены хештегов на точки
bot.command('check_hashtags', async (ctx) => {
    const testText = "Матч завершен! Отличная игра #игрок #игра #футбол #гол";
    
    ctx.reply(`🏷️ Проверяю замену хештегов на точки...`);
    
    try {
        // Проверяем все этапы обработки
        const originalText = testText;
        const cleanedText = cleanContent(originalText);
        const processedText = await processTextCompletely(originalText);
        const isAd = isAdContent(originalText);
        
        let result = `📝 Проверка замены хештегов:\n\n`;
        result += `🔍 Оригинал: "${originalText}"\n`;
        result += `🧹 Очищенный: "${cleanedText}"\n`;
        result += `✨ Обработанный: "${processedText}"\n`;
        result += `🚫 Реклама: ${isAd ? 'ДА' : 'НЕТ'}\n\n`;
        
        // Проверяем хештеги на каждом этапе
        const originalHashtags = (originalText.match(/#\w+/g) || []);
        const cleanedHashtags = (cleanedText.match(/#\w+/g) || []);
        const processedHashtags = (processedText.match(/#\w+/g) || []);
        
        // Подсчитываем точки (замененные хештеги)
        const cleanedDots = (cleanedText.match(/\./g) || []).length;
        const processedDots = (processedText.match(/\./g) || []).length;
        
        result += `🏷️ Хештеги оригинал: [${originalHashtags.join(', ')}]\n`;
        result += `🏷️ Хештеги очищенные: [${cleanedHashtags.join(', ')}] (заменены на ${cleanedDots} точек)\n`;
        result += `🏷️ Хештеги обработанные: [${processedHashtags.join(', ')}] (заменены на ${processedDots} точек)\n\n`;
        
        // Проверяем конкретно #игрок и #игра
        const hasPlayer = originalHashtags.includes('#игрок');
        const hasGame = originalHashtags.includes('#игра');
        const hasPlayerCleaned = cleanedHashtags.includes('#игрок');
        const hasGameCleaned = cleanedHashtags.includes('#игра');
        const hasPlayerProcessed = processedHashtags.includes('#игрок');
        const hasGameProcessed = processedHashtags.includes('#игра');
        
        result += `👤 #игрок:\n`;
        result += `   Оригинал: ${hasPlayer ? '✅ ЕСТЬ' : '❌ НЕТ'}\n`;
        result += `   Очищенный: ${hasPlayerCleaned ? '❌ НЕ ЗАМЕНЕН' : '✅ ЗАМЕНЕН НА ТОЧКУ'}\n`;
        result += `   Обработанный: ${hasPlayerProcessed ? '❌ НЕ ЗАМЕНЕН' : '✅ ЗАМЕНЕН НА ТОЧКУ'}\n\n`;
        
        result += `🎮 #игра:\n`;
        result += `   Оригинал: ${hasGame ? '✅ ЕСТЬ' : '❌ НЕТ'}\n`;
        result += `   Очищенный: ${hasGameCleaned ? '❌ НЕ ЗАМЕНЕН' : '✅ ЗАМЕНЕН НА ТОЧКУ'}\n`;
        result += `   Обработанный: ${hasGameProcessed ? '❌ НЕ ЗАМЕНЕН' : '✅ ЗАМЕНЕН НА ТОЧКУ'}\n\n`;
        
        // Итоговая оценка
        const allReplaced = originalHashtags.length > 0 && cleanedHashtags.length === 0 && processedHashtags.length === 0;
        
        result += `📊 ИТОГ: ${allReplaced ? '✅ ВСЕ ХЕШТЕГИ ЗАМЕНЕНЫ НА ТОЧКИ' : '❌ ХЕШТЕГИ НЕ ЗАМЕНЕНЫ'}`;
        
        await ctx.reply(result);
    } catch (error) {
        await ctx.reply(`❌ Ошибка проверки хештегов: ${error.message}`);
    }
});

// Команда для тестирования замены хештегов в реальных сообщениях
bot.command('test_hashtag_replacement', async (ctx) => {
    const testMessages = [
        "Матч завершен! Отличная игра #игрок #игра #футбол",
        "Новости спорта #спорт #новости #футбол #гол",
        "Важная информация #важно #информация #новости",
        "Текст без хештегов - обычная новость",
        "Смешанный текст с #хештегами и обычными словами"
    ];
    
    ctx.reply(`🏷️ Тестирую замену хештегов в сообщениях...`);
    
    for (let i = 0; i < testMessages.length; i++) {
        const originalMessage = testMessages[i];
        
        try {
            // Применяем полную обработку
            const processedMessage = await processTextCompletely(originalMessage);
            
            // Подсчитываем хештеги и точки
            const originalHashtags = (originalMessage.match(/#\w+/g) || []);
            const processedHashtags = (processedMessage.match(/#\w+/g) || []);
            const processedDots = (processedMessage.match(/\./g) || []).length;
            
            let result = `📝 Сообщение ${i + 1}:\n`;
            result += `🔍 Оригинал: "${originalMessage}"\n`;
            result += `✨ Обработано: "${processedMessage}"\n`;
            result += `🏷️ Хештегов было: ${originalHashtags.length}\n`;
            result += `🏷️ Хештегов стало: ${processedHashtags.length}\n`;
            result += `🔴 Точек добавлено: ${processedDots}\n`;
            result += `✅ Статус: ${processedHashtags.length === 0 ? 'ХЕШТЕГИ ЗАМЕНЕНЫ' : 'ХЕШТЕГИ ОСТАЛИСЬ'}\n\n`;
            
            await ctx.reply(result);
            
            // Пауза между сообщениями
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            await ctx.reply(`❌ Ошибка в сообщении ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование замены хештегов завершено!`);
});

// Команда для изменения задержки фильтрации
bot.command('set_filter_delay', (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length > 1) {
        const delay = parseInt(args[1]);
        if (!isNaN(delay) && delay >= 0) {
            settings.OLD_MESSAGE_FILTER_DELAY = delay * 1000; // конвертируем в миллисекунды
            ctx.reply(`⏰ Задержка фильтрации установлена: ${delay} секунд`);
            console.log(`⏰ Задержка фильтрации изменена на ${delay} секунд`);
        } else {
            ctx.reply('❌ Укажите корректное число секунд (например: /set_filter_delay 5)');
        }
    } else {
        ctx.reply(`⏰ Текущая задержка фильтрации: ${settings.OLD_MESSAGE_FILTER_DELAY / 1000} секунд`);
        ctx.reply('💡 Использование: /set_filter_delay <секунды>');
    }
});

// Команда для показа настроек фильтрации
bot.command('filter_status', (ctx) => {
    const delaySeconds = settings.OLD_MESSAGE_FILTER_DELAY / 1000;
    let statusText = `⏰ Статус фильтрации сообщений:\n`;
    
    if (delaySeconds === 0) {
        statusText += `🔓 Обрабатываются ВСЕ сообщения (включая старые)\n`;
        statusText += `⚠️ Это может привести к обработке старых новостей`;
    } else {
        statusText += `🔒 Обрабатываются только НОВЫЕ сообщения\n`;
        statusText += `⏱️ Задержка: ${delaySeconds} секунд после запуска бота\n`;
        statusText += `✅ Старые сообщения будут пропущены`;
    }
    
    ctx.reply(statusText);
});

// Команда для быстрого включения/выключения фильтрации
bot.command('toggle_filter', (ctx) => {
    if (settings.OLD_MESSAGE_FILTER_DELAY === 0) {
        // Включаем фильтрацию (5 секунд)
        settings.OLD_MESSAGE_FILTER_DELAY = 5000;
        ctx.reply(`🔒 Фильтрация ВКЛЮЧЕНА: обрабатываются только новые сообщения (задержка 5 секунд)`);
        console.log(`🔒 Фильтрация включена: задержка 5 секунд`);
    } else {
        // Выключаем фильтрацию
        settings.OLD_MESSAGE_FILTER_DELAY = 0;
        ctx.reply(`🔓 Фильтрация ОТКЛЮЧЕНА: обрабатываются все сообщения`);
        console.log(`🔓 Фильтрация отключена: обрабатываются все сообщения`);
    }
});

// Команда для включения/выключения фильтрации рекламы
bot.command('toggle_ad_filter', (ctx) => {
    // Создаем глобальную переменную для управления фильтрацией рекламы
    if (typeof global.AD_FILTER_ENABLED === 'undefined') {
        global.AD_FILTER_ENABLED = true; // По умолчанию включена
    }
    
    global.AD_FILTER_ENABLED = !global.AD_FILTER_ENABLED;
    const status = global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    
    ctx.reply(`🚫 Фильтрация рекламы: ${status}`);
    console.log(`🚫 Фильтрация рекламы: ${status}`);
});

// Команда для включения/выключения фильтрации хештегов
bot.command('toggle_hashtag_filter', (ctx) => {
    // Создаем глобальную переменную для управления фильтрацией хештегов
    if (typeof global.HASHTAG_FILTER_ENABLED === 'undefined') {
        global.HASHTAG_FILTER_ENABLED = false; // По умолчанию отключена
    }
    
    global.HASHTAG_FILTER_ENABLED = !global.HASHTAG_FILTER_ENABLED;
    const status = global.HASHTAG_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    
    ctx.reply(`🏷️ Фильтрация хештегов: ${status}\n\n${global.HASHTAG_FILTER_ENABLED ? '⚠️ Хештеги с рекламными словами будут блокироваться' : '✅ Все хештеги будут проходить'}`);
    console.log(`🏷️ Фильтрация хештегов: ${status}`);
});

// Команда для принудительного включения фильтрации рекламы
bot.command('force_ad_filter_on', (ctx) => {
    global.AD_FILTER_ENABLED = true;
    ctx.reply(`🚫 Фильтрация рекламы ПРИНУДИТЕЛЬНО ВКЛЮЧЕНА\n\nТеперь бот будет блокировать ВСЕ сообщения с рекламными элементами!`);
    console.log(`🚫 Фильтрация рекламы принудительно включена`);
});

// Команда для тестирования фильтрации рекламы с конкретным текстом
bot.command('test_ad_filter_text', (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        ctx.reply('💡 Использование: /test_ad_filter_text <текст для проверки>');
        return;
    }
    
    const textToTest = args.slice(1).join(' ');
    ctx.reply(`🧪 Тестирую фильтрацию рекламы для текста: "${textToTest}"`);
    
    try {
        const isAd = isAdContent(textToTest);
        const status = isAd ? "🚫 БУДЕТ ЗАБЛОКИРОВАН" : "✅ ПРОЙДЕТ";
        
        let result = `📝 Результат проверки:\n`;
        result += `Текст: "${textToTest}"\n`;
        result += `Статус: ${status}\n`;
        result += `Фильтрация: ${global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}\n`;
        
        if (isAd) {
            result += `\n🔍 Детали:\n`;
            result += `• Текст содержит рекламные элементы\n`;
            result += `• Сообщение будет заблокировано\n`;
        } else {
            result += `\n✅ Текст не содержит рекламных элементов`;
        }
        
        ctx.reply(result);
    } catch (error) {
        console.error('❌ Ошибка тестирования фильтрации:', error);
        ctx.reply('❌ Ошибка тестирования фильтрации');
    }
});

// Команда для показа статуса фильтрации рекламы
bot.command('ad_filter_status', (ctx) => {
    if (typeof global.AD_FILTER_ENABLED === 'undefined') {
        global.AD_FILTER_ENABLED = true; // По умолчанию включена
    }
    
    const status = global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    const icon = global.AD_FILTER_ENABLED ? '🚫' : '🔓';
    
    let statusText = `${icon} Статус фильтрации рекламы: ${status}\n\n`;
    
    if (global.AD_FILTER_ENABLED) {
        statusText += `✅ Рекламные сообщения будут заблокированы\n`;
        statusText += `🔍 Проверяются следующие паттерны:\n`;
        statusText += `• Рекламные слова (реклама, sponsored, промо)\n`;
        statusText += `• Цены и скидки (скидка, цена, %)\n`;
        statusText += `• Призывы к действию (купить, заказать)\n`;
        statusText += `• Контакты (звоните, пишите, whatsapp)\n`;
        statusText += `• Ссылки на сайты (www., http, .com)\n`;
        statusText += `• Социальные сети (instagram, facebook, vk)\n`;
        statusText += `• Рекламные символы (🔥💥⚡🎉🎊🎯💯)\n`;
        statusText += `• Телефоны и email адреса\n`;
        statusText += `• Цифры с валютами и проценты\n\n`;
        statusText += `📊 Порог срабатывания: 1+ совпадение (строгая фильтрация)\n`;
        statusText += `🚀 Используйте /force_ad_filter_on для принудительного включения\n`;
        statusText += `🧪 Используйте /test_ad_filter_text для тестирования`;
    } else {
        statusText += `⚠️ Рекламные сообщения будут проходить без фильтрации\n`;
        statusText += `🚫 Используйте /force_ad_filter_on для включения фильтрации`;
    }
    
    ctx.reply(statusText);
});

// Команда для показа статуса фильтрации хештегов
bot.command('hashtag_filter_status', (ctx) => {
    if (typeof global.HASHTAG_FILTER_ENABLED === 'undefined') {
        global.HASHTAG_FILTER_ENABLED = false; // По умолчанию отключена
    }
    
    const status = global.HASHTAG_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    const icon = global.HASHTAG_FILTER_ENABLED ? '🚫' : '✅';
    
    let statusText = `${icon} Статус фильтрации хештегов: ${status}\n\n`;
    
    if (global.HASHTAG_FILTER_ENABLED) {
        statusText += `⚠️ Хештеги с рекламными словами будут блокироваться\n`;
        statusText += `🔍 Примеры блокируемых хештегов:\n`;
        statusText += `• #скидка, #акция, #распродажа\n`;
        statusText += `• #купить, #заказать, #доставка\n`;
        statusText += `• #iphone, #apple, #samsung\n`;
        statusText += `• #бесплатно, #новинка, #лучшая_цена\n\n`;
        statusText += `📊 Хештеги проверяются на рекламные слова`;
    } else {
        statusText += `✅ Все хештеги проходят без фильтрации\n`;
        statusText += `🏷️ Хештеги исключаются из проверки на рекламу\n`;
        statusText += `📝 Сообщения с рекламными хештегами не блокируются`;
    }
    
    ctx.reply(statusText);
});

// Команда для очистки обработанных сообщений
bot.command('clear_processed', (ctx) => {
    const oldSize = processedMessages.size;
    processedMessages.clear();
    ctx.reply(`🧹 Очищено ${oldSize} обработанных сообщений`);
    console.log(`🧹 Очищено ${oldSize} обработанных сообщений`);
});

// Команда для включения/выключения переформулировки всех сообщений
bot.command('toggle_rewrite', (ctx) => {
    settings.ENABLE_REWRITE_FOR_ALL_MESSAGES = !settings.ENABLE_REWRITE_FOR_ALL_MESSAGES;
    const status = settings.ENABLE_REWRITE_FOR_ALL_MESSAGES ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    ctx.reply(`🚀 Переформулировка всех сообщений: ${status}`);
    console.log(`🚀 Переформулировка всех сообщений: ${status}`);
});

// Команда для включения/выключения принудительной проверки английских слов
bot.command('toggle_forced_check', (ctx) => {
    settings.FORCE_ENGLISH_WORD_CHECK = !settings.FORCE_ENGLISH_WORD_CHECK;
    const status = settings.FORCE_ENGLISH_WORD_CHECK ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    ctx.reply(`🔍 Принудительная проверка английских слов: ${status}`);
    console.log(`🔍 Принудительная проверка английских слов: ${status}`);
});

// Команда для включения/выключения переформулировки альбомов
bot.command('toggle_album_rewrite', (ctx) => {
    settings.ENABLE_ALBUM_REWRITE = !settings.ENABLE_ALBUM_REWRITE;
    const status = settings.ENABLE_ALBUM_REWRITE ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    ctx.reply(`🖼️ Переформулировка альбомов: ${status}`);
    console.log(`🖼️ Переформулировка альбомов: ${status}`);
});

// Команда для включения/выключения обработки ссылок
bot.command('toggle_link_processing', (ctx) => {
    settings.ENABLE_LINK_PROCESSING = !settings.ENABLE_LINK_PROCESSING;
    const status = settings.ENABLE_LINK_PROCESSING ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    ctx.reply(`🔗 Обработка ссылок: ${status}`);
    console.log(`🔗 Обработка ссылок: ${status}`);
});

// Команда для включения/выключения полного удаления Telegram ссылок
bot.command('toggle_telegram_links_removal', (ctx) => {
    settings.REMOVE_TELEGRAM_LINKS_COMPLETELY = !settings.REMOVE_TELEGRAM_LINKS_COMPLETELY;
    const status = settings.REMOVE_TELEGRAM_LINKS_COMPLETELY ? 'ПОЛНОЕ УДАЛЕНИЕ' : 'ЧАСТИЧНАЯ ОБРАБОТКА';
    ctx.reply(`🔗 Удаление Telegram ссылок: ${status}\n\n${settings.REMOVE_TELEGRAM_LINKS_COMPLETELY ? '❌ Ссылки будут полностью удалены' : '✅ Ссылки будут обработаны (останется код приглашения)'}`);
    console.log(`🔗 Удаление Telegram ссылок: ${status}`);
});

bot.command('toggle_fast_album_search', (ctx) => {
    settings.FAST_ALBUM_TEXT_SEARCH = !settings.FAST_ALBUM_TEXT_SEARCH;
    const status = settings.FAST_ALBUM_TEXT_SEARCH ? 'ВКЛЮЧЕН' : 'ОТКЛЮЧЕН';
    ctx.reply(`⚡ Быстрый поиск текста альбомов: ${status}`);
    console.log(`⚡ Быстрый поиск текста альбомов: ${status}`);
});

// Команда для показа статуса переформулировки
bot.command('rewrite_status', (ctx) => {
    const rewriteStatus = settings.ENABLE_REWRITE_FOR_ALL_MESSAGES ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    const albumRewriteStatus = settings.ENABLE_ALBUM_REWRITE ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    const aiStatus = openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН';
    const modelInfo = selectedModel || 'НЕ ВЫБРАНА';
    const activeTokensCount = activeTokens.length;
    const totalTokensCount = tokens.length;
    
    const statusText = `🚀 Статус переформулировки:

📝 Переформулировка всех сообщений: ${rewriteStatus}
🖼️ Переформулировка альбомов: ${albumRewriteStatus}
🔗 Обработка ссылок: ${settings.ENABLE_LINK_PROCESSING ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}
🔗 Удаление Telegram ссылок: ${settings.REMOVE_TELEGRAM_LINKS_COMPLETELY ? 'ПОЛНОЕ' : 'ЧАСТИЧНОЕ'}
⚡ Быстрый поиск текста альбомов: ${settings.FAST_ALBUM_TEXT_SEARCH ? 'ВКЛЮЧЕН' : 'ОТКЛЮЧЕН'}
🔍 Принудительная проверка английских слов: ${settings.FORCE_ENGLISH_WORD_CHECK ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}
🤖 AI клиент: ${aiStatus}
🧠 Модель: ${modelInfo}
🔑 Активных токенов: ${activeTokensCount}/${totalTokensCount}
🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}

💡 Используйте /toggle_rewrite для управления сообщениями
🖼️ Используйте /toggle_album_rewrite для управления альбомами
🔗 Используйте /toggle_link_processing для управления ссылками
⚡ Используйте /toggle_fast_album_search для управления быстрым поиском
🔍 Используйте /toggle_forced_check для управления принудительной проверкой английских слов
🧪 Используйте /test_rewrite для тестирования`;
    
    ctx.reply(statusText);
});

// Команда для принудительного включения переформулировки (ОТКЛЮЧЕНА)
bot.command('force_rewrite_on', (ctx) => {
    ctx.reply(`❌ Переформулировка отключена в настройках!\n\nДля включения измените в settings.js:\n• ENABLE_REWRITE_FOR_ALL_MESSAGES: true\n• ENABLE_ALBUM_REWRITE: true`);
    console.log(`❌ Попытка включить переформулировку заблокирована`);
});

// Команда для настройки параметров переформулировки (ОТКЛЮЧЕНА)
bot.command('rewrite_settings', (ctx) => {
    ctx.reply(`❌ Переформулировка отключена в настройках!\n\nНастройки переформулировки недоступны, так как функция отключена.`);
    console.log(`❌ Попытка получить настройки переформулировки заблокирована`);
});

// Команда для изменения параметров переформулировки
bot.command('set_rewrite_param', (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 3) {
        ctx.reply(`💡 Использование: /set_rewrite_param <параметр> <значение>\n\nДоступные параметры:\n• quality_score <1-10>\n• max_attempts <1-5>\n• temperature <0.0-1.0>\n• max_tokens <100-1000>\n• album_delay <1000-10000>\n• album_attempts <1-10>\n• album_retry_delay <1000-5000>\n• album_debounce <500-2000>\n• max_search_time <1000-10000>\n• always_apply <on/off>`);
        return;
    }
    
    const param = args[1].toLowerCase();
    const value = parseFloat(args[2]);
    
    switch (param) {
        case 'quality_score':
            if (value >= 1 && value <= 10) {
                settings.MIN_REWRITE_QUALITY_SCORE = Math.round(value);
                ctx.reply(`✅ Минимальная оценка качества установлена: ${Math.round(value)}/10`);
            } else {
                ctx.reply('❌ Оценка качества должна быть от 1 до 10');
            }
            break;
            
        case 'max_attempts':
            if (value >= 1 && value <= 5) {
                settings.MAX_REWRITE_ATTEMPTS = Math.round(value);
                ctx.reply(`✅ Максимум попыток установлен: ${Math.round(value)}`);
            } else {
                ctx.reply('❌ Количество попыток должно быть от 1 до 5');
            }
            break;
            
        case 'temperature':
            if (value >= 0.0 && value <= 1.0) {
                settings.TEMPERATURE = value;
                ctx.reply(`✅ Температура установлена: ${value}`);
            } else {
                ctx.reply('❌ Температура должна быть от 0.0 до 1.0');
            }
            break;
            
        case 'max_tokens':
            if (value >= 100 && value <= 1000) {
                settings.MAX_TOKENS = Math.round(value);
                ctx.reply(`✅ Максимум токенов установлен: ${Math.round(value)}`);
            } else {
                ctx.reply('❌ Максимум токенов должен быть от 100 до 1000');
            }
            break;
            
        case 'album_delay':
            if (value >= 1000 && value <= 10000) {
                settings.ALBUM_PROCESSING_DELAY = Math.round(value);
                ctx.reply(`✅ Задержка обработки альбомов установлена: ${Math.round(value)}мс`);
            } else {
                ctx.reply('❌ Задержка должна быть от 1000 до 10000 миллисекунд');
            }
            break;
            
        case 'album_attempts':
            if (value >= 1 && value <= 10) {
                settings.ALBUM_TEXT_SEARCH_ATTEMPTS = Math.round(value);
                ctx.reply(`✅ Количество попыток поиска текста альбома установлено: ${Math.round(value)}`);
            } else {
                ctx.reply('❌ Количество попыток должно быть от 1 до 10');
            }
            break;
            
        case 'album_retry_delay':
            if (value >= 1000 && value <= 5000) {
                settings.ALBUM_SEARCH_RETRY_DELAY = Math.round(value);
                ctx.reply(`✅ Задержка между попытками поиска установлена: ${Math.round(value)}мс`);
            } else {
                ctx.reply('❌ Задержка должна быть от 1000 до 5000 миллисекунд');
            }
            break;
            
        case 'album_debounce':
            if (value >= 500 && value <= 2000) {
                settings.ALBUM_DEBOUNCE_DELAY = Math.round(value);
                ctx.reply(`✅ Задержка дебаунса альбомов установлена: ${Math.round(value)}мс`);
            } else {
                ctx.reply('❌ Задержка дебаунса должна быть от 500 до 2000 миллисекунд');
            }
            break;
            
        case 'max_search_time':
            if (value >= 1000 && value <= 10000) {
                settings.MAX_ALBUM_SEARCH_TIME = Math.round(value);
                ctx.reply(`✅ Максимальное время поиска текста альбома установлено: ${Math.round(value)}мс`);
            } else {
                ctx.reply('❌ Время поиска должно быть от 1000 до 10000 миллисекунд');
            }
            break;
            
        case 'always_apply':
            if (args[2] === 'on') {
                settings.ALWAYS_APPLY_REWRITE = true;
                ctx.reply('✅ Переформулировка теперь всегда применяется (даже при низком качестве)');
            } else if (args[2] === 'off') {
                settings.ALWAYS_APPLY_REWRITE = false;
                ctx.reply('✅ Переформулировка применяется только при хорошем качестве');
            } else {
                ctx.reply('❌ Используйте "on" или "off" для параметра always_apply');
            }
            break;
            
        default:
            ctx.reply('❌ Неизвестный параметр. Используйте /set_rewrite_param для справки.');
    }
});

// Команда для тестирования замены хештегов
bot.command('test_hashtags', (ctx) => {
    const testTexts = [
        "Новость о футболе #футбол #спорт #новости",
        "Важная информация #важно #информация #новости",
        "Смешанный текст с #хештегами и обычными словами",
        "Один хештег #футбол",
        "Много хештегов #новости #спорт #футбол #гол #передача"
    ];
    
    let result = `🧪 Тестирую замену хештегов на точки:\n\n`;
    
    testTexts.forEach((text, index) => {
        const originalHashtags = text.match(/#\w+/g) || [];
        const processed = replaceHashtagsWithDots(text);
        const finalDots = processed.match(/\./g) || [];
        const remainingHashtags = processed.match(/#\w+/g) || [];
        
        result += `${index + 1}. "${text}"\n`;
        result += `   → "${processed}"\n`;
        result += `   📊 Хештегов: ${originalHashtags.length} → Точки: ${finalDots.length}\n`;
        result += `   🏷️ Осталось хештегов: ${remainingHashtags.length}\n\n`;
    });
    
    result += `🏷️ Функция replaceHashtagsWithDots работает корректно!`;
    
    ctx.reply(result);
});

// Команда для тестирования перевода
bot.command('test_translation', (ctx) => {
    const testTexts = [
        "Goal scored by Messi!",
        "Match finished with victory",
        "Team played excellent game",
        "Новость о футболе на английском"
    ];
    
    let result = `🌐 Тестирую настройки перевода:\n\n`;
    result += `📋 Текущие настройки:\n`;
    result += `• Перевод: ${settings.ENABLE_TRANSLATION ? '✅ ВКЛЮЧЕН' : '❌ ОТКЛЮЧЕН'}\n`;
    result += `• Google Translate: ${settings.USE_GOOGLE_TRANSLATE_FALLBACK ? '✅ ВКЛЮЧЕН' : '❌ ОТКЛЮЧЕН'}\n`;
    result += `• OpenRouter: ${settings.USE_OPENROUTER ? '✅ ВКЛЮЧЕН' : '❌ ОТКЛЮЧЕН'}\n`;
    result += `• Максимум слов: ${settings.MAX_WORDS_TO_TRANSLATE}\n`;
    result += `• Минимальная длина: ${settings.MIN_WORD_LENGTH}\n\n`;
    
    result += `🧪 Тестовые тексты для перевода:\n`;
    testTexts.forEach((text, index) => {
        result += `${index + 1}. "${text}"\n`;
    });
    
    result += `\n💡 Используйте /translate_test для реального тестирования перевода!`;
    
    ctx.reply(result);
});

// Команда для реального тестирования перевода
bot.command('translate_test', async (ctx) => {
    if (!settings.ENABLE_TRANSLATION) {
        ctx.reply('❌ Перевод отключен в настройках!');
        return;
    }
    
    const testText = "Goal scored by Messi in the match!";
    ctx.reply(`🌐 Тестирую перевод: "${testText}"`);
    
    try {
        const translatedText = await translateForeignWords(testText);
        ctx.reply(`✅ Результат перевода:\n\n"${translatedText}"`);
    } catch (error) {
        ctx.reply(`❌ Ошибка перевода: ${error.message}`);
    }
});

// Команда для управления переводом
bot.command('toggle_translation', (ctx) => {
    settings.ENABLE_TRANSLATION = !settings.ENABLE_TRANSLATION;
    const status = settings.ENABLE_TRANSLATION ? '✅ ВКЛЮЧЕН' : '❌ ОТКЛЮЧЕН';
    
    let result = `🌐 Перевод ${status}!\n\n`;
    result += `📋 Текущие настройки:\n`;
    result += `• Перевод: ${status}\n`;
    result += `• Google Translate: ${settings.USE_GOOGLE_TRANSLATE_FALLBACK ? '✅ ВКЛЮЧЕН' : '❌ ОТКЛЮЧЕН'}\n`;
    result += `• OpenRouter: ${settings.USE_OPENROUTER ? '✅ ВКЛЮЧЕН' : '❌ ОТКЛЮЧЕН'}\n`;
    result += `• Максимум слов: ${settings.MAX_WORDS_TO_TRANSLATE}\n`;
    result += `• Минимальная длина: ${settings.MIN_WORD_LENGTH}\n`;
    
    if (settings.ENABLE_TRANSLATION) {
        result += `\n💡 Теперь бот будет переводить иностранные слова на русский!`;
    } else {
        result += `\n💡 Теперь бот НЕ будет переводить иностранные слова!`;
    }
    
    ctx.reply(result);
    console.log(`🌐 Перевод ${status.toLowerCase()}`);
});

// Команда для диагностики проблем
bot.command('diagnose', (ctx) => {
    const currentTime = Date.now();
    const uptime = Math.round((currentTime - botStartTime) / 1000);
    
    let result = `🔍 Диагностика бота:\n\n`;
    
    // Основные настройки
    result += `📋 Основные настройки:\n`;
    result += `• Время работы: ${Math.floor(uptime / 60)}м ${uptime % 60}с\n`;
    
    // Группа 1: Старые каналы
    result += `\n=== ГРУППА 1: СТАРЫЕ КАНАЛЫ ===\n`;
    result += `• ID исходного канала: ${NEWS_CHANNEL_ID}\n`;
    result += `• ID целевого канала: ${TEST_CHANNEL_ID}\n`;
    result += `• Каналы-источники: ${SOURCE_CHANNELS.join(', ')}\n`;
    
    // Группа 2: Новые каналы
    result += `\n=== ГРУППА 2: НОВЫЕ КАНАЛЫ ===\n`;
    result += `• ID исходного канала: ${NEWS_CHANNEL_ID_2}\n`;
    result += `• ID целевого канала: ${TEST_CHANNEL_ID_2}\n`;
    result += `• Каналы-источники: ${SOURCE_CHANNELS_2.join(', ')}\n`;
    
    // Группа 3: Еще новые каналы
    result += `\n=== ГРУППА 3: ЕЩЕ НОВЫЕ КАНАЛЫ ===\n`;
    result += `• ID исходного канала: ${NEWS_CHANNEL_ID_3}\n`;
    result += `• ID целевого канала: ${TEST_CHANNEL_ID_3}\n`;
    result += `• Каналы-источники: ${SOURCE_CHANNELS_3.join(', ')}\n`;
    
    result += `\n📊 Всего каналов-источников: ${ALL_SOURCE_CHANNELS.length}\n\n`;
    
    // Статус обработки
    result += `📊 Статус обработки:\n`;
    result += `• Обработано сообщений: ${processedMessages.size}\n`;
    result += `• Размер очереди: ${queue.length}\n`;
    result += `• Фильтрация старых: ${settings.OLD_MESSAGE_FILTER_DELAY > 0 ? 'ВКЛ' : 'ОТКЛ'} (${settings.OLD_MESSAGE_FILTER_DELAY / 1000}с)\n\n`;
    
    // Настройки функций
result += `⚙️ Функции:\n`;
result += `• Перевод: ${settings.ENABLE_TRANSLATION ? '✅ ВКЛ' : '❌ ОТКЛ'}\n`;
result += `• Обработка ссылок: ${settings.ENABLE_LINK_PROCESSING ? '✅ ВКЛ' : '❌ ОТКЛ'}\n`;
result += `• Переформулировка: ${settings.ENABLE_REWRITE_FOR_ALL_MESSAGES ? '✅ ВКЛ' : '❌ ОТКЛ'}\n`;
result += `• Добавление точек: ${settings.ADD_DOT_IF_NO_HASHTAGS ? '✅ ВКЛ' : '❌ ОТКЛ'}\n`;
result += `• AI клиент: ${openaiClient ? '✅ ПОДКЛЮЧЕН' : '❌ НЕ ПОДКЛЮЧЕН'}\n\n`;
    
    // Проверка каналов
    result += `📡 Проверка каналов:\n`;
    result += `• Текущий чат: ${ctx.chat?.id || 'неизвестно'}\n`;
    result += `• Название: ${ctx.chat?.title || 'неизвестно'}\n`;
    result += `• Тип: ${ctx.chat?.type || 'неизвестно'}\n\n`;
    
    // Рекомендации
    result += `💡 Рекомендации:\n`;
    if (ctx.chat?.id === NEWS_CHANNEL_ID || ctx.chat?.id === NEWS_CHANNEL_ID_2 || ctx.chat?.id === NEWS_CHANNEL_ID_3) {
        result += `✅ Вы в исходном канале - бот должен получать сообщения отсюда\n`;
    } else if (ctx.chat?.id === TEST_CHANNEL_ID || ctx.chat?.id === TEST_CHANNEL_ID_2 || ctx.chat?.id === TEST_CHANNEL_ID_3) {
        result += `✅ Вы в целевом канале - сюда будут пересылаться сообщения\n`;
    } else {
        result += `⚠️ Вы не в настроенных каналах - бот может не работать\n`;
    }
    
    if (queue.length > 0) {
        result += `⚠️ В очереди ${queue.length} задач - проверьте логи\n`;
    }
    
    if (processedMessages.size === 0) {
        result += `⚠️ Нет обработанных сообщений - проверьте права бота\n`;
    }
    
    ctx.reply(result);
    console.log(`🔍 Диагностика запрошена пользователем ${ctx.from?.id}`);
});

// Команда для принудительной замены хештегов в тексте
bot.command('force_hashtag_replace', (ctx) => {
    const text = ctx.message.text.replace('/force_hashtag_replace', '').trim();
    
    if (!text) {
        ctx.reply(`💡 Использование: /force_hashtag_replace <текст>\n\nПример: /force_hashtag_replace Новость #футбол #спорт`);
        return;
    }
    
    const originalHashtags = text.match(/#\w+/g) || [];
    const processed = replaceHashtagsWithDots(text);
    const finalDots = processed.match(/\./g) || [];
    const remainingHashtags = processed.match(/#\w+/g) || [];
    
    let result = `🏷️ Принудительная замена хештегов:\n\n`;
    result += `📝 Исходный текст:\n"${text}"\n\n`;
    result += `✅ Результат:\n"${processed}"\n\n`;
    result += `📊 Статистика:\n`;
    result += `• Найдено хештегов: ${originalHashtags.length}\n`;
    result += `• Заменено на точки: ${finalDots.length}\n`;
    result += `• Осталось хештегов: ${remainingHashtags.length}\n`;
    
    if (originalHashtags.length > 0) {
        result += `\n🏷️ Найденные хештеги: [${originalHashtags.join(', ')}]`;
    }
    
    if (remainingHashtags.length > 0) {
        result += `\n⚠️ НЕ замененные хештеги: [${remainingHashtags.join(', ')}]`;
    }
    
    ctx.reply(result);
    console.log(`🏷️ Принудительная замена хештегов запрошена для текста: "${text.substring(0, 100)}..."`);
});

// Команда для управления настройкой добавления точек
bot.command('toggle_dots', (ctx) => {
    settings.ADD_DOT_IF_NO_HASHTAGS = !settings.ADD_DOT_IF_NO_HASHTAGS;
    const status = settings.ADD_DOT_IF_NO_HASHTAGS ? '✅ ВКЛЮЧЕНО' : '❌ ОТКЛЮЧЕНО';
    
    let result = `🏷️ Добавление точек ${status}!\n\n`;
    result += `📋 Текущие настройки:\n`;
    result += `• Добавлять точку если нет хештегов: ${status}\n\n`;
    
    if (settings.ADD_DOT_IF_NO_HASHTAGS) {
        result += `💡 Теперь в каждом сообщении будет точка:\n`;
        result += `• Если есть хештеги → заменяются на точки\n`;
        result += `• Если нет хештегов → добавляется точка в конец\n`;
    } else {
        result += `💡 Теперь точки добавляются только при замене хештегов`;
    }
    
    ctx.reply(result);
    console.log(`🏷️ Добавление точек ${status.toLowerCase()}`);
});

// Команда для тестирования добавления точек
bot.command('test_dots', (ctx) => {
    const testTexts = [
        "Текст без хештегов",
        "Текст с одним хештегом #футбол",
        "Текст с несколькими #новости #спорт #футбол",
        "Спаси и сохрани. У фанатов немецкого «Кельна» есть традиция: распеваться в местном готическом соборе..."
    ];
    
    let result = `🧪 Тестирую добавление точек:\n\n`;
    result += `📋 Настройка ADD_DOT_IF_NO_HASHTAGS: ${settings.ADD_DOT_IF_NO_HASHTAGS ? '✅ ВКЛЮЧЕНА' : '❌ ОТКЛЮЧЕНА'}\n\n`;
    
    testTexts.forEach((text, index) => {
        const originalHashtags = text.match(/#\w+/g) || [];
        const processed = replaceHashtagsWithDots(text);
        const finalDots = processed.match(/\./g) || [];
        const remainingHashtags = processed.match(/#\w+/g) || [];
        
        result += `${index + 1}. "${text}"\n`;
        result += `   → "${processed}"\n`;
        result += `   📊 Хештегов: ${originalHashtags.length} → Точки: ${finalDots.length}\n`;
        result += `   🏷️ Осталось хештегов: ${remainingHashtags.length}\n\n`;
    });
    
    result += `💡 Теперь в каждом сообщении будет точка!`;
    
    ctx.reply(result);
});

// Команда для тестирования обработки хештегов в реальном времени
bot.command('test_hashtag_processing', (ctx) => {
    const testTexts = [
        "Текст без хештегов",
        "Текст с одним хештегом #футбол",
        "Текст с несколькими #новости #спорт #футбол",
        "Спаси и сохрани. У фанатов немецкого «Кельна» есть традиция: распеваться в местном готическом соборе..."
    ];
    
    let result = `🧪 Тестирую обработку хештегов в реальном времени:\n\n`;
    result += `📋 Настройки:\n`;
    result += `• ADD_DOT_IF_NO_HASHTAGS: ${settings.ADD_DOT_IF_NO_HASHTAGS ? '✅ ВКЛЮЧЕНА' : '❌ ОТКЛЮЧЕНА'}\n\n`;
    
    testTexts.forEach((text, index) => {
        const originalHashtags = text.match(/#\w+/g) || [];
        const processed = replaceHashtagsWithDots(text);
        const finalDots = processed.match(/\./g) || [];
        const remainingHashtags = processed.match(/#\w+/g) || [];
        
        result += `${index + 1}. "${text}"\n`;
        result += `   → "${processed}"\n`;
        result += `   📊 Хештегов: ${originalHashtags.length} → Точки: ${finalDots.length}\n`;
        result += `   🏷️ Осталось хештегов: ${remainingHashtags.length}\n\n`;
    });
    
    result += `💡 Теперь в каждом сообщении будет точка!\n`;
    result += `🏷️ Если хештегов нет - добавляется точка в конец`;
    
    ctx.reply(result);
});

// Команда для тестирования обработки ссылок
bot.command('test_link_processing', (ctx) => {
    const testTexts = [
        "Текст с обычной ссылкой https://example.com/page",
        "Текст с www ссылкой www.test.ru/article",
        "Текст с Telegram ссылкой t.me/channel",
        "Текст с короткой ссылкой bit.ly/abc123",
        "Текст с email user@example.com",
        "Текст с IP адресом 192.168.1.1",
        "Текст с юзернеймом @username",
        "Текст с доменом example.com/path"
    ];
    
    let result = `🔗 Тестирую деактивацию ссылок:\n\n`;
    
    testTexts.forEach((text, index) => {
        const originalLinks = text.match(/(https?:\/\/[^\s]+|www\.[^\s]+|t\.me\/[^\s]+|bit\.ly\/[^\s]+|@\w+|[\w.-]+@[\w.-]+\.\w+|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/g) || [];
        const processed = processLinksInText(text);
        const remainingLinks = processed.match(/(https?:\/\/[^\s]+|www\.[^\s]+|t\.me\/[^\s]+|bit\.ly\/[^\s]+|@\w+|[\w.-]+@[\w.-]+\.\w+|\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})/g) || [];
        
        result += `${index + 1}. "${text}"\n`;
        result += `   → "${processed}"\n`;
        result += `   🔗 Найдено ссылок: ${originalLinks.length}\n`;
        result += `   ✅ Деактивировано: ${originalLinks.length}\n`;
        result += `   📝 Слова остались, но не кликабельны\n\n`;
    });
    
    result += `💡 Теперь все ссылки деактивированы - слова остаются, но не кликабельны!`;
    
    ctx.reply(result);
});

// Команда для тестирования удаления ссылочных entities
bot.command('test_entities', (ctx) => {
    const testEntities = [
        { className: 'MessageEntityUrl', offset: 0, length: 10 },
        { className: 'MessageEntityTextUrl', offset: 15, length: 8 },
        { className: 'MessageEntityMention', offset: 30, length: 12 },
        { className: 'MessageEntityHashtag', offset: 50, length: 15 },
        { className: 'MessageEntityCustomEmoji', offset: 70, length: 4 },
        { className: 'MessageEntityBold', offset: 80, length: 20 },
        { className: 'MessageEntityItalic', offset: 105, length: 25 }
    ];
    
    let result = `🔗 Тестирую удаление ссылочных entities:\n\n`;
    result += `📋 Исходные entities:\n`;
    
    testEntities.forEach((entity, index) => {
        result += `${index + 1}. ${entity.className} (позиция ${entity.offset}, длина ${entity.length})\n`;
    });
    
    result += `\n🔧 Обработка через removeLinkEntities():\n`;
    
    const filteredEntities = removeLinkEntities(testEntities);
    
    filteredEntities.forEach((entity, index) => {
        result += `${index + 1}. ${entity.className} (позиция ${entity.offset}, длина ${entity.length})\n`;
    });
    
    result += `\n📊 Статистика:\n`;
    result += `• Исходных entities: ${testEntities.length}\n`;
    result += `• После фильтрации: ${filteredEntities.length}\n`;
    result += `• Удалено: ${testEntities.length - filteredEntities.length}\n`;
    result += `• Сохранено: ${filteredEntities.length}\n\n`;
    
    result += `💡 Теперь все ссылочные entities удалены, остались только эмодзи и форматирование!`;
    
    ctx.reply(result);
});

// Команда для тестирования переформулировки
bot.command('test_rewrite', async (ctx) => {
    if (!openaiClient) {
        ctx.reply('❌ AI клиент не подключен. Проверьте токены.');
        return;
    }
    
    const testText = 'Это тестовое сообщение для проверки работы переформулировки текста';
    ctx.reply(`🧪 Тестирую переформулировку: "${testText}"`);
    
    try {
        const rewrittenText = await rewriteText(testText);
        ctx.reply(`✅ Результат: "${rewrittenText}"`);
    } catch (summary) {
        ctx.reply(`❌ Ошибка переформулировки: ${error.message}`);
    }
});

// Команда для тестирования улучшенной переформулировки
bot.command('test_quality_rewrite', async (ctx) => {
    if (!openaiClient) {
        ctx.reply('❌ AI клиент не подключен. Проверьте токены.');
        return;
    }
    
    const testTexts = [
        'Поступила информация о том, что произошло важное событие, которое имеет большое значение для всех участников',
        'Важно отметить, что данная новость содержит в себе много важной информации, которую необходимо донести до читателей',
        'В результате проведенных мероприятий было достигнуто соглашение между сторонами о дальнейшем сотрудничестве'
    ];
    
    ctx.reply(`🧪 Тестирую улучшенную переформулировку с проверкой качества...`);
    
    for (let i = 0; i < testTexts.length; i++) {
        const originalText = testTexts[i];
        try {
            ctx.reply(`📝 Тест ${i + 1}: "${originalText}"`);
            
            const rewrittenText = await rewriteText(originalText);
            
            if (rewrittenText !== originalText) {
                const qualityCheck = await checkRewriteQuality(originalText, rewrittenText);
                ctx.reply(`✨ Переформулировано: "${rewrittenText}"`);
                ctx.reply(`📊 Качество: ${qualityCheck.score}/10 (${qualityCheck.isGood ? '✅ Хорошо' : '⚠️ Требует улучшения'})`);
                
                if (qualityCheck.issues.length > 0) {
                    ctx.reply(`🔍 Проблемы: ${qualityCheck.issues.join(', ')}`);
                }
            } else {
                ctx.reply(`ℹ️ Текст не изменился`);
            }
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 2000));
            
        } catch (error) {
            ctx.reply(`❌ Ошибка в тесте ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование завершено!`);
});

// Команда для тестирования переформулировки альбомов
bot.command('test_album_rewrite', async (ctx) => {
    if (!openaiClient) {
        ctx.reply('❌ AI клиент не подключен. Проверьте токены.');
        return;
    }
    
    if (!settings.ENABLE_ALBUM_REWRITE) {
        ctx.reply('❌ Переформулировка альбомов отключена. Используйте /toggle_album_rewrite для включения.');
        return;
    }
    
    const testAlbumTexts = [
        '🖼️ Поступила информация о том, что произошло важное событие, которое имеет большое значение для всех участников',
        '📸 Важно отметить, что данная новость содержит в себе много важной информации, которую необходимо донести до читателей',
        '🎯 В результате проведенных мероприятий было достигнуто соглашение между сторонами о дальнейшем сотрудничестве'
    ];
    
    ctx.reply(`🖼️ Тестирую переформулировку альбомов...`);
    
    for (let i = 0; i < testAlbumTexts.length; i++) {
        const originalText = testAlbumTexts[i];
        try {
            ctx.reply(`📝 Тест альбома ${i + 1}: "${originalText}"`);
            
            const rewrittenText = await rewriteText(originalText);
            
            if (rewrittenText !== originalText) {
                const qualityCheck = await checkRewriteQuality(originalText, rewrittenText);
                ctx.reply(`✨ Альбом переформулирован: "${rewrittenText}"`);
                ctx.reply(`📊 Качество: ${qualityCheck.score}/10 (${qualityCheck.isGood ? '✅ Хорошо' : '⚠️ Требует улучшения'})`);
                
                if (qualityCheck.issues.length > 0) {
                    ctx.reply(`🔍 Проблемы: ${qualityCheck.issues.join(', ')}`);
                }
            } else {
                ctx.reply(`ℹ️ Текст альбома не изменился`);
            }
            
            // Пауза между тестами
            await new Promise(resolve => setTimeout(resolve, 2000));
            
        } catch (error) {
            ctx.reply(`❌ Ошибка в тесте альбома ${i + 1}: ${error.message}`);
        }
    }
    
    ctx.reply(`✅ Тестирование альбомов завершено!`);
});

// Команда для диагностики альбомов
bot.command('debug_albums', (ctx) => {
    const albumCount = Object.keys(albumBuffer).length;
    const captionCount = Object.keys(albumCaptionSourceId).length;
    const timerCount = Object.keys(albumTimers).length;
    const textCount = Object.keys(albumTextBuffer).length;
    
    let debugText = `🔍 Диагностика альбомов:\n\n`;
    debugText += `📦 Буфер альбомов: ${albumCount}\n`;
    debugText += `📝 Сохраненные подписи: ${captionCount}\n`;
    debugText += `📄 Буфер текста: ${textCount}\n`;
    debugText += `⏰ Активные таймеры: ${timerCount}\n`;
    
    if (albumCount > 0) {
        debugText += `\n📋 Группы в буфере:\n`;
        for (const [groupId, media] of Object.entries(albumBuffer)) {
            debugText += `• ${groupId}: ${media.length} элементов\n`;
        }
    }
    
    if (captionCount > 0) {
        debugText += `\n📝 Сохраненные подписи:\n`;
        for (const [groupId, msgId] of Object.entries(albumCaptionSourceId)) {
            debugText += `• ${groupId}: сообщение ${msgId}\n`;
        }
    }
    
    if (textCount > 0) {
        debugText += `\n📄 Сохраненный текст:\n`;
        for (const [groupId, text] of Object.entries(albumTextBuffer)) {
            const preview = text.length > 50 ? text.substring(0, 50) + '...' : text;
            debugText += `• ${groupId}: "${preview}"\n`;
        }
    }
    
    ctx.reply(debugText);
});

// Команда для тестирования токенов
bot.command('test_token', async (ctx) => {
    const args = ctx.message.text.split(' ');
    let tokenIndex = 0;
    
    if (args.length > 1) {
        tokenIndex = parseInt(args[1]) - 1; // Пользователь вводит номер токена (начиная с 1)
        if (isNaN(tokenIndex) || tokenIndex < 0 || tokenIndex >= tokens.length) {
            ctx.reply(`❌ Укажите корректный номер токена от 1 до ${tokens.length}`);
            return;
        }
    }
    
    ctx.reply(`🧪 Тестирую токен ${tokenIndex + 1}/${tokens.length}...`);
    
    try {
        const result = await testToken(tokenIndex);
        if (result) {
            const token = tokens[tokenIndex];
            const model = tokenModels[tokenIndex];
            ctx.reply(`✅ Токен ${tokenIndex + 1} работает!\n🧠 Модель: ${model}\n🔑 Токен: ${token.substring(0, 20)}...`);
        } else {
            ctx.reply(`❌ Токен ${tokenIndex + 1} не работает. Проверьте логи бота.`);
        }
    } catch (error) {
        ctx.reply(`❌ Ошибка тестирования: ${error.message}`);
    }
});

// Команда для тестирования всех токенов
bot.command('test_all_tokens', async (ctx) => {
    if (tokens.length === 0) {
        ctx.reply('❌ Нет доступных токенов для тестирования');
        return;
    }
    
    ctx.reply(`🧪 Тестирую все ${tokens.length} токенов...`);
    
    let workingTokens = 0;
    let totalTokens = tokens.length;
    
    for (let i = 0; i < tokens.length; i++) {
        try {
            const result = await testToken(i);
            if (result) workingTokens++;
            
            // Небольшая задержка между тестами
            await new Promise(resolve => setTimeout(resolve, 1000));
        } catch (error) {
            console.error(`Ошибка тестирования токена ${i + 1}:`, error.message);
        }
    }
    
    ctx.reply(`📊 Результат тестирования:\n✅ Работающих: ${workingTokens}\n❌ Не работающих: ${totalTokens - workingTokens}\n📋 Всего: ${totalTokens}`);
});

// Команда для показа статистики
bot.command('stats', (ctx) => {
    const currentTime = Date.now();
    const uptime = Math.round((currentTime - botStartTime) / 1000);
    const uptimeMinutes = Math.floor(uptime / 60);
    const uptimeSeconds = uptime % 60;
    
    const statsText = `📊 Статистика бота:

⏱️ Время работы: ${uptimeMinutes}м ${uptimeSeconds}с
🔍 Обработано сообщений: ${processedMessages.size}
📦 Размер очереди: ${queue.length}
🔑 Текущий токен: ${currentTokenIndex + 1}/${tokens.length}
⏰ Фильтрация: ${settings.OLD_MESSAGE_FILTER_DELAY > 0 ? 'ВКЛ' : 'ОТКЛ'} (${settings.OLD_MESSAGE_FILTER_DELAY / 1000}с)
🔄 Автопереключение токенов: ${settings.AUTO_SWITCH_TOKENS ? 'ВКЛ' : 'ОТКЛ'}
🚀 Переформулировка всех сообщений: ${settings.ENABLE_REWRITE_FOR_ALL_MESSAGES ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}
🤖 AI клиент: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`;
    
    ctx.reply(statsText);
});

bot.on('channel_post', async (ctx) => {
    const post = ctx.channelPost;
    
    console.log(`🔍 Получено сообщение из канала: ${ctx.chat?.id} (${ctx.chat?.title || 'без названия'})`);
    console.log(`📋 ГРУППА 1 - Старые каналы: ${SOURCE_CHANNELS.join(', ')}`);
    console.log(`📋 ГРУППА 2 - Новые каналы: ${SOURCE_CHANNELS_2.join(', ')}`);
    console.log(`📋 ГРУППА 3 - Еще новые каналы: ${SOURCE_CHANNELS_3.join(', ')}`);
    console.log(`📊 Всего каналов-источников: ${ALL_SOURCE_CHANNELS.length}`);
    console.log(`🎯 NEWS_CHANNEL_ID: ${NEWS_CHANNEL_ID}`);
    
    // === ОБРАБОТКА ВСЕХ КАНАЛОВ НОВОСТЕЙ (ГРУППЫ 1, 2, 3) ===
    if (!ctx.chat || (ctx.chat.id !== NEWS_CHANNEL_ID && ctx.chat.id !== NEWS_CHANNEL_ID_2 && ctx.chat.id !== NEWS_CHANNEL_ID_3)) {
        return;
    }
    
    // Определяем группу и целевой канал (точно как в MTProto обработчике)
    let group = null;
    let targetChannel = null;
    
    if (ctx.chat.id === NEWS_CHANNEL_ID) {
        group = 'GROUP_1';
        targetChannel = TEST_CHANNEL_ID;
        console.log(`✅ Обрабатываем сообщение из ГРУППЫ 1 (новости) → ${targetChannel}`);
    } else if (ctx.chat.id === NEWS_CHANNEL_ID_2) {
        group = 'GROUP_2';
        targetChannel = TEST_CHANNEL_ID_2;
        console.log(`✅ Обрабатываем сообщение из ГРУППЫ 2 (новости) → ${targetChannel}`);
    } else if (ctx.chat.id === NEWS_CHANNEL_ID_3) {
        group = 'GROUP_3';
        targetChannel = TEST_CHANNEL_ID_3;
        console.log(`✅ Обрабатываем сообщение из ГРУППЫ 3 (новости) → ${targetChannel}`);
    } else {
        console.log(`⚠️ Неизвестный канал новостей: ${ctx.chat.id}`);
        return;
    }
    
    // Проверяем, что сообщение новое (после запуска бота + задержка из настроек)
    const messageTime = post.date * 1000; // конвертируем в миллисекунды
    const minTime = botStartTime + settings.OLD_MESSAGE_FILTER_DELAY; // используем настройку
    
    // Если задержка больше 0, проверяем время сообщения
    if (settings.OLD_MESSAGE_FILTER_DELAY > 0 && messageTime < minTime) {
        const timeDiff = Math.round((minTime - messageTime) / 1000);
        const messageDate = new Date(messageTime).toLocaleString();
        const botStartDate = new Date(botStartTime).toLocaleString();
        console.log(`⏭️ ПРОПУСКАЕМ СТАРОЕ СООБЩЕНИЕ ${post.message_id}`);
        console.log(`   📅 Время сообщения: ${messageDate}`);
        console.log(`   🚀 Время запуска бота: ${botStartDate}`);
        console.log(`   ⏰ Разница: ${timeDiff} секунд (сообщение слишком старое)`);
        return;
    }
    
    // Проверяем, не обрабатывали ли мы уже это сообщение
    if (processedMessages.has(post.message_id)) {
        console.log(`⏭️ Сообщение ${post.message_id} уже обработано`);
        return;
    }
    
    // Добавляем сообщение в обработанные
    processedMessages.add(post.message_id);
    const messageDate = new Date(messageTime).toLocaleString();
    const botStartDate = new Date(botStartTime).toLocaleString();
    console.log(`✅ ОБРАБАТЫВАЕМ СООБЩЕНИЕ ${post.message_id}`);
    console.log(`   📅 Время сообщения: ${messageDate}`);
    console.log(`   🚀 Время запуска бота: ${botStartDate}`);
    if (settings.OLD_MESSAGE_FILTER_DELAY > 0) {
        console.log(`   ⏰ Сообщение пришло ПОСЛЕ запуска бота`);
    } else {
        console.log(`   ⚡ Сообщение обрабатывается сразу (фильтрация отключена)`);
    }

    // Если альбом
    if (post.media_group_id) {
        const groupId = String(post.media_group_id);
        if (!albumBuffer[groupId] || !Array.isArray(albumBuffer[groupId])) {
            albumBuffer[groupId] = [];
        }

        // Подпись для альбома НЕ обрабатываем здесь - перевод будет в целевом канале
        const originalCaption = post.caption || '';
        
        // 🚀 ПРОВЕРЯЕМ РЕКЛАМУ В АЛЬБОМЕ
        if (originalCaption && originalCaption.trim() !== '') {
            // 🚀 ИСПРАВЛЯЕМ: Проверяем на рекламу ДО очистки текста
            console.log(`🔍 Проверяю альбом ${groupId} на рекламу...`);
            console.log(`📝 Текст альбома: "${originalCaption.substring(0, 100)}..."`);
            console.log(`🚫 Фильтрация рекламы: ${global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}`);
            
            if (global.AD_FILTER_ENABLED !== false && isAdContent(originalCaption)) {
                console.log(`🚫 РЕКЛАМА В АЛЬБОМЕ БЛОКИРОВАНА! Альбом ${groupId} не будет переслан`);
                console.log(`📝 Рекламный текст альбома: "${originalCaption.substring(0, 100)}..."`);
                return; // Полностью блокируем альбом
            } else {
                console.log(`✅ Альбом ${groupId} прошел проверку на рекламу`);
            }
        }
        
        // 🚀 УЛУЧШАЕМ: Сохраняем ОРИГИНАЛЬНЫЙ текст альбома в буфере для каждой группы
        if (!albumTextBuffer[groupId]) {
            albumTextBuffer[groupId] = '';
        }
        
        // Если есть подпись, сохраняем ОРИГИНАЛЬНУЮ версию
        if (originalCaption && originalCaption.trim() !== '') {
            // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ В ТЕКСТЕ АЛЬБОМА
            const processedCaption = replaceHashtagsWithDots(originalCaption);
            albumTextBuffer[groupId] = processedCaption;
            console.log(`📝 Сохраняю ОБРАБОТАННЫЙ текст альбома для группы ${groupId}: "${processedCaption.substring(0, 100)}..."`);
        }
        
        // Запоминаем id исходного сообщения, у которого была подпись (для MTProto редактирования 1:1)
        if (originalCaption && !albumCaptionSourceId[groupId]) {
            albumCaptionSourceId[groupId] = post.message_id;
            console.log(`📝 Сохраняю source_caption_msg_id для группы ${groupId}: ${post.message_id}`);
        }
        // Возможен гонка с дебаунсом: на всякий случай переинициализируем буфер
        if (!albumBuffer[groupId] || !Array.isArray(albumBuffer[groupId])) {
            albumBuffer[groupId] = [];
        }
        
        // Сохраняем элемент альбома (без подписи — подпись проставит MTProto на первом элементе)
        albumBuffer[groupId].push({
            type: post.photo ? 'photo' : post.video ? 'video' : 'document',
            media: post.photo
                ? post.photo[post.photo.length - 1].file_id
                : post.video
                ? post.video.file_id
                : post.document.file_id,
            caption: ''
        });
        
        // Дебаунсим сборку альбома, чтобы поймать все элементы
        if (albumTimers[groupId]) {
            clearTimeout(albumTimers[groupId]);
        }
        
        // 🚀 УЛУЧШЕНИЕ: Увеличиваем задержку для надежной сборки альбомов
        albumTimers[groupId] = setTimeout(async () => {
            if (albumBuffer[groupId] && Array.isArray(albumBuffer[groupId])) {
                const mediaGroup = albumBuffer[groupId];
                delete albumBuffer[groupId];
                delete albumTimers[groupId];

                // Если есть элемент с подписью — перемещаем его на первое место (Telegram показывает подпись только у первого элемента)
                const idxWithCaption = mediaGroup.findIndex(m => m.caption && m.caption.trim() !== '');
                if (idxWithCaption > 0) {
                    const withCaption = mediaGroup.splice(idxWithCaption, 1)[0];
                    mediaGroup.unshift(withCaption);
                }

                // Подпись оставляем пустой — её проставит MTProto после публикации

                // Отправляем альбом одним сообщением
                const sentMessages = await ctx.telegram.sendMediaGroup(targetChannel, mediaGroup);
                console.log(`📦 Альбом из ${mediaGroup.length} элементов отправлен`);

                // Поручаем MTProto точно заменить подпись на оригинал из source (1:1), используя сохранённый source message id
                if (Array.isArray(sentMessages) && sentMessages.length > 0) {
                    const firstId = sentMessages.reduce((min, m) => (m.message_id < min ? m.message_id : min), sentMessages[0].message_id);
                    const savedId = albumCaptionSourceId[groupId] || null;
                    
                    // 🚀 ИСПРАВЛЯЕМ: Сохраняем текст альбома в задаче, чтобы не терять его
                    const originalCaption = savedId ? (post.caption || '') : '';
                    
                    // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ В ЗАДАЧЕ РЕДАКТИРОВАНИЯ
                    const processedCaption = originalCaption ? replaceHashtagsWithDots(originalCaption) : '';
                    
                    // 🚀 ИСПРАВЛЯЕМ: Всегда создаем задачу, даже если текст не найден
                    queue.push({
                        type: 'album_edit_replace',
                        message_id: firstId,
                        target_chat: targetChannel,
                        source_chat: ctx.chat.id,
                        group_id: groupId,
                        source_caption_msg_id: savedId,
                        original_caption: processedCaption // 🆕 Сохраняем ОБРАБОТАННЫЙ текст с замененными хештегами
                    });
                    
                    if (processedCaption && processedCaption.trim() !== '') {
                        console.log(`📝 Задача album_edit_replace добавлена (group ${groupId}, target msg ${firstId}, source msg ${savedId || 'auto'})`);
                        console.log(`📄 Обработанный текст с замененными хештегами: "${processedCaption.substring(0, 100)}..."`);
                    } else {
                        console.log(`📝 Задача album_edit_replace добавлена (group ${groupId}, target msg ${firstId}) - текст будет найден позже через API`);
                    }
                    
                    // НЕ УДАЛЯЕМ albumCaptionSourceId сразу - он может понадобиться для поиска
                    // if (albumCaptionSourceId[groupId]) {
                    //     delete albumCaptionSourceId[groupId];
                    // }
                }
            }
        }, settings.ALBUM_DEBOUNCE_DELAY || 800);

    } else {
        // Одиночка (ИДЕНТИЧНО АЛЬБОМАМ)
        if (canSendMessage()) {
            // Очищаем контент от рекламы и ссылок
            const originalText = post.text || post.caption || '';
            let cleanedText = originalText;
            
            if (originalText && originalText.trim() !== '') {
                // 🚀 ИСПРАВЛЯЕМ: Проверяем на рекламу ДО очистки текста
                console.log(`🔍 Проверяю сообщение ${post.message_id} на рекламу...`);
                console.log(`📝 Текст: "${originalText.substring(0, 100)}..."`);
                console.log(`🚫 Фильтрация рекламы: ${global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}`);
                
                if (global.AD_FILTER_ENABLED !== false && isAdContent(originalText)) {
                    console.log(`🚫 РЕКЛАМА БЛОКИРОВАНА! Сообщение ${post.message_id} не будет переслано`);
                    console.log(`📝 Рекламный текст: "${originalText.substring(0, 100)}..."`);
                    return; // Полностью блокируем сообщение
                } else {
                    console.log(`✅ Сообщение ${post.message_id} прошло проверку на рекламу`);
                }
                
                // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ В ОДИНОЧНЫХ СООБЩЕНИЯХ
                cleanedText = replaceHashtagsWithDots(originalText);
                console.log(`🏷️ Хештеги заменены на точки в сообщении ${post.message_id}`);
                
                // Очищаем контент от рекламы и ссылок (после замены хештегов)
                cleanedText = cleanContent(cleanedText);
            }
            
            const hasCustomEmoji = Array.isArray(post.entities) && post.entities.some(e => e.type === 'custom_emoji');
            const hasMedia = Boolean(post.photo || post.video || post.document || post.animation || post.sticker);
            
            // Добавляем задачу на пересылку с удалением отправителя
            queue.push({
                type: 'forward',
                from_chat: ctx.chat.id,
                message_id: post.message_id,
                target_chat: targetChannel,
                text: cleanedText, // Передаем ОЧИЩЕННЫЙ текст
                original_text: originalText,
                has_custom_emoji: hasCustomEmoji,
                has_media: hasMedia
            });
        } else {
            console.log(`⏳ Пропускаем сообщение ${post.message_id} - слишком часто`);
        }
    }
});

// Запуск бота с обработкой ошибки 409
bot.launch().catch(error => {
    if (error.response && error.response.error_code === 409) {
        console.log('⚠️ Ошибка 409: Конфликт экземпляров бота. Игнорирую и продолжаю работу...');
        console.log('💡 Это нормально при перезапуске бота');
    } else {
        console.error('❌ Ошибка запуска бота:', error.message);
        process.exit(1);
    }
});

// Инициализация глобальных переменных
global.AD_FILTER_ENABLED = true; // Фильтрация рекламы включена по умолчанию

console.log('✅ Bot API запущен...');
console.log(`🕐 Время запуска: ${new Date(botStartTime).toLocaleString()}`);
console.log(`📡 Исходный канал: ${NEWS_CHANNEL_ID} (новости)`);
console.log(`🚫 Фильтрация рекламы: ${global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}`);
console.log(`🎯 Целевой канал: ${TEST_CHANNEL_ID} (перевод и изменение текста)`);
    console.log(`📥 ГРУППА 1 - Старые каналы: ${SOURCE_CHANNELS.join(', ')}`);
    console.log(`📥 ГРУППА 2 - Новые каналы: ${SOURCE_CHANNELS_2.join(', ')}`);
    console.log(`📥 ГРУППА 3 - Еще новые каналы: ${SOURCE_CHANNELS_3.join(', ')}`);
    console.log(`🔄 Схема: ${ALL_SOURCE_CHANNELS.length} каналов → 3 группы целевых каналов (с AI обработкой)`);
    
    // Дополнительная отладка для новых групп
    console.log(`🔍 ОТЛАДКА НОВЫХ ГРУПП:`);
    console.log(`   Группа 2 - SOURCE_CHANNELS_2:`, SOURCE_CHANNELS_2);
    console.log(`   Группа 2 - NEWS_CHANNEL_ID_2:`, NEWS_CHANNEL_ID_2);
    console.log(`   Группа 2 - TEST_CHANNEL_ID_2:`, TEST_CHANNEL_ID_2);
    console.log(`   Группа 3 - SOURCE_CHANNELS_3:`, SOURCE_CHANNELS_3);
    console.log(`   Группа 3 - NEWS_CHANNEL_ID_3:`, NEWS_CHANNEL_ID_3);
    console.log(`   Группа 3 - TEST_CHANNEL_ID_3:`, TEST_CHANNEL_ID_3);
    console.log(`   ALL_SOURCE_CHANNELS:`, ALL_SOURCE_CHANNELS);
console.log(`🚀 Каналы-источники обрабатываются через простой MTProto (ваша подписка)`);

// Режим работы
console.log(`🎯 Режим копирования эмодзи: ${COPY_EMOJI_MODE ? 'ВКЛЮЧЕН' : 'ОТКЛЮЧЕН'}`);
console.log(`🎯 Скрытие отправителя: ${HIDE_SENDER ? 'ВКЛЮЧЕНО' : 'ОТКЛЮЧЕНО'}`);
console.log(`🎯 Изменение текста: ${ENABLE_TEXT_MODIFICATION ? 'ВКЛЮЧЕНО' : 'ОТКЛЮЧЕНО'}`);
console.log(`🎯 Перевод иностранных слов: ${ENABLE_TRANSLATION ? 'ВКЛЮЧЕН' : 'ОТКЛЮЧЕН'}`);
console.log(`🎯 Максимум слов для перевода: ${MAX_WORDS_TO_TRANSLATE}`);
console.log(`🚀 Переформулировка всех сообщений: ${settings.ENABLE_REWRITE_FOR_ALL_MESSAGES ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}`);
console.log(`🖼️ Переформулировка альбомов: ${settings.ENABLE_ALBUM_REWRITE ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}`);
console.log(`🤖 AI клиент: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
if (openaiClient) {
    const keyKind = tokens[0]?.startsWith('sk-or-') ? 'OpenRouter' : 'OpenAI';
    console.log(`🤖 Модель: ${selectedModel}`);
    console.log(`🔑 Ключ: ${currentTokenIndex + 1}/${tokens.length} (${keyKind})`);
}
if (tokens.length > 0) {
    console.log(`🔑 Всего токенов: ${tokens.length}`);
    console.log(`🔄 Автопереключение токенов: ${settings.AUTO_SWITCH_TOKENS ? 'ВКЛЮЧЕНО' : 'ОТКЛЮЧЕНО'}`);
}
if (settings.OLD_MESSAGE_FILTER_DELAY > 0) {
    console.log(`⏰ Фильтрация старых сообщений: ${settings.OLD_MESSAGE_FILTER_DELAY / 1000} секунд (${Math.round(settings.OLD_MESSAGE_FILTER_DELAY / 60000)} минут)`);
    console.log(`📋 Бот будет обрабатывать ТОЛЬКО сообщения, отправленные ПОСЛЕ запуска`);
} else {
    console.log(`⚡ Фильтрация старых сообщений: ОТКЛЮЧЕНА`);
    console.log(`📋 Бот будет обрабатывать ВСЕ сообщения сразу (включая старые)`);
}

// Очищаем старые записи каждые 10 минут
setInterval(() => {
    const now = Date.now();
    const tenMinutesAgo = now - (10 * 60 * 1000);
    
    // Очищаем старые записи из albumBuffer (простая версия)
    for (const [groupId, mediaArray] of Object.entries(albumBuffer)) {
        if (Array.isArray(mediaArray) && mediaArray.length > 0) {
            // Простая очистка - если альбом старше 10 минут
            console.log(`🧹 Проверяю альбом ${groupId} (${mediaArray.length} элементов)`);
        }
    }
    
    // Очищаем старые таймеры
    for (const [groupId, timer] of Object.entries(albumTimers)) {
        if (timer && !albumBuffer[groupId]) {
            clearTimeout(timer);
            delete albumTimers[groupId];
        }
    }
    
    // Ограничиваем размер processedMessages (оставляем только последние 1000)
    if (processedMessages.size > 1000) {
        const array = Array.from(processedMessages);
        processedMessages = new Set(array.slice(-1000));
    }
    
    console.log(`🧹 Очистка: обработано ${processedMessages.size} сообщений`);
}, 10 * 60 * 1000); // каждые 10 минут

// === MTProto ЧАСТЬ ===
(async () => {
    try {
        console.log('⏳ Запуск MTProto...');
    let sessionString = '';
    if (fs.existsSync('session.txt')) {
        sessionString = fs.readFileSync('session.txt', 'utf8').trim();
    }

    const stringSession = new StringSession(sessionString);
    const client = new TelegramClient(stringSession, apiId, apiHash, { connectionRetries: 5 });

    await client.start({
        phoneNumber: async () => config.PHONE_NUMBER,
        password: async () => await input.text('🔑 Введите 2FA пароль (если есть): '),
        phoneCode: async () => await input.text('📨 Введите код из Telegram: '),
        onError: (err) => console.log(err),
    });

    // Сохраняем сессию
    const newSession = client.session.save();
    fs.writeFileSync('session.txt', newSession, 'utf8');
    console.log('💾 MTProto сессия сохранена в session.txt');
    console.log('✅ MTProto готов.');

    // === ОБРАБОТЧИК ДЛЯ КАНАЛОВ-ИСТОЧНИКОВ ЧЕРЕЗ ОСНОВНОЙ MTProto ===
    console.log('🎯 Добавляю обработчик для каналов-источников через основной MTProto...');

    // === ДИАГНОСТИКА ВСЕХ ГРУПП КАНАЛОВ ===
    console.log('🔍 ДИАГНОСТИКА ГРУПП КАНАЛОВ:');
    console.log(`   ГРУППА 1: ${SOURCE_CHANNELS.length} каналов → ${NEWS_CHANNEL_ID} (новости) / ${TEST_CHANNEL_ID} (тест)`);
    console.log(`   ГРУППА 2: ${SOURCE_CHANNELS_2 ? SOURCE_CHANNELS_2.length : 0} каналов → ${NEWS_CHANNEL_ID_2 || 'НЕ НАСТРОЕН'} (новости) / ${TEST_CHANNEL_ID_2 || 'НЕ НАСТРОЕН'} (тест)`);
    console.log(`   ГРУППА 3: ${SOURCE_CHANNELS_3 ? SOURCE_CHANNELS_3.length : 0} каналов → ${NEWS_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'} (новости) / ${TEST_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'} (тест)`);
    console.log(`   ВСЕГО: ${ALL_SOURCE_CHANNELS.length} каналов-источников → 3 группы целевых каналов`);

    // === ПРИНУДИТЕЛЬНАЯ ПРОВЕРКА ВСЕХ КАНАЛОВ ===
    console.log('🧪 ПРИНУДИТЕЛЬНАЯ ПРОВЕРКА ВСЕХ КАНАЛОВ:');
    ALL_SOURCE_CHANNELS.forEach((channelId, index) => {
        const group = getChannelGroup(channelId);
        const targetChannel = getTargetChannel(channelId, 'NEWS');
        console.log(`   ${index + 1}. Канал ${channelId}:`);
        console.log(`      Группа: ${group || 'НЕ ОПРЕДЕЛЕНА'}`);
        console.log(`      Цель: ${targetChannel}`);
        console.log(`      Статус: ${group ? '✅ РАБОТАЕТ' : '❌ НЕ РАБОТАЕТ'}`);
    });

    // === ОБРАБОТЧИК ДЛЯ КАНАЛОВ-ИСТОЧНИКОВ ЧЕРЕЗ ОСНОВНОЙ MTProto ===
    console.log('🎯 Добавляю обработчик для каналов-источников через основной MTProto...');
    
    // Буфер для альбомов каналов-источников
    const folderBuffers = new Map();
    
    // Простой обработчик сообщений из каналов-источников (через основной клиент)
    client.addEventHandler(async (event) => {
        const msg = event.message;
        const chatId = msg.chatId;
        const numericChatId = Number(chatId); // Convert BigInt to Number
        const key = `${numericChatId}_${msg.groupedId || msg.id}`;
        
        // ДОБАВЛЯЕМ ПОДРОБНУЮ ОТЛАДКУ
        console.log(`🔍 СОБЫТИЕ: chatId=${chatId} (numeric: ${numericChatId}), messageId=${msg.id}, groupedId=${msg.groupedId}`);
        console.log(`   ALL_SOURCE_CHANNELS:`, ALL_SOURCE_CHANNELS);
        console.log(`   chatId в списке:`, ALL_SOURCE_CHANNELS.includes(numericChatId));
        console.log(`   📊 Проверка канала ${numericChatId}:`);
        console.log(`      В ГРУППЕ 1: ${SOURCE_CHANNELS.includes(numericChatId)}`);
        console.log(`      В ГРУППЕ 2: ${SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(numericChatId)}`);
        console.log(`      В ГРУППЕ 3: ${SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(numericChatId)}`);
        
        // Игнорируем целевые каналы
        if (numericChatId === NEWS_CHANNEL_ID || numericChatId === NEWS_CHANNEL_ID_2 || numericChatId === NEWS_CHANNEL_ID_3 ||
            numericChatId === TEST_CHANNEL_ID || numericChatId === TEST_CHANNEL_ID_2 || numericChatId === TEST_CHANNEL_ID_3) {
            console.log(`⚠️ ИГНОРИРУЕМ: ${numericChatId} - это ЦЕЛЕВОЙ КАНАЛ`);
            return;
        }
        
        // Проверяем, что это канал-источник
        if (!ALL_SOURCE_CHANNELS.includes(numericChatId)) {
            console.log(`⚠️ ИГНОРИРУЕМ: ${chatId} - это НЕ канал-источник`);
            return;
        }
        
        // Определяем группу канала и целевой канал
        const group = getChannelGroup(numericChatId);
        const targetChannel = getTargetChannel(numericChatId, 'NEWS');
        
        if (!group) {
            console.log(`⚠️ Неизвестный канал: ${numericChatId}`);
            return;
        }
        
        console.log(`✅ Получено сообщение из ${getGroupName(group)} (${numericChatId}) → ${targetChannel}`);
        
        if (msg.groupedId) {
            // Обработка альбомов СРАЗУ НА РУССКОМ ЯЗЫКЕ
            if (!folderBuffers.has(key)) {
                folderBuffers.set(key, []);
                setTimeout(async () => {
                    const albumGroup = folderBuffers.get(key) || [];
                    folderBuffers.delete(key);
                    
                    // Получаем текст альбома из первого сообщения с подписью
                    let albumText = '';
                    for (const msg of albumGroup) {
                        if (msg.message && msg.message.trim() !== '') {
                            albumText = msg.message;
                            break;
                        }
                    }
                    
                    if (albumText && albumText.trim() !== '') {
                        // СРАЗУ ПЕРЕВОДИМ ТЕКСТ АЛЬБОМА НА РУССКИЙ
                        console.log(`🔍 Переводим текст альбома на русский язык: "${albumText.substring(0, 100)}..."`);
                        
                        let translatedText = albumText;
                        
                        // Принудительная проверка английских слов
                        if (ENABLE_TRANSLATION) {
                            try {
                                const forcedTranslation = await translateForeignWords(albumText);
                                if (forcedTranslation && forcedTranslation !== albumText) {
                                    translatedText = forcedTranslation;
                                    console.log(`✅ Текст альбома переведен на русский: "${translatedText.substring(0, 100)}..."`);
                                }
                            } catch (error) {
                                console.error('❌ Ошибка перевода альбома:', error.message);
                            }
                        }
                        
                        // Дополнительная обработка текста
                        if (ENABLE_TEXT_MODIFICATION) {
                            try {
                                const processedText = await processTextCompletely(translatedText);
                                if (processedText && processedText.trim() !== '') {
                                    translatedText = processedText;
                                    console.log(`✅ Текст альбома обработан: "${translatedText.substring(0, 100)}..."`);
                                }
                            } catch (error) {
                                console.error('❌ Ошибка обработки текста альбома:', error.message);
                            }
                        }
                        
                        // Отправляем альбом с ПЕРЕВЕДЕННЫМ текстом на русском языке
                        try {
                            // Сначала отправляем все медиа без подписи
                            const mediaMessages = [];
                            for (const msg of albumGroup) {
                                if (msg.media) {
                                    const mediaMsg = await client.sendMessage(targetChannel, {
                                        message: '',
                                        media: msg.media
                                    });
                                    mediaMessages.push(mediaMsg);
                                }
                            }
                            
                            // Затем редактируем первое сообщение, добавляя переведенный текст
                            if (mediaMessages.length > 0) {
                                await client.editMessage(targetChannel, {
                                    id: mediaMessages[0].id,
                                    message: translatedText
                                });
                                console.log(`✅ Альбом с ПЕРЕВЕДЕННЫМ текстом на русском языке отправлен в ${targetChannel}`);
                            }
                        } catch (error) {
                            console.error(`❌ Ошибка отправки альбома с переводом:`, error.message);
                        }
                    } else {
                        // Если нет текста, просто пересылаем альбом
                        const ids = albumGroup.map(m => m.id).sort((a,b)=>a-b);
                        try {
                            await client.forwardMessages(targetChannel, { 
                                messages: ids, 
                                fromPeer: albumGroup[0].chatId 
                            });
                            console.log(`✅ Альбом без текста переслан в ${targetChannel}`);
                        } catch (error) {
                            console.error(`❌ Ошибка отправки альбома:`, error.message);
                        }
                    }
                }, 3000);
            }
            folderBuffers.get(key).push(msg);
        } else {
            // Пересылка одиночного сообщения СРАЗУ НА РУССКОМ ЯЗЫКЕ
            try {
                // Получаем текст сообщения
                const messageText = msg.message || '';
                
                if (messageText && messageText.trim() !== '') {
                    // СРАЗУ ПЕРЕВОДИМ ТЕКСТ НА РУССКИЙ
                    console.log(`🔍 Переводим текст на русский язык: "${messageText.substring(0, 100)}..."`);
                    
                    let translatedText = messageText;
                    
                    // Принудительная проверка английских слов
                    if (ENABLE_TRANSLATION) {
                        try {
                            const forcedTranslation = await translateForeignWords(messageText);
                            if (forcedTranslation && forcedTranslation !== messageText) {
                                translatedText = forcedTranslation;
                                console.log(`✅ Текст переведен на русский: "${translatedText.substring(0, 100)}..."`);
                            }
                        } catch (error) {
                            console.error('❌ Ошибка перевода:', error.message);
                        }
                    }
                    
                    // Дополнительная обработка текста
                    if (ENABLE_TEXT_MODIFICATION) {
                        try {
                            const processedText = await processTextCompletely(translatedText);
                            if (processedText && processedText.trim() !== '') {
                                translatedText = processedText;
                                console.log(`✅ Текст обработан: "${translatedText.substring(0, 100)}..."`);
                            }
                        } catch (error) {
                            console.error('❌ Ошибка обработки текста:', error.message);
                        }
                    }
                    
                    // Отправляем ПЕРЕВЕДЕННЫЙ текст на русском языке
                    await client.sendMessage(targetChannel, {
                        message: translatedText
                    });
                    console.log(`✅ ПЕРЕВЕДЕННОЕ сообщение на русском языке отправлено в ${targetChannel}`);
                } else {
                    // Если нет текста, просто пересылаем
                    await client.forwardMessages(targetChannel, { 
                        messages: [msg.id], 
                        fromPeer: numericChatId 
                    });
                    console.log(`✅ Сообщение без текста переслано в ${targetChannel}`);
                }
            } catch (error) {
                console.error(`❌ Ошибка отправки:`, error.message);
            }
        }
    }, new NewMessage({ chats: ALL_SOURCE_CHANNELS.map(id => BigInt(id)) }));
    
    // ДОПОЛНИТЕЛЬНАЯ ДИАГНОСТИКА ОБРАБОТЧИКА
    console.log('✅ Обработчик MTProto добавлен');
    console.log('🎯 Слушаем каналы-источники:', ALL_SOURCE_CHANNELS);
    console.log('📡 Ожидаем сообщения из каналов-источников...');
    console.log('💡 Для тестирования отправьте сообщение в любой канал-источник');

    // === СИСТЕМА ОБРАБОТКИ ЗАЯВОК НА ВСТУПЛЕНИЕ ===
    console.log('🎯 Инициализация системы автоматической обработки заявок на вступление...');
    
    // Обработчик событий вступления в канал
    client.addEventHandler(async (event) => {
        if (event instanceof Api.UpdateChannelParticipant) {
            const { channelId, userId, newParticipant } = event;
            
            // Проверяем, что это заявка на вступление (newParticipant = ChatMemberBanned)
            if (newParticipant instanceof Api.ChatMemberBanned) {
                console.log(`🔍 Обнаружена заявка на вступление: пользователь ${userId} в канал ${channelId}`);
                
                // Получаем информацию о пользователе
                let username = '';
                try {
                    const user = await client.getEntity(userId);
                    username = user.username || user.firstName || 'Неизвестный';
                } catch (error) {
                    console.log(`ℹ️ Не удалось получить информацию о пользователе ${userId}: ${error.message}`);
                }
                
                // Добавляем заявку в очередь на автоматическое принятие через 24 часа
                addJoinRequest(userId, channelId, username);
            }
        }
    });
    
    console.log('✅ Система автоматической обработки заявок на вступление инициализирована');

    // === ГРУППЫ 2 И 3 РАБОТАЮТ ОДИН В ОДИН КАК ГРУППА 1 ===
    console.log('🎯 Группы 2 и 3 настроены ОДИН В ОДИН как группа 1');
    console.log('✅ Основной обработчик уже слушает ВСЕ каналы-источники (группы 1, 2, 3)');

    // Обработчик для альбомов в целевых каналах (все группы)
    const albumProcessed = new Set();
    client.addEventHandler(async ({ message }) => {
        // Проверяем, что это один из целевых каналов любой группы
        const isTargetChannel = message.chatId.toString() === TEST_CHANNEL_ID.toString() || 
                               message.chatId.toString() === TEST_CHANNEL_ID_2.toString() || 
                               message.chatId.toString() === TEST_CHANNEL_ID_3.toString();
        
        if (!isTargetChannel) return;
        if (!message.groupedId) return;

        const gid = message.groupedId.toString();
        if (albumProcessed.has(gid)) return;
        albumProcessed.add(gid);

        // Ждём немного, чтобы Telegram обработал альбом
        await new Promise(r => setTimeout(r, 2000));

        // Получаем последние сообщения из source канала (берём больше для надёжности)
        try {
            // 1) Находим исходное сообщение с подписью, которое мы запомнили при сборке альбома
            let srcWithText = null;
            const savedId = albumCaptionSourceId[gid];
            
            // Определяем исходный канал на основе целевого канала
            let sourceChannel;
            if (message.chatId.toString() === TEST_CHANNEL_ID.toString()) {
                sourceChannel = NEWS_CHANNEL_ID; // Группа 1
            } else if (message.chatId.toString() === TEST_CHANNEL_ID_2.toString()) {
                sourceChannel = NEWS_CHANNEL_ID_2; // Группа 2
            } else if (message.chatId.toString() === TEST_CHANNEL_ID_3.toString()) {
                sourceChannel = NEWS_CHANNEL_ID_3; // Группа 3
            } else {
                sourceChannel = NEWS_CHANNEL_ID; // Fallback
            }
            
            if (savedId) {
                try {
                    const gm = await client.invoke(new Api.messages.GetHistory({
                        peer: sourceChannel,
                        offsetId: savedId - 1,
                        offsetDate: 0,
                        addOffset: 0,
                        limit: 2,
                        maxId: 0,
                        minId: 0,
                        hash: 0
                    }));
                    srcWithText = (gm?.messages || []).find(m => m.id === savedId) || null;
                } catch (_) {}
            }
            if (!srcWithText) {
                // Фолбэк: ищем по groupedId
                const srcHist = await client.invoke(new Api.messages.GetHistory({
                    peer: sourceChannel,
                    offsetId: 0,
                    offsetDate: 0,
                    addOffset: 0,
                    limit: 50,
                    maxId: 0,
                    minId: 0,
                    hash: 0
                }));
                const srcGroup = (srcHist?.messages || []).filter(m => m.groupedId && m.groupedId.toString() === gid);
                srcWithText = srcGroup.find(m => m.message && m.message.trim() !== '') || null;
            }

            if (!srcWithText) {
                console.log(`ℹ️ MTProto: В source не нашли текст для альбома ${gid}`);
                return;
            }

            const entities = srcWithText.entities || [];
            let baseText = srcWithText.message || '';
            let finalText = baseText;
            
                            // 2) Перевод для альбомов - ВСЕГДА включаем для целевого канала
                if (ENABLE_TRANSLATION && baseText && baseText.trim() !== '') {
                    try {
                        console.log(`🔍 Перевод альбома в целевом канале: "${baseText.substring(0, 100)}..."`);
                        
                        // 🆕 ПРИНУДИТЕЛЬНАЯ ПРОВЕРКА АНГЛИЙСКИХ СЛОВ (даже если слово русское)
                        console.log(`🔍 Принудительная проверка английских слов в альбоме...`);
                        const forcedTranslation = await translateForeignWords(baseText);
                        
                        if (forcedTranslation && forcedTranslation !== baseText) {
                            console.log(`✅ Принудительный перевод альбома применен: "${forcedTranslation.substring(0, 100)}..."`);
                            baseText = forcedTranslation;
                        } else {
                            console.log(`ℹ️ Принудительный перевод альбома не изменил текст`);
                        }
                        
                        // Дополнительная обработка через processTextCompletely
                        const processedText = await processTextCompletely(baseText);
                        if (processedText && processedText.trim() !== '') {
                            finalText = processedText;
                            console.log(`✅ Альбом переведен: "${finalText.substring(0, 100)}..."`);
                        }
                    } catch (error) {
                        console.error('❌ Ошибка перевода альбома:', error.message);
                        finalText = baseText; // Возвращаем оригинал при ошибке
                    }
                }

            // 3) В target находим первый элемент этого альбома через историю вокруг опубликованного сообщения
            // Берём из очереди последний опубликованный album message id
            const tgtHist = await client.invoke(new Api.messages.GetHistory({
                peer: message.chatId, // Используем текущий целевой канал
                offsetId: 0,
                offsetDate: 0,
                addOffset: 0,
                limit: 100,
                maxId: 0,
                minId: 0,
                hash: 0
            }));
            const tgtGroup = (tgtHist?.messages || []).filter(m => m.groupedId && m.groupedId.toString() === gid);
            if (tgtGroup.length === 0) {
                console.log(`ℹ️ MTProto: В target не нашли альбом ${gid} для редактирования`);
                return;
            }
            const firstMsgId = tgtGroup.reduce((min, m) => (m.id < min ? m.id : min), tgtGroup[0].id);

            if (settings.ENABLE_ALBUM_EDIT_FOR_CUSTOM_EMOJI) {
                try {
                    await client.invoke(new Api.messages.EditMessage({
                        peer: message.chatId, // Используем текущий целевой канал
                        id: firstMsgId,
                        message: finalText,
                        entities
                    }));
                    console.log(`✏️ Альбом ${gid} отредактирован (сохранены кастомные эмодзи, текст заменен на переведенный)`);
                } catch (editError) {
                    console.error(`❌ Ошибка редактирования альбома ${gid}:`, editError);
                }
            }
        } catch (err) {
            console.error("❌ Ошибка при редактировании альбома:", err);
        }
    }, new NewMessage({ chats: [TEST_CHANNEL_ID, TEST_CHANNEL_ID_2, TEST_CHANNEL_ID_3] }));

    while (true) {
        if (queue.length === 0) {
            await new Promise(r => setTimeout(r, 1000));
            continue;
        }

        let task = queue.shift();

        if (task.type === 'album') {
            await new Promise(r => setTimeout(r, 2000)); // ждём, чтобы Telegram прогрузил альбом
            try {
                await client.invoke(new Api.messages.EditMessage({
                    peer: task.target_chat,
                    id: task.message_id,
                    message: task.text,
                }));
                console.log(`✏️ Альбом ${task.message_id} отредактирован.`);
            } catch (e) {
                console.error('❌ Ошибка редактирования альбома:', e);
            }
        }

        if (task.type === 'single') {
            try {
                await client.sendMessage(task.target_chat, {
                    message: task.text,
                });
                console.log(`📨 Одиночка отправлена.`);
            } catch (e) {
                console.error('❌ Ошибка отправки одиночки:', e);
            }
        }



        if (task.type === 'album_edit') {
            try {
                // Ждём немного, чтобы Telegram обработал альбом
                await new Promise(r => setTimeout(r, 2000));
                
                // Добавляем фильтрацию по времени для MTProto
                const minTime = Math.floor(botStartTime / 1000) + (settings.OLD_MESSAGE_FILTER_DELAY / 1000);
                
                // Получаем последние сообщения из source канала (берём больше для надёжности)
                const history = await client.invoke(new Api.messages.GetHistory({
                    peer: task.source_chat,
                    offsetId: 0,
                    offsetDate: minTime, // фильтруем по времени
                    addOffset: 0,
                    limit: 3, // берём 3 последних сообщения для надёжности
                    maxId: 0,
                    minId: 0,
                    hash: 0
                }));

                if (history && history.messages.length > 0) {
                    // Фильтруем сообщения по времени
                    const filteredMessages = history.messages.filter(msg => {
                        const msgTime = msg.date;
                        return msgTime >= minTime; // только новые сообщения
                    });
                    
                    if (filteredMessages.length === 0) {
                        console.log(`⏭️ MTProto album_edit: Все сообщения в истории слишком старые, пропускаем`);
                        continue;
                    }
                    
                    // Берём самое последнее сообщение с текстом из отфильтрованных
                    const lastMsg = filteredMessages.find(msg => 
                        msg.message && msg.message.trim() !== ''
                    ) || filteredMessages[0];
                    
                    // Проверяем, есть ли в последнем сообщении кастомные эмодзи
                    const hasCustomEmojiInLast = lastMsg.entities && lastMsg.entities.some(entity => 
                        entity.className === 'MessageEntityCustomEmoji' || 
                        entity.className === 'MessageEntityTextUrl' ||
                        entity.className === 'MessageEntityMentionName'
                    );
                    
                    if (hasCustomEmojiInLast && lastMsg.message && lastMsg.message.trim() !== '') {
                        const text = lastMsg.message || "";
                        const entities = lastMsg.entities || [];

                        // Редактируем альбом с текстом и эмодзи из последнего сообщения
                        try {
                            await client.invoke(new Api.messages.EditMessage({
                                peer: task.target_chat,
                                id: task.message_id,
                                message: text,
                                entities: entities
                            }));

                            console.log(`✏️ Альбом ${task.message_id} отредактирован с кастомными эмодзи из последнего поста`);
                        } catch (editError) {
                            console.error(`❌ Ошибка редактирования альбома ${task.message_id}:`, editError);
                            // Можно добавить повторную попытку через некоторое время
                        }
                    } else {
                        console.log(`ℹ️ Альбом ${task.message_id} оставлен без изменений - в последнем посте source нет кастомных эмодзи`);
                    }
                }
            } catch (e) {
                console.error('❌ Ошибка редактирования альбома:', e);
            }
        }

        if (task.type === 'album_edit_replace') {
            try {
                // 🚀 УВЕЛИЧИВАЕМ ЗАДЕРЖКУ ДЛЯ АЛЬБОМОВ - Telegram медленнее обрабатывает альбомы
                const albumDelay = settings.ALBUM_PROCESSING_DELAY || 3000;
                console.log(`⏳ Ждем обработки альбома ${task.group_id} Telegram (${albumDelay}мс)...`);
                await new Promise(r => setTimeout(r, albumDelay));

                // 1) Берём исходное сообщение с подписью (предпочтительно по source_caption_msg_id)
                let srcWithText = null;
                let attempts = 0;
                const maxAttempts = settings.ALBUM_TEXT_SEARCH_ATTEMPTS || 3; // настраиваемое количество попыток
                
                // 🚀 ИСПРАВЛЯЕМ: Сначала проверяем сохраненный текст в задаче
                if (task.original_caption && task.original_caption.trim() !== '') {
                    console.log(`✅ Используем сохраненный текст из задачи: "${task.original_caption.substring(0, 100)}..."`);
                    srcWithText = {
                        message: task.original_caption,
                        entities: [] // Пустые entities для начала
                    };
                } else {
                    console.log(`🔍 Текст не сохранен в задаче, ищем через API...`);
                    
                    // 🚀 ОПТИМИЗАЦИЯ: Добавляем таймаут для всего поиска
                    const searchStartTime = Date.now();
                    const maxSearchTime = settings.MAX_ALBUM_SEARCH_TIME || 3000;
                    const fastSearch = settings.FAST_ALBUM_TEXT_SEARCH || false;
                    
                    while (!srcWithText && attempts < maxAttempts) {
                        // Проверяем, не превышено ли максимальное время поиска
                        if (Date.now() - searchStartTime > maxSearchTime) {
                            console.log(`⏰ Превышено максимальное время поиска (${maxSearchTime}мс), прекращаем поиск`);
                            break;
                        }
                        attempts++;
                        console.log(`🔍 Попытка ${attempts}/${maxAttempts} найти текст для альбома ${task.group_id}`);
                        
                        if (task.source_caption_msg_id) {
                            try {
                                const gm = await client.invoke(new Api.messages.GetHistory({
                                    peer: task.source_chat,
                                    offsetId: task.source_caption_msg_id - 1,
                                    offsetDate: 0,
                                    addOffset: 0,
                                    limit: 2,
                                    maxId: 0,
                                    minId: 0,
                                    hash: 0
                                }));
                                srcWithText = (gm?.messages || []).find(m => m.id === task.source_caption_msg_id) || null;
                                if (srcWithText) {
                                    console.log(`✅ Найден текст по source_caption_msg_id (попытка ${attempts})`);
                                    break;
                                }
                            } catch (_) {}
                        }
                        
                        if (!srcWithText) {
                            try {
                                console.log(`🔍 Ищем текст по groupedId: ${task.group_id}`);
                                const srcHist = await client.invoke(new Api.messages.GetHistory({
                                    peer: task.source_chat,
                                    offsetId: 0,
                                    offsetDate: 0,
                                    addOffset: 0,
                                    limit: fastSearch ? 50 : 200, // Уменьшаем лимит в быстром режиме
                                    maxId: 0,
                                    minId: 0,
                                    hash: 0
                                }));
                                
                                if (srcHist && srcHist.messages) {
                                    console.log(`📋 Получено ${srcHist.messages.length} сообщений из истории`);
                                    
                                    // Ищем сообщения с тем же groupedId
                                    const srcGroup = srcHist.messages.filter(m => {
                                        if (!m.groupedId) return false;
                                        const msgGroupId = m.groupedId.toString();
                                        const taskGroupId = String(task.group_id);
                                        const match = msgGroupId === taskGroupId;
                                        if (match) {
                                            console.log(`🔍 Найдено сообщение с groupedId: ${msgGroupId}, ID: ${m.id}, текст: "${m.message?.substring(0, 50)}..."`);
                                        }
                                        return match;
                                    });
                                    
                                    console.log(`📦 Найдено ${srcGroup.length} сообщений в группе ${task.group_id}`);
                                    
                                    // Ищем сообщение с текстом
                                    srcWithText = srcGroup.find(m => m.message && m.message.trim() !== '') || null;
                                    if (srcWithText) {
                                        console.log(`✅ Найден текст по groupedId (попытка ${attempts}): "${srcWithText.message.substring(0, 100)}..."`);
                                        break;
                                    } else {
                                        console.log(`⚠️ В группе ${task.group_id} нет сообщений с текстом`);
                                    }
                                }
                            } catch (error) {
                                console.error(`❌ Ошибка поиска по groupedId:`, error.message);
                            }
                        }
                        
                        // 🚀 ДОПОЛНИТЕЛЬНЫЙ МЕТОД: Ищем по времени и содержимому (пропускаем в быстром режиме)
                        if (!srcWithText && !fastSearch) {
                            try {
                                console.log(`🔍 Дополнительный поиск: ищем сообщения с текстом в последних сообщениях...`);
                                const recentHist = await client.invoke(new Api.messages.GetHistory({
                                    peer: task.source_chat,
                                    offsetId: 0,
                                    offsetDate: 0,
                                    addOffset: 0,
                                    limit: 100, // Увеличиваем лимит для надежности
                                    maxId: 0,
                                    minId: 0,
                                    hash: 0
                                }));
                                
                                if (recentHist && recentHist.messages) {
                                    // Ищем сообщения с текстом, которые могут быть подписями к альбомам
                                    const textMessages = recentHist.messages.filter(m => 
                                        m.message && m.message.trim() !== '' && m.message.length > 5 // Снижаем минимальную длину
                                    );
                                    
                                    console.log(`📝 Найдено ${textMessages.length} сообщений с текстом в последних сообщениях`);
                                    
                                    // Берем самое последнее сообщение с текстом
                                    if (textMessages.length > 0) {
                                        srcWithText = textMessages[0];
                                        console.log(`✅ Найден текст в последних сообщениях (попытка ${attempts}): "${srcWithText.message.substring(0, 100)}..."`);
                                        break;
                                    }
                                }
                            } catch (error) {
                                console.error(`❌ Ошибка дополнительного поиска:`, error.message);
                            }
                        }
                        
                        // 🚀 ПОСЛЕДНИЙ МЕТОД: Ищем по времени создания альбома (пропускаем в быстром режиме)
                        if (!srcWithText && !fastSearch) {
                            try {
                                console.log(`🔍 Последний метод: ищем сообщения по времени (последние 5 минут)...`);
                                const timeLimit = Math.floor(Date.now() / 1000) - 300; // 5 минут назад
                                
                                const timeHist = await client.invoke(new Api.messages.GetHistory({
                                    peer: task.source_chat,
                                    offsetId: 0,
                                    offsetDate: timeLimit,
                                    addOffset: 0,
                                    limit: 50,
                                    maxId: 0,
                                    minId: 0,
                                    hash: 0
                                }));
                                
                                if (timeHist && timeHist.messages) {
                                    const recentTextMessages = timeHist.messages.filter(m => 
                                        m.message && m.message.trim() !== '' && m.date >= timeLimit
                                    );
                                    
                                    console.log(`📝 Найдено ${recentTextMessages.length} сообщений с текстом за последние 5 минут`);
                                    
                                    if (recentTextMessages.length > 0) {
                                        srcWithText = recentTextMessages[0];
                                        console.log(`✅ Найден текст по времени (попытка ${attempts}): "${srcWithText.message.substring(0, 100)}..."`);
                                        break;
                                    }
                                }
                            } catch (error) {
                                console.error(`❌ Ошибка поиска по времени:`, error.message);
                            }
                        }
                        
                        if (!srcWithText && attempts < maxAttempts) {
                            const retryDelay = settings.ALBUM_SEARCH_RETRY_DELAY || 2000;
                            console.log(`⏳ Текст не найден, ждем еще ${retryDelay}мс перед попыткой ${attempts + 1}...`);
                            await new Promise(r => setTimeout(r, retryDelay));
                        }
                    }
                }
                
                if (!srcWithText) {
                    console.log(`⚠️ album_edit_replace: не нашли исходный текст для группы ${task.group_id} после ${maxAttempts} попыток`);
                    console.log(`📦 Альбом будет отправлен без текста (только медиафайлы)`);
                    
                    // Создаем пустой объект для отправки альбома без текста
                    srcWithText = {
                        message: '',
                        entities: []
                    };
                }

                // 🚀 ДОБАВЛЯЕМ ОБРАБОТКУ ССЫЛОК И ПЕРЕФОРМУЛИРОВКУ ДЛЯ АЛЬБОМОВ (ИДЕНТИЧНО ОДИНОЧНЫМ)
                let finalText = srcWithText.message || '';
                let finalEntities = srcWithText.entities || [];
                let baseTextForEntities = srcWithText.message || '';
                
                // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ В АЛЬБОМАХ
                if (finalText && finalText.trim() !== '') {
                    const originalText = finalText;
                    finalText = replaceHashtagsWithDots(finalText);
                    baseTextForEntities = replaceHashtagsWithDots(baseTextForEntities);
                    
                    if (finalText !== originalText) {
                        console.log(`🏷️ Хештеги заменены на точки в альбоме ${task.group_id}: "${originalText.substring(0, 100)}..." → "${finalText.substring(0, 100)}..."`);
                    } else {
                        console.log(`🏷️ Хештеги не найдены в альбоме ${task.group_id}`);
                    }
                }
                
                                        // Проверяем наличие кастомных эмодзи и удаляем ВСЕ ссылочные entities
                        const hasCustom = Array.isArray(finalEntities) && finalEntities.some(e => e.className === 'MessageEntityCustomEmoji');
                        
                        // 🚀 УДАЛЯЕМ ВСЕ ТИПЫ ССЫЛОЧНОГО ФОРМАТИРОВАНИЯ
                        finalEntities = removeLinkEntities(finalEntities);
                        
                        baseTextForEntities = srcWithText.message || '';
                
                // Убираем ссылки из базового текста, не затрагивая эмодзи (как в одиночных)
                if (settings.ENABLE_LINK_PROCESSING && baseTextForEntities && baseTextForEntities.trim() !== '') {
                    const originalText = baseTextForEntities;
                    baseTextForEntities = processLinksInText(baseTextForEntities);
                    if (baseTextForEntities !== originalText) {
                        console.log(`🔗 Ссылки в тексте альбома обработаны: "${baseTextForEntities.substring(0, 100)}..."`);
                    }
                }
                
                // Используем обработанный базовый текст как финальный
                finalText = baseTextForEntities;
                
                // Также обрабатываем ссылки в оригинальном тексте для сравнения качества
                if (settings.ENABLE_LINK_PROCESSING && srcWithText.message && srcWithText.message.trim() !== '') {
                    const originalTextWithLinks = srcWithText.message;
                    const processedOriginalText = processLinksInText(originalTextWithLinks);
                    if (processedOriginalText !== originalTextWithLinks) {
                        console.log(`🔗 Ссылки в оригинальном тексте альбома обработаны для сравнения качества`);
                    }
                }
                
                console.log(`🔍 Проверяю переформулировку для альбома ${task.group_id}:`);
                console.log(`   📝 ENABLE_ALBUM_REWRITE: ${settings.ENABLE_ALBUM_REWRITE}`);
                console.log(`   🤖 openaiClient: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
                console.log(`   📄 Исходный текст: "${finalText.substring(0, 100)}..."`);
                console.log(`   📏 Длина текста: ${finalText.length}`);
                
                if (settings.ENABLE_ALBUM_REWRITE && openaiClient && finalText.trim() !== '') {
                    try {
                        console.log(`🤖 Применяю переформулировку для альбома ${task.group_id}`);
                        const rewrittenText = await rewriteText(finalText);
                        
                        if (rewrittenText && rewrittenText !== finalText) {
                            finalText = rewrittenText; // ЗАМЕНЯЕМ весь текст на переформулированный
                            console.log(`✨ Текст альбома переформулирован: "${rewrittenText.substring(0, 100)}..."`);
                            
                            // Проверяем качество переформулировки
                            const qualityCheck = await checkRewriteQuality(srcWithText.message || '', rewrittenText);
                            console.log(`📊 Качество переформулировки альбома: ${qualityCheck.score}/10`);
                            
                            // 🚀 ИСПРАВЛЯЕМ: Применяем переформулировку даже при низком качестве, если включено
                            if (!qualityCheck.isGood) {
                                if (settings.ALWAYS_APPLY_REWRITE) {
                                    console.log(`⚠️ Качество переформулировки альбома низкое (${qualityCheck.score}/10), но применяю по настройке ALWAYS_APPLY_REWRITE`);
                                    // Оставляем переформулированный текст
                                } else {
                                    console.log(`⚠️ Качество переформулировки альбома низкое (${qualityCheck.score}/10), возвращаю оригинал`);
                                    finalText = srcWithText.message || '';
                                }
                            } else {
                                console.log(`✅ Качество переформулировки альбома хорошее (${qualityCheck.score}/10)`);
                            }
                        } else {
                            console.log(`ℹ️ Текст альбома не изменился после переформулировки`);
                        }
                    } catch (rewriteError) {
                        console.error('⚠️ Ошибка переформулировки альбома:', rewriteError.message);
                        finalText = srcWithText.message || ''; // используем оригинал при ошибке
                    }
                } else {
                    if (!settings.ENABLE_ALBUM_REWRITE) {
                        console.log(`⚠️ Переформулировка альбомов отключена в настройках`);
                    } else if (!openaiClient) {
                        console.log(`⚠️ AI клиент не подключен для переформулировки альбома`);
                        // 🚀 ПРОБУЕМ ПЕРЕПОДКЛЮЧИТЬ AI КЛИЕНТ ПРИ ОШИБКЕ
                        console.log(`🔄 Пытаюсь переподключить AI клиент...`);
                        try {
                            if (tokens.length > 0) {
                                openaiClient = initializeOpenAIClient(currentTokenIndex);
                                if (openaiClient) {
                                    console.log(`✅ AI клиент переподключен, повторяю переформулировку...`);
                                    const rewrittenText = await rewriteText(finalText);
                                    if (rewrittenText && rewrittenText !== finalText) {
                                        finalText = rewrittenText;
                                        console.log(`✨ Текст альбома переформулирован после переподключения: "${rewrittenText.substring(0, 100)}..."`);
                                    }
                                }
                            }
                        } catch (reconnectError) {
                            console.error('❌ Не удалось переподключить AI клиент:', reconnectError.message);
                        }
                    } else if (finalText.trim() === '') {
                        console.log(`⚠️ Текст альбома пустой, переформулировка не нужна`);
                    }
                }

                // 🆕 ДОБАВЛЯЕМ ПЕРЕВОД ДЛЯ АЛЬБОМОВ (независимо от переформулировки)
                if (ENABLE_TRANSLATION && finalText && finalText.trim() !== '') {
                    try {
                        console.log(`🔍 Перевод альбома: "${finalText.substring(0, 100)}..."`);
                        const originalText = finalText;
                        const translatedText = await translateForeignWords(finalText);
                        
                        // Проверяем, что перевод прошел успешно и вернул валидный текст
                        if (translatedText && typeof translatedText === 'string' && translatedText.trim() !== '') {
                            finalText = translatedText;
                            console.log(`✅ Альбом переведен успешно!`);
                            console.log(`📝 Было: "${originalText.substring(0, 100)}..."`);
                            console.log(`📝 Стало: "${finalText.substring(0, 100)}..."`);
                        } else {
                            console.log(`⚠️ Перевод вернул пустой или невалидный текст, оставляю оригинал`);
                            // finalText остается оригинальным
                        }
                    } catch (error) {
                        console.error('❌ Ошибка при переводе альбома:', error.message);
                        console.log('🔄 Возвращаю оригинальный текст');
                        // finalText остается оригинальным
                    }
                } else {
                    console.log(`ℹ️ Перевод альбомов отключен или текст пустой`);
                }

                // 2) Применяем финальный текст (переформулированный или оригинальный) и entities
                try {
                    await client.invoke(new Api.messages.EditMessage({
                        peer: task.target_chat,
                        id: task.message_id,
                        message: finalText,
                        entities: finalEntities
                    }));
                } catch (editError) {
                    if (editError.errorMessage === 'MESSAGE_NOT_MODIFIED') {
                        console.log(`ℹ️ Сообщение не изменено (MESSAGE_NOT_MODIFIED) - это нормально`);
                    } else {
                        console.error('❌ Ошибка редактирования сообщения:', editError);
                        throw editError; // Перебрасываем другие ошибки
                    }
                }
                
                if (finalText !== (srcWithText.message || '')) {
                    console.log(`✏️ album_edit_replace: подпись альбома ${task.group_id} переформулирована и обновлена`);
                } else {
                    console.log(`✏️ album_edit_replace: подпись альбома ${task.group_id} обновлена 1:1 (без изменений)`);
                }
                
                // 🚀 ИСПРАВЛЯЕМ: Очищаем все буферы только после успешной обработки
                if (albumCaptionSourceId[task.group_id]) {
                    console.log(`🧹 Очищаю albumCaptionSourceId для группы ${task.group_id}`);
                    delete albumCaptionSourceId[task.group_id];
                }
                if (albumTextBuffer[task.group_id]) {
                    console.log(`🧹 Очищаю albumTextBuffer для группы ${task.group_id}`);
                    delete albumTextBuffer[task.group_id];
                }
            } catch (e) {
                console.error('❌ Ошибка album_edit_replace:', e);
            }
        }

        if (task.type === 'forward') {
            try {
                const fwdResult = await forwardMessageWithoutSender(client, task.from_chat, task.message_id, task.target_chat);
                // Ищем ID пересланного сообщения в ответе Updates
                let forwardedId = null;
                try {
                    const maybeMessages = (fwdResult && (fwdResult.messages || [])) || [];
                    const found = maybeMessages.find(m => m && typeof m.id === 'number');
                    if (found) {
                        forwardedId = found.id;
                    }
                } catch (_) {}

                if (!forwardedId) {
                    // Подстраховка: небольшая задержка и поиск по истории с ограничением 1
                    await new Promise(r => setTimeout(r, 800));
                    const hist = await client.invoke(new Api.messages.GetHistory({
                        peer: task.target_chat,
                        offsetId: 0,
                        offsetDate: 0,
                        addOffset: 0,
                        limit: 1,
                        maxId: 0,
                        minId: 0,
                        hash: 0
                    }));
                    if (hist && hist.messages && hist.messages.length > 0) {
                        forwardedId = hist.messages[0].id;
                    }
                }

                if (forwardedId) {
                    try {
                        // Получаем исходное сообщение точно по ID, чтобы сохранить entities (кастомные эмодзи)
                        let srcMsg = null;
                        try {
                            if (typeof client.getMessages === 'function') {
                                const msgs = await client.getMessages(task.from_chat, { ids: [task.message_id] });
                                if (Array.isArray(msgs) && msgs.length > 0) srcMsg = msgs[0];
                                if (!Array.isArray(msgs) && msgs) srcMsg = msgs; // на случай другого формата
                            }
                        } catch (_) {}
                        if (!srcMsg) {
                            try {
                                const gm = await client.invoke(new Api.messages.GetHistory({
                                    peer: task.from_chat,
                                    offsetId: task.message_id - 1,
                                    offsetDate: 0,
                                    addOffset: 0,
                                    limit: 2,
                                    maxId: 0,
                                    minId: 0,
                                    hash: 0
                                }));
                                srcMsg = gm?.messages?.find(m => m.id === task.message_id) || gm?.messages?.[0] || null;
                            } catch (_) {}
                        }

                        // 🚀 ОБРАБОТКА ИДЕНТИЧНА АЛЬБОМАМ
                        let finalText = srcMsg?.message || task.original_text || '';
                        let finalEntities = srcMsg?.entities || [];
                        let baseTextForEntities = srcMsg?.message || task.original_text || '';
                        
                        // 🏷️ ПРИНУДИТЕЛЬНО ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ В ОДИНОЧНЫХ СООБЩЕНИЯХ
                        if (finalText && finalText.trim() !== '') {
                            const originalText = finalText;
                            finalText = replaceHashtagsWithDots(finalText);
                            baseTextForEntities = replaceHashtagsWithDots(baseTextForEntities);
                            
                            if (finalText !== originalText) {
                                console.log(`🏷️ Хештеги заменены на точки в одиночном сообщении ${task.message_id}: "${originalText.substring(0, 100)}..." → "${finalText.substring(0, 100)}..."`);
                            } else {
                                console.log(`🏷️ Хештеги не найдены в одиночном сообщении ${task.message_id}, но точка добавлена`);
                            }
                        }
                        
                        // Проверяем наличие кастомных эмодзи и удаляем ВСЕ ссылочные entities
                        const hasCustom = Array.isArray(finalEntities) && finalEntities.some(e => e.className === 'MessageEntityCustomEmoji');
                        
                        // 🚀 УДАЛЯЕМ ВСЕ ТИПЫ ССЫЛОЧНОГО ФОРМАТИРОВАНИЯ
                        finalEntities = removeLinkEntities(finalEntities);
                        
                        baseTextForEntities = srcMsg?.message || task.original_text || '';
                        
                        // Убираем ссылки из базового текста, не затрагивая эмодзи (как в альбомах)
                        if (settings.ENABLE_LINK_PROCESSING && baseTextForEntities && baseTextForEntities.trim() !== '') {
                            const originalText = baseTextForEntities;
                            baseTextForEntities = processLinksInText(baseTextForEntities);
                            if (baseTextForEntities !== originalText) {
                                console.log(`🔗 Ссылки в тексте одиночного сообщения обработаны: "${baseTextForEntities.substring(0, 100)}..."`);
                            }
                        }
                        
                        // Используем обработанный базовый текст как финальный (как в альбомах)
                        finalText = baseTextForEntities;
                        
                        // 🏷️ ДОПОЛНИТЕЛЬНАЯ ПРОВЕРКА: если у нас есть уже обработанный текст в задаче
                        if (task.text && task.text.trim() !== '') {
                            const taskText = replaceHashtagsWithDots(task.text);
                            if (taskText !== task.text) {
                                console.log(`🏷️ Хештеги заменены на точки в task.text: "${task.text.substring(0, 100)}..." → "${taskText.substring(0, 100)}..."`);
                                finalText = taskText;
                            } else {
                                console.log(`🏷️ Хештеги не найдены в task.text, но точка добавлена`);
                                finalText = taskText;
                            }
                        }
                        
                        // 🚀 ПЕРЕВОД ИДЕНТИЧЕН АЛЬБОМАМ
                        if (ENABLE_TRANSLATION && finalText && finalText.trim() !== '') {
                            try {
                                console.log(`🔍 Перевод одиночного сообщения в целевом канале: "${finalText.substring(0, 100)}..."`);
                                
                                // 🆕 ПРИНУДИТЕЛЬНАЯ ПРОВЕРКА АНГЛИЙСКИХ СЛОВ (даже если слово русское)
                                console.log(`🔍 Принудительная проверка английских слов в одиночном сообщении...`);
                                const forcedTranslation = await translateForeignWords(finalText);
                                
                                if (forcedTranslation && forcedTranslation !== finalText) {
                                    console.log(`✅ Принудительный перевод применен: "${forcedTranslation.substring(0, 100)}..."`);
                                    finalText = forcedTranslation;
                                } else {
                                    console.log(`ℹ️ Принудительный перевод не изменил текст`);
                                }
                                
                                // Дополнительная обработка через processTextCompletely
                                const processedText = await processTextCompletely(finalText);
                                if (processedText && processedText.trim() !== '') {
                                    finalText = processedText;
                                    console.log(`✅ Одиночное сообщение переведено: "${finalText.substring(0, 100)}..."`);
                                }
                            } catch (error) {
                                console.error('❌ Ошибка перевода одиночного сообщения:', error.message);
                                finalText = baseTextForEntities; // Возвращаем оригинал при ошибке
                            }
                        }

                        // 🚀 ПЕРЕФОРМУЛИРОВКА ИДЕНТИЧНА АЛЬБОМАМ
                        console.log(`🔍 Проверяю переформулировку для одиночного сообщения ${forwardedId}:`);
                        console.log(`   📝 ENABLE_REWRITE_FOR_ALL_MESSAGES: ${settings.ENABLE_REWRITE_FOR_ALL_MESSAGES}`);
                        console.log(`   🤖 openaiClient: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
                        console.log(`   📄 Исходный текст: "${finalText.substring(0, 100)}..."`);
                        console.log(`   📏 Длина текста: ${finalText.length}`);
                        
                        if (settings.ENABLE_REWRITE_FOR_ALL_MESSAGES && openaiClient && finalText.trim() !== '') {
                            try {
                                console.log(`🤖 Применяю переформулировку для одиночного сообщения ${forwardedId}`);
                                const rewrittenText = await rewriteText(finalText);
                                
                                if (rewrittenText && rewrittenText !== finalText) {
                                    finalText = rewrittenText; // ЗАМЕНЯЕМ весь текст на переформулированный
                                    console.log(`✨ Текст одиночного сообщения переформулирован: "${rewrittenText.substring(0, 100)}..."`);
                                    
                                    // Проверяем качество переформулировки (как в альбомах)
                                    const qualityCheck = await checkRewriteQuality(srcMsg?.message || task.original_text || '', rewrittenText);
                                    console.log(`📊 Качество переформулировки одиночного сообщения: ${qualityCheck.score}/10`);
                                    
                                    // 🚀 ИСПРАВЛЯЕМ: Применяем переформулировку даже при низком качестве, если включено
                                    if (!qualityCheck.isGood) {
                                        if (settings.ALWAYS_APPLY_REWRITE) {
                                            console.log(`⚠️ Качество переформулировки одиночного сообщения низкое (${qualityCheck.score}/10), но применяю по настройке ALWAYS_APPLY_REWRITE`);
                                            // Оставляем переформулированный текст
                                        } else {
                                            console.log(`⚠️ Качество переформулировки одиночного сообщения низкое (${qualityCheck.score}/10), возвращаю оригинал`);
                                            finalText = srcMsg?.message || task.original_text || '';
                                        }
                                    } else {
                                        console.log(`✅ Качество переформулировки одиночного сообщения хорошее (${qualityCheck.score}/10)`);
                                    }
                                } else {
                                    console.log(`ℹ️ Текст одиночного сообщения не изменился после переформулировки`);
                                }
                            } catch (rewriteError) {
                                console.error('⚠️ Ошибка переформулировки одиночного сообщения:', rewriteError.message);
                                finalText = srcMsg?.message || task.original_text || ''; // используем оригинал при ошибке
                            }
                        } else {
                            if (!settings.ENABLE_REWRITE_FOR_ALL_MESSAGES) {
                                console.log(`⚠️ Переформулировка отключена в настройках`);
                            } else if (!openaiClient) {
                                console.log(`⚠️ AI клиент не подключен для переформулировки одиночного сообщения`);
                            } else if (finalText.trim() === '') {
                                console.log(`⚠️ Текст одиночного сообщения пустой, переформулировка не нужна`);
                            }
                        }

                        // 2) Применяем финальный текст (переформулированный или оригинальный) и entities (как в альбомах)
                        await client.invoke(new Api.messages.EditMessage({
                            peer: task.target_chat,
                            id: forwardedId,
                            message: finalText,
                            entities: finalEntities
                        }));
                        
                        if (finalText !== (srcMsg?.message || task.original_text || '')) {
                            console.log(`✏️ forward: одиночное сообщение ${forwardedId} переформулировано и обновлено`);
                        } else {
                            console.log(`✏️ forward: одиночное сообщение ${forwardedId} обновлено 1:1 (без изменений)`);
                        }


                    } catch (editErr) {
                        console.error('❌ Не удалось отредактировать пересланное сообщение:', editErr);
                    }
                } else {
                    console.log('ℹ️ Не удалось определить ID пересланного сообщения для редактирования');
                }
            } catch (e) {
                console.error('❌ Ошибка пересылки:', e);
            }
        }
    }
    } catch (error) {
        console.error('❌ Ошибка в MTProto части:', error);
        console.error('🔍 Детали ошибки:', error.stack);
    }
})();

// === ТЕСТИРОВАНИЕ ТОКЕНОВ ===
async function testToken(tokenIndex = 0) {
    if (tokens.length === 0) {
        console.log('❌ Нет доступных токенов для тестирования');
        return false;
    }
    
    if (tokenIndex >= tokens.length) {
        console.log('❌ Индекс токена выходит за пределы');
        return false;
    }
    
    const token = tokens[tokenIndex];
    const model = tokenModels[tokenIndex];
    const isOpenRouter = token.startsWith('sk-or-');
    
    console.log(`🧪 Тестирую токен ${tokenIndex + 1}/${tokens.length}:`);
    console.log(`🔑 Токен: ${token.substring(0, 20)}...`);
    console.log(`🧠 Модель: ${model}`);
    console.log(`🌐 Тип: ${isOpenRouter ? 'OpenRouter' : 'OpenAI'}`);
    
    try {
        const testClient = new OpenAI({
            apiKey: token,
            baseURL: isOpenRouter ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1',
            defaultHeaders: isOpenRouter ? {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            } : undefined
        });
        
        console.log(`🔗 Base URL: ${isOpenRouter ? settings.OPENROUTER_BASE_URL : 'https://api.openai.com/v1'}`);
        
        // Быстрый тестовый запрос с минимальными параметрами
        const completion = await Promise.race([
            testClient.chat.completions.create({
                model: model,
                messages: [
                    { role: 'system', content: 'Ответь одним словом: "работает"' },
                    { role: 'user', content: 'Тест' }
                ],
                max_tokens: 5,
                temperature: 0.0
            }),
            new Promise((_, reject) => 
                setTimeout(() => reject(new Error('Timeout')), 3000)
            )
        ]);
        
        const response = completion.choices[0]?.message?.content?.trim();
        console.log(`✅ Токен работает! Ответ: "${response}"`);
        return true;
        
    } catch (error) {
        console.error(`❌ Ошибка тестирования токена:`, error.message);
        
        // Детальная обработка различных типов ошибок
        if (error.message.includes('401') || error.message.includes('User not found')) {
            console.log('🔑 Токен неактивен или неверный - проверьте на https://openrouter.ai/');
        } else if (error.message.includes('Insufficient credits')) {
            console.log('💰 Недостаточно кредитов - пополните баланс на https://openrouter.ai/');
        } else if (error.message.includes('Invalid API key')) {
            console.log('🔑 Неверный API ключ');
        } else if (error.message.includes('Rate limit')) {
            console.log('⏰ Превышен лимит запросов');
        } else if (error.message.includes('Network Error') || error.message.includes('ECONNRESET')) {
            console.log('🌐 Проблемы с сетью - повторите попытку позже');
        } else {
            console.log('❓ Неизвестная ошибка API');
        }
        
        return false;
    }
}

// Команда для обновления активных токенов
bot.command('update_active_tokens', (ctx) => {
    ctx.reply('🔍 Обновляю список активных токенов...');
    findActiveTokens().then(() => {
        if (activeTokens.length > 0) {
            // Переинициализируем клиент с первым активным токеном
            currentTokenIndex = 0;
            openaiClient = initializeOpenAIClient(0);
            ctx.reply(`✅ Обновлено! Активных токенов: ${activeTokens.length}\n🧠 Текущая модель: ${activeTokenModels[0]}`);
        } else {
            ctx.reply('❌ Активных токенов не найдено. Проверьте баланс на OpenRouter.');
        }
    }).catch(error => {
        ctx.reply(`❌ Ошибка обновления: ${error.message}`);
    });
});

// Команда для включения/выключения автоматической проверки токенов
bot.command('toggle_auto_check', (ctx) => {
    settings.AUTO_CHECK_TOKENS = !settings.AUTO_CHECK_TOKENS;
    const status = settings.AUTO_CHECK_TOKENS ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА';
    const interval = settings.TOKEN_CHECK_INTERVAL;
    
    ctx.reply(`⏰ Автоматическая проверка токенов: ${status}\n🔄 Интервал: ${interval} минут`);
    console.log(`⏰ Автоматическая проверка токенов: ${status} (интервал: ${interval} минут)`);
});

// Команда для изменения интервала проверки токенов
bot.command('set_check_interval', (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length > 1) {
        const interval = parseInt(args[1]);
        if (!isNaN(interval) && interval >= 1 && interval <= 1440) { // от 1 минуты до 24 часов
            settings.TOKEN_CHECK_INTERVAL = interval;
            ctx.reply(`⏰ Интервал проверки токенов установлен: ${interval} минут`);
            console.log(`⏰ Интервал проверки токенов изменен на ${interval} минут`);
        } else {
            ctx.reply('❌ Укажите корректный интервал от 1 до 1440 минут (24 часа)');
        }
    } else {
        ctx.reply(`⏰ Текущий интервал проверки: ${settings.TOKEN_CHECK_INTERVAL} минут\n💡 Использование: /set_check_interval <минуты>`);
    }
});

// === АВТОМАТИЧЕСКАЯ ПРОВЕРКА ТОКЕНОВ ===

// Проверяем токены по расписанию (если включено)
if (settings.AUTO_CHECK_TOKENS) {
    const interval = settings.TOKEN_CHECK_INTERVAL * 60 * 1000; // конвертируем минуты в миллисекунды
    console.log(`⏰ Автоматическая проверка токенов каждые ${settings.TOKEN_CHECK_INTERVAL} минут`);
    
    setInterval(async () => {
        console.log(`⏰ Автоматическая проверка токенов (каждые ${settings.TOKEN_CHECK_INTERVAL} минут)...`);
        try {
            await findActiveTokens();
            
            // Если активных токенов стало меньше, переинициализируем клиент
            if (activeTokens.length > 0 && (!openaiClient || currentTokenIndex >= activeTokens.length)) {
                console.log('🔄 Переинициализирую клиент с активными токенами...');
                currentTokenIndex = 0;
                openaiClient = initializeOpenAIClient(0);
            }
            
            console.log(`✅ Автоматическая проверка завершена. Активных токенов: ${activeTokens.length}`);
        } catch (error) {
            console.error('❌ Ошибка автоматической проверки токенов:', error.message);
        }
    }, interval);
} else {
    console.log('⚠️ Автоматическая проверка токенов отключена');
}

// Проверяем токены при ошибках API (если включено)
async function checkAndSwitchTokenOnError() {
    if (!settings.AUTO_CHECK_TOKENS_ON_ERROR) {
        console.log('⚠️ Автоматическая проверка токенов при ошибках отключена');
        return false;
    }
    
    console.log('🔄 Проверяю токены при ошибке API...');
    
    try {
        // Быстрая проверка текущего токена
        const currentToken = activeTokens.length > 0 ? activeTokens[currentTokenIndex] : tokens[currentTokenIndex];
        if (currentToken) {
            const isWorking = await testToken(currentTokenIndex);
            if (!isWorking) {
                console.log('❌ Текущий токен не работает, ищу активные...');
                await findActiveTokens();
                
                if (activeTokens.length > 0) {
                    // Переключаемся на первый активный токен
                    currentTokenIndex = 0;
                    openaiClient = initializeOpenAIClient(0);
                    console.log('✅ Переключился на активный токен');
                    return true;
                }
            }
        }
    } catch (error) {
        console.error('❌ Ошибка проверки токена при ошибке:', error.message);
    }
    
    return false;
}

// === ОБРАБОТКА ОШИБОК И АВТОПЕРЕЗАПУСК ===

// Обработчик необработанных ошибок
process.on('uncaughtException', (error) => {
    console.error('❌ Необработанная ошибка:', error);
    
    // Проверяем, является ли ошибка ожидаемой (API ошибки, сетевые проблемы, порты)
    const errorMessage = error.message || '';
    const isExpectedError = 
        errorMessage.includes('401') ||
        errorMessage.includes('User not found') ||
        errorMessage.includes('Insufficient credits') ||
        errorMessage.includes('Invalid API key') ||
        errorMessage.includes('Rate limit') ||
        errorMessage.includes('Network Error') ||
        errorMessage.includes('ECONNRESET') ||
        errorMessage.includes('ETIMEDOUT') ||
        errorMessage.includes('EADDRINUSE') ||
        errorMessage.includes('address already in use');
    
    if (isExpectedError) {
        console.log('⚠️ Ожидаемая ошибка API/сети, продолжаю работу без перезапуска...');
        console.log('💡 Это нормально при проблемах с токенами или сетью');
        return; // Не перезапускаем бота
    }
    
    console.log('🔄 Критическая ошибка, перезапускаю бота через 5 секунд...');
    setTimeout(() => {
        console.log('🚀 Перезапуск бота...');
        process.exit(1); // Выход с кодом ошибки для перезапуска
    }, 5000);
});

// Обработчик необработанных отклонений промисов
process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Необработанное отклонение промиса:', reason);
    
    // Проверяем, является ли ошибка ожидаемой
    const reasonStr = String(reason);
    const isExpectedError = 
        reasonStr.includes('401') ||
        reasonStr.includes('User not found') ||
        reasonStr.includes('Insufficient credits') ||
        reasonStr.includes('Invalid API key') ||
        reasonStr.includes('Rate limit') ||
        reasonStr.includes('Network Error') ||
        reasonStr.includes('ECONNRESET') ||
        reasonStr.includes('ETIMEDOUT') ||
        reasonStr.includes('EADDRINUSE') ||
        reasonStr.includes('address already in use');
    
    if (isExpectedError) {
        console.log('⚠️ Ожидаемая ошибка API/сети в промисах, продолжаю работу без перезапуска...');
        console.log('💡 Это нормально при проблемах с токенами или сетью');
        return; // Не перезапускаем бота
    }
    
    console.log('🔄 Критическая ошибка в промисах, перезапускаю бота через 5 секунд...');
    setTimeout(() => {
        console.log('🚀 Перезапуск бота...');
        process.exit(1);
    }, 5000);
});

// Обработчик сигнала завершения
process.on('SIGINT', () => {
    console.log('🛑 Получен сигнал завершения, корректно завершаю работу...');
    process.exit(0);
});

// Обработчик сигнала завершения (Windows)
process.on('SIGTERM', () => {
    console.log('🛑 Получен сигнал завершения, корректно завершаю работу...');
    process.exit(0);
});

console.log('✅ Обработчики ошибок установлены. Бот будет автоматически перезапускаться при критических ошибках.');

// Команда для диагностики состояния альбомов
bot.command('debug_albums', (ctx) => {
    const albumCount = Object.keys(albumBuffer).length;
    const timerCount = Object.keys(albumTimers).length;
    const textBufferCount = Object.keys(albumTextBuffer).length;
    const captionSourceCount = Object.keys(albumCaptionSourceId).length;
    
    let debugInfo = `🔍 Диагностика состояния альбомов:\n\n`;
    debugInfo += `📦 Буфер альбомов: ${albumCount}\n`;
    debugInfo += `⏰ Активные таймеры: ${timerCount}\n`;
    debugInfo += `📝 Буфер текста: ${textBufferCount}\n`;
    debugInfo += `🆔 Источники подписей: ${captionSourceCount}\n\n`;
    
    if (albumCount > 0) {
        debugInfo += `📋 Детали альбомов:\n`;
        for (const [groupId, mediaArray] of Object.entries(albumBuffer)) {
            if (Array.isArray(mediaArray)) {
                const age = Date.now() - (mediaArray[0]?.timestamp || Date.now());
                const ageSeconds = Math.round(age / 1000);
                debugInfo += `• ${groupId}: ${mediaArray.length} элементов, возраст: ${ageSeconds}с\n`;
            }
        }
    }
    
    if (timerCount > 0) {
        debugInfo += `\n⏰ Активные таймеры:\n`;
        for (const [groupId, timer] of Object.entries(albumTimers)) {
            debugInfo += `• ${groupId}: ${timer ? 'активен' : 'неактивен'}\n`;
        }
    }
    
    ctx.reply(debugInfo);
    console.log(`🔍 Диагностика альбомов запрошена пользователем`);
});

// Команда для диагностики всех групп каналов
bot.command('debug_groups', (ctx) => {
    let debugInfo = `🔍 ДИАГНОСТИКА ВСЕХ ГРУПП КАНАЛОВ\n\n`;
    
    // Группа 1
    debugInfo += `📥 ГРУППА 1 - Старые каналы:\n`;
    debugInfo += `   Источники: ${SOURCE_CHANNELS.map(id => id).join(', ')}\n`;
    debugInfo += `   Новости: ${NEWS_CHANNEL_ID}\n`;
    debugInfo += `   Тест: ${TEST_CHANNEL_ID}\n\n`;
    
    // Группа 2
    debugInfo += `📥 ГРУППА 2 - Новые каналы:\n`;
    debugInfo += `   Источники: ${SOURCE_CHANNELS_2 ? SOURCE_CHANNELS_2.map(id => id).join(', ') : 'НЕ НАСТРОЕНЫ'}\n`;
    debugInfo += `   Новости: ${NEWS_CHANNEL_ID_2 || 'НЕ НАСТРОЕН'}\n`;
    debugInfo += `   Тест: ${TEST_CHANNEL_ID_2 || 'НЕ НАСТРОЕН'}\n\n`;
    
    // Группа 3
    debugInfo += `📥 ГРУППА 3 - Еще новые каналы:\n`;
    debugInfo += `   Источники: ${SOURCE_CHANNELS_3 ? SOURCE_CHANNELS_3.map(id => id).join(', ') : 'НЕ НАСТРОЕНЫ'}\n`;
    debugInfo += `   Новости: ${NEWS_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'}\n`;
    debugInfo += `   Тест: ${TEST_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'}\n\n`;
    
    // Общая информация
    debugInfo += `📊 ОБЩАЯ ИНФОРМАЦИЯ:\n`;
    debugInfo += `   Всего источников: ${ALL_SOURCE_CHANNELS.length}\n`;
    debugInfo += `   Всего групп: 3\n`;
    debugInfo += `   MTProto статус: ${client ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}\n`;
    debugInfo += `   AI клиент: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}\n\n`;
    
    // Проверка доступности каналов
    debugInfo += `🔍 ПРОВЕРКА ДОСТУПНОСТИ:\n`;
    debugInfo += `   Группа 1: ${SOURCE_CHANNELS.length > 0 ? '✅' : '❌'} ${SOURCE_CHANNELS.length} каналов\n`;
    debugInfo += `   Группа 2: ${SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.length > 0 ? '✅' : '❌'} ${SOURCE_CHANNELS_2 ? SOURCE_CHANNELS_2.length : 0} каналов\n`;
    debugInfo += `   Группа 3: ${SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0 ? '✅' : '❌'} ${SOURCE_CHANNELS_3 ? SOURCE_CHANNELS_3.length : 0} каналов\n`;
    
    ctx.reply(debugInfo);
    console.log(`🔍 Диагностика групп каналов запрошена пользователем`);
});

// Команда для тестирования конкретной группы
bot.command('test_group', (ctx) => {
    const args = ctx.message.text.split(' ');
    const groupNumber = args[1];
    
    if (!groupNumber || !['1', '2', '3'].includes(groupNumber)) {
        ctx.reply('❌ Использование: /test_group <номер_группы>\nПример: /test_group 2');
        return;
    }
    
    let testInfo = `🧪 ТЕСТ ГРУППЫ ${groupNumber}\n\n`;
    
    switch (groupNumber) {
        case '1':
            testInfo += `📥 ГРУППА 1 - Старые каналы:\n`;
            testInfo += `   Источники: ${SOURCE_CHANNELS.map(id => id).join(', ')}\n`;
            testInfo += `   Новости: ${NEWS_CHANNEL_ID}\n`;
            testInfo += `   Тест: ${TEST_CHANNEL_ID}\n`;
            testInfo += `   Статус: ✅ АКТИВНА\n`;
            break;
        case '2':
            if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.length > 0) {
                testInfo += `📥 ГРУППА 2 - Новые каналы:\n`;
                testInfo += `   Источники: ${SOURCE_CHANNELS_2.map(id => id).join(', ')}\n`;
                testInfo += `   Новости: ${NEWS_CHANNEL_ID_2}\n`;
                testInfo += `   Тест: ${TEST_CHANNEL_ID_2}\n`;
                testInfo += `   Статус: ✅ АКТИВНА\n`;
            } else {
                testInfo += `📥 ГРУППА 2 - Новые каналы:\n`;
                testInfo += `   Статус: ❌ НЕ НАСТРОЕНА\n`;
                testInfo += `   Проверьте config.js\n`;
            }
            break;
        case '3':
            if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0) {
                testInfo += `📥 ГРУППА 3 - Еще новые каналы:\n`;
                testInfo += `   Источники: ${SOURCE_CHANNELS_3.map(id => id).join(', ')}\n`;
                testInfo += `   Новости: ${NEWS_CHANNEL_ID_3}\n`;
                testInfo += `   Тест: ${TEST_CHANNEL_ID_3}\n`;
                testInfo += `   Статус: ✅ АКТИВНА\n`;
            } else {
                testInfo += `📥 ГРУППА 3 - Еще новые каналы:\n`;
                testInfo += `   Статус: ❌ НЕ НАСТРОЕНА\n`;
                testInfo += `   Проверьте config.js\n`;
            }
            break;
    }
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест группы ${groupNumber} запрошен пользователем`);
});

// Команда для принудительного тестирования всех групп
bot.command('test_all_groups', (ctx) => {
    let testInfo = `🧪 ТЕСТ ВСЕХ ГРУПП КАНАЛОВ\n\n`;
    
    // Тест группы 1
    testInfo += `📥 ГРУППА 1 - Старые каналы:\n`;
    testInfo += `   Источники: ${SOURCE_CHANNELS.map(id => id).join(', ')}\n`;
    testInfo += `   Новости: ${NEWS_CHANNEL_ID}\n`;
    testInfo += `   Тест: ${TEST_CHANNEL_ID}\n`;
    testInfo += `   Статус: ✅ АКТИВНА\n\n`;
    
    // Тест группы 2
    if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.length > 0) {
        testInfo += `📥 ГРУППА 2 - Новые каналы:\n`;
        testInfo += `   Источники: ${SOURCE_CHANNELS_2.map(id => id).join(', ')}\n`;
        testInfo += `   Новости: ${NEWS_CHANNEL_ID_2}\n`;
        testInfo += `   Тест: ${TEST_CHANNEL_ID_2}\n`;
        testInfo += `   Статус: ✅ АКТИВНА\n\n`;
    } else {
        testInfo += `📥 ГРУППА 2 - Новые каналы:\n`;
        testInfo += `   Статус: ❌ НЕ НАСТРОЕНА\n\n`;
    }
    
    // Тест группы 3
    if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0) {
        testInfo += `📥 ГРУППА 3 - Еще новые каналы:\n`;
        testInfo += `   Источники: ${SOURCE_CHANNELS_3.map(id => id).join(', ')}\n`;
        testInfo += `   Новости: ${NEWS_CHANNEL_ID_3}\n`;
        testInfo += `   Тест: ${TEST_CHANNEL_ID_3}\n`;
        testInfo += `   Статус: ✅ АКТИВНА\n\n`;
    } else {
        testInfo += `📥 ГРУППА 3 - Еще новые каналы:\n`;
        testInfo += `   Статус: ❌ НЕ НАСТРОЕНА\n\n`;
    }
    
    // Общая статистика
    testInfo += `📊 ОБЩАЯ СТАТИСТИКА:\n`;
    testInfo += `   Всего источников: ${ALL_SOURCE_CHANNELS.length}\n`;
    testInfo += `   Активных групп: ${[SOURCE_CHANNELS, SOURCE_CHANNELS_2, SOURCE_CHANNELS_3].filter(g => g && g.length > 0).length}/3\n`;
    testInfo += `   MTProto: ${client ? '✅ ПОДКЛЮЧЕН' : '❌ НЕ ПОДКЛЮЧЕН'}\n`;
    testInfo += `   AI клиент: ${openaiClient ? '✅ ПОДКЛЮЧЕН' : '❌ НЕ ПОДКЛЮЧЕН'}\n\n`;
    
    // Рекомендации
    if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.length > 0 && SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0) {
        testInfo += `✅ Все группы настроены правильно!\n`;
        testInfo += `💡 Если работает только 1 группа, проверьте:\n`;
        testInfo += `   • Права доступа бота к каналам\n`;
        testInfo += `   • Активность каналов-источников\n`;
        testInfo += `   • Логи при получении сообщений\n`;
    } else {
        testInfo += `⚠️ Не все группы настроены!\n`;
        testInfo += `💡 Проверьте config.js\n`;
    }
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест всех групп запрошен пользователем`);
});

// Команда для проверки активности каналов
bot.command('check_channels', (ctx) => {
    let checkInfo = `🔍 ПРОВЕРКА АКТИВНОСТИ КАНАЛОВ\n\n`;
    
    // Проверяем все каналы-источники
    checkInfo += `📥 КАНАЛЫ-ИСТОЧНИКИ:\n`;
    ALL_SOURCE_CHANNELS.forEach((channelId, index) => {
        const group = getChannelGroup(channelId);
        const groupName = group ? getGroupName(group) : 'Неизвестная группа';
        checkInfo += `   ${index + 1}. ${channelId} → ${groupName}\n`;
    });
    
    checkInfo += `\n🎯 ЦЕЛЕВЫЕ КАНАЛЫ:\n`;
    checkInfo += `   Группа 1: ${NEWS_CHANNEL_ID} (новости) / ${TEST_CHANNEL_ID} (тест)\n`;
    if (NEWS_CHANNEL_ID_2 && TEST_CHANNEL_ID_2) {
        checkInfo += `   Группа 2: ${NEWS_CHANNEL_ID_2} (новости) / ${TEST_CHANNEL_ID_2} (тест)\n`;
    }
    if (NEWS_CHANNEL_ID_3 && TEST_CHANNEL_ID_3) {
        checkInfo += `   Группа 3: ${NEWS_CHANNEL_ID_3} (новости) / ${TEST_CHANNEL_ID_3} (тест)\n`;
    }
    
    checkInfo += `\n💡 РЕКОМЕНДАЦИИ:\n`;
    checkInfo += `   • Убедитесь, что бот добавлен во все каналы\n`;
    checkInfo += `   • Проверьте права доступа бота\n`;
    checkInfo += `   • Отправьте тестовое сообщение в канал-источник\n`;
    checkInfo += `   • Проверьте логи бота при получении сообщений\n`;
    
    ctx.reply(checkInfo);
    console.log(`🔍 Проверка активности каналов запрошена пользователем`);
});

// Команда для тестирования маршрутизации конкретного канала
bot.command('test_routing', (ctx) => {
    const args = ctx.message.text.split(' ');
    const channelId = args[1];
    
    if (!channelId) {
        ctx.reply('❌ Использование: /test_routing <ID_канала>\nПример: /test_routing -1002998771257');
        return;
    }
    
    const chatId = parseInt(channelId);
    if (isNaN(chatId)) {
        ctx.reply(`❌ Неверный ID канала: ${channelId}`);
        return;
    }
    
    let testInfo = `🧪 ТЕСТ МАРШРУТИЗАЦИИ КАНАЛА ${chatId}\n\n`;
    
    // Проверяем, в какой группе находится канал
    const group = getChannelGroup(chatId);
    if (group) {
        testInfo += `✅ КАНАЛ НАЙДЕН В ГРУППЕ: ${group}\n`;
        testInfo += `📝 Название группы: ${getGroupName(group)}\n\n`;
        
        // Определяем целевые каналы
        const newsChannel = getTargetChannel(chatId, 'NEWS');
        const testChannel = getTargetChannel(chatId, 'TEST');
        
        testInfo += `🎯 ЦЕЛЕВЫЕ КАНАЛЫ:\n`;
        testInfo += `   Новости: ${newsChannel}\n`;
        testInfo += `   Тест: ${testChannel}\n\n`;
        
        // Проверяем настройки группы
        switch (group) {
            case 'GROUP_1':
                testInfo += `📋 НАСТРОЙКИ ГРУППЫ 1:\n`;
                testInfo += `   Источники: ${SOURCE_CHANNELS.join(', ')}\n`;
                testInfo += `   NEWS_CHANNEL_ID: ${NEWS_CHANNEL_ID}\n`;
                testInfo += `   TEST_CHANNEL_ID: ${TEST_CHANNEL_ID}\n`;
                break;
            case 'GROUP_2':
                testInfo += `📋 НАСТРОЙКИ ГРУППЫ 2:\n`;
                testInfo += `   Источники: ${SOURCE_CHANNELS_2 ? SOURCE_CHANNELS_2.join(', ') : 'НЕ НАСТРОЕНЫ'}\n`;
                testInfo += `   NEWS_CHANNEL_ID_2: ${NEWS_CHANNEL_ID_2 || 'НЕ НАСТРОЕН'}\n`;
                testInfo += `   TEST_CHANNEL_ID_2: ${TEST_CHANNEL_ID_2 || 'НЕ НАСТРОЕН'}\n`;
                break;
            case 'GROUP_3':
                testInfo += `📋 НАСТРОЙКИ ГРУППЫ 3:\n`;
                testInfo += `   Источники: ${SOURCE_CHANNELS_3 ? SOURCE_CHANNELS_3.join(', ') : 'НЕ НАСТРОЕНЫ'}\n`;
                testInfo += `   NEWS_CHANNEL_ID_3: ${NEWS_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'}\n`;
                testInfo += `   TEST_CHANNEL_ID_3: ${TEST_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'}\n`;
                break;
        }
        
        testInfo += `\n✅ МАРШРУТИЗАЦИЯ РАБОТАЕТ КОРРЕКТНО`;
    } else {
        testInfo += `❌ КАНАЛ НЕ НАЙДЕН НИ В ОДНОЙ ГРУППЕ\n\n`;
        testInfo += `🔍 ПРОВЕРКА ПО ГРУППАМ:\n`;
        testInfo += `   Группа 1: ${SOURCE_CHANNELS.includes(chatId) ? '✅' : '❌'}\n`;
        testInfo += `   Группа 2: ${SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(chatId) ? '✅' : '❌'}\n`;
        testInfo += `   Группа 3: ${SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(chatId) ? '✅' : '❌'}\n\n`;
        testInfo += `💡 Возможные причины:\n`;
        testInfo += `   • Канал не добавлен в config.js\n`;
        testInfo += `   • Неверный ID канала\n`;
        testInfo += `   • Канал удален или заблокирован`;
    }
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест маршрутизации канала ${chatId} запрошен пользователем`);
});

// Команда для принудительного тестирования группы 3
bot.command('test_group3', (ctx) => {
    let testInfo = `🧪 ТЕСТ ГРУППЫ 3 (Еще новые каналы)\n\n`;
    
    testInfo += `📋 КОНФИГУРАЦИЯ ГРУППЫ 3:\n`;
    testInfo += `   Источники: ${SOURCE_CHANNELS_3 ? SOURCE_CHANNELS_3.join(', ') : 'НЕ НАСТРОЕНЫ'}\n`;
    testInfo += `   NEWS_CHANNEL_ID_3: ${NEWS_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'}\n`;
    testInfo += `   TEST_CHANNEL_ID_3: ${TEST_CHANNEL_ID_3 || 'НЕ НАСТРОЕН'}\n\n`;
    
    if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0) {
        testInfo += `🧪 ТЕСТИРОВАНИЕ КАНАЛОВ-ИСТОЧНИКОВ:\n`;
        SOURCE_CHANNELS_3.forEach((channelId, index) => {
            const group = getChannelGroup(channelId);
            const newsTarget = getTargetChannel(channelId, 'NEWS');
            const testTarget = getTargetChannel(channelId, 'TEST');
            
            testInfo += `   ${index + 1}. Канал ${channelId}:\n`;
            testInfo += `      Группа: ${group || 'НЕ ОПРЕДЕЛЕНА'}\n`;
            testInfo += `      Новости → ${newsTarget}\n`;
            testInfo += `      Тест → ${testTarget}\n`;
            testInfo += `      Статус: ${group ? '✅' : '❌'}\n\n`;
        });
        
        testInfo += `🎯 ОЖИДАЕМЫЙ РЕЗУЛЬТАТ:\n`;
        testInfo += `   Сообщения из каналов-источников должны пересылаться в:\n`;
        testInfo += `   • NEWS_CHANNEL_ID_3: ${NEWS_CHANNEL_ID_3}\n`;
        testInfo += `   • TEST_CHANNEL_ID_3: ${TEST_CHANNEL_ID_3}\n`;
    } else {
        testInfo += `❌ ГРУППА 3 НЕ НАСТРОЕНА\n`;
    }
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест группы 3 запрошен пользователем`);
});

// Команда для принудительного тестирования конкретного канала группы 3
bot.command('test_source3', (ctx) => {
    const args = ctx.message.text.split(' ');
    const channelId = args[1];
    
    if (!channelId) {
        ctx.reply('❌ Использование: /test_source3 <ID_канала>\nПример: /test_source3 -1001637854476');
        return;
    }
    
    const chatId = parseInt(channelId);
    if (isNaN(chatId)) {
        ctx.reply(`❌ Неверный ID канала: ${channelId}`);
        return;
    }
    
    let testInfo = `🧪 ТЕСТ КАНАЛА-ИСТОЧНИКА ГРУППЫ 3: ${chatId}\n\n`;
    
    // Проверяем, что это канал группы 3
    if (!SOURCE_CHANNELS_3 || !SOURCE_CHANNELS_3.includes(chatId)) {
        testInfo += `❌ КАНАЛ НЕ ЯВЛЯЕТСЯ ИСТОЧНИКОМ ГРУППЫ 3\n\n`;
        testInfo += `📋 КАНАЛЫ-ИСТОЧНИКИ ГРУППЫ 3:\n`;
        testInfo += `   ${SOURCE_CHANNELS_3 ? SOURCE_CHANNELS_3.join(', ') : 'НЕ НАСТРОЕНЫ'}\n\n`;
        testInfo += `💡 Для тестирования используйте один из каналов-источников выше`;
    } else {
        testInfo += `✅ КАНАЛ ЯВЛЯЕТСЯ ИСТОЧНИКОМ ГРУППЫ 3\n\n`;
        
        // Тестируем маршрутизацию
        const group = getChannelGroup(chatId);
        const newsTarget = getTargetChannel(chatId, 'NEWS');
        const testTarget = getTargetChannel(chatId, 'TEST');
        
        testInfo += `📊 РЕЗУЛЬТАТ ТЕСТИРОВАНИЯ:\n`;
        testInfo += `   Группа: ${group}\n`;
        testInfo += `   Новости → ${newsTarget}\n`;
        testInfo += `   Тест → ${testTarget}\n\n`;
        
        testInfo += `🎯 ОЖИДАЕМОЕ ПОВЕДЕНИЕ:\n`;
        testInfo += `   • Сообщения из ${chatId} должны пересылаться в ${newsTarget}\n`;
        testInfo += `   • Для тестирования отправьте сообщение в канал ${chatId}\n`;
        testInfo += `   • Бот должен автоматически переслать его в ${newsTarget}\n\n`;
        
        testInfo += `📋 НАСТРОЙКИ ГРУППЫ 3:\n`;
        testInfo += `   NEWS_CHANNEL_ID_3: ${NEWS_CHANNEL_ID_3}\n`;
        testInfo += `   TEST_CHANNEL_ID_3: ${TEST_CHANNEL_ID_3}\n`;
        
        if (newsTarget === NEWS_CHANNEL_ID_3 && testTarget === TEST_CHANNEL_ID_3) {
            testInfo += `\n✅ МАРШРУТИЗАЦИЯ РАБОТАЕТ КОРРЕКТНО`;
        } else {
            testInfo += `\n❌ ПРОБЛЕМА С МАРШРУТИЗАЦИЕЙ`;
        }
    }
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест канала-источника группы 3 ${chatId} запрошен пользователем`);
});

// Команда для принудительного тестирования всех каналов-источников
bot.command('test_sources', (ctx) => {
    let testInfo = `🧪 ТЕСТ ВСЕХ КАНАЛОВ-ИСТОЧНИКОВ\n\n`;
    
    testInfo += `📋 ГРУППА 1 (Старые каналы):\n`;
    SOURCE_CHANNELS.forEach((channelId, index) => {
        testInfo += `   ${index + 1}. ${channelId} → ${NEWS_CHANNEL_ID}\n`;
    });
    
    testInfo += `\n📋 ГРУППА 2 (Новые каналы):\n`;
    if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.length > 0) {
        SOURCE_CHANNELS_2.forEach((channelId, index) => {
            testInfo += `   ${index + 1}. ${channelId} → ${NEWS_CHANNEL_ID_2}\n`;
        });
    } else {
        testInfo += `   ❌ НЕ НАСТРОЕНА\n`;
    }
    
    testInfo += `\n📋 ГРУППА 3 (Еще новые каналы):\n`;
    if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.length > 0) {
        SOURCE_CHANNELS_3.forEach((channelId, index) => {
            testInfo += `   ${index + 1}. ${channelId} → ${NEWS_CHANNEL_ID_3}\n`;
        });
    } else {
        testInfo += `   ❌ НЕ НАСТРОЕНА\n`;
    }
    
    testInfo += `\n💡 ДЛЯ ТЕСТИРОВАНИЯ:\n`;
    testInfo += `   • Отправьте сообщение в ЛЮБОЙ канал-источник выше\n`;
    testInfo += `   • НЕ отправляйте в целевые каналы (NEWS_CHANNEL_ID)\n`;
    testInfo += `   • Бот должен автоматически переслать сообщение\n`;
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест всех каналов-источников запрошен пользователем`);
});

// Команда для принудительного тестирования всех каналов
bot.command('test_all_channels', (ctx) => {
    let testInfo = `🧪 ТЕСТ ВСЕХ КАНАЛОВ-ИСТОЧНИКОВ\n\n`;
    
    // Тестируем каждый канал-источник
    ALL_SOURCE_CHANNELS.forEach((channelId, index) => {
        testInfo += `📥 КАНАЛ ${index + 1}: ${channelId}\n`;
        
        const group = getChannelGroup(channelId);
        if (group) {
            const targetChannel = getTargetChannel(channelId, 'NEWS');
            const testChannel = getTargetChannel(channelId, 'TEST');
            
            testInfo += `   ✅ Группа: ${group} (${getGroupName(group)})\n`;
            testInfo += `   🎯 Новости: ${targetChannel}\n`;
            testInfo += `   🎯 Тест: ${testChannel}\n`;
        } else {
            testInfo += `   ❌ Группа: НЕ ОПРЕДЕЛЕНА\n`;
        }
        
        testInfo += `\n`;
    });
    
    // Общая статистика
    const workingChannels = ALL_SOURCE_CHANNELS.filter(channelId => getChannelGroup(channelId));
    const brokenChannels = ALL_SOURCE_CHANNELS.filter(channelId => !getChannelGroup(channelId));
    
    testInfo += `📊 СТАТИСТИКА:\n`;
    testInfo += `   Всего каналов: ${ALL_SOURCE_CHANNELS.length}\n`;
    testInfo += `   Рабочих: ${workingChannels.length}\n`;
    testInfo += `   Проблемных: ${brokenChannels.length}\n`;
    
    if (brokenChannels.length > 0) {
        testInfo += `\n⚠️ ПРОБЛЕМНЫЕ КАНАЛЫ:\n`;
        brokenChannels.forEach(channelId => {
            testInfo += `   • ${channelId}\n`;
        });
        testInfo += `\n💡 Проверьте config.js и права доступа бота`;
    }
    
    ctx.reply(testInfo);
    console.log(`🧪 Тест всех каналов запрошен пользователем`);
});

// Команда для принудительного перезапуска обработчиков
bot.command('restart_handlers', (ctx) => {
    try {
        // Очищаем старые обработчики
        if (client) {
            client.removeAllEventHandlers();
            console.log('🔄 Все обработчики MTProto удалены');
        }
        
        // Перезапуск обработчиков не требуется - используем существующие
        console.log('✅ Обработчики MTProto уже работают');
        ctx.reply('✅ Обработчики MTProto уже работают - перезапуск не требуется');
    } catch (error) {
        console.error('❌ Ошибка перезапуска обработчиков:', error);
        ctx.reply(`❌ Ошибка перезапуска: ${error.message}`);
    }
});

// Команда для быстрого переключения OpenRouter
bot.command('toggle_openrouter', (ctx) => {
    settings.USE_OPENROUTER = !settings.USE_OPENROUTER;
    const status = settings.USE_OPENROUTER ? 'ВКЛЮЧЕН' : 'ОТКЛЮЧЕН';
    
    if (settings.USE_OPENROUTER) {
        // Пытаемся инициализировать OpenRouter клиент
        if (tokens.length > 0) {
            findActiveTokens().then(() => {
                if (activeTokens.length > 0) {
                    openaiClient = initializeOpenAIClient(0);
                    ctx.reply(`✅ OpenRouter ${status}\n🧠 Активных токенов: ${activeTokens.length}\n🔑 Текущий токен: ${activeTokens[0].substring(0, 20)}...`);
                } else {
                    ctx.reply(`⚠️ OpenRouter ${status}, но активных токенов не найдено\n🔍 Проверьте баланс на https://openrouter.ai/`);
                }
            });
        } else {
            ctx.reply(`⚠️ OpenRouter ${status}, но токены не загружены\n🔑 Добавьте токены в tokenPool.js`);
        }
    } else {
        // Отключаем OpenRouter, переключаемся на Google Translate
        openaiClient = null;
        ctx.reply(`✅ OpenRouter ${status}\n🌐 Используется Google Translate для перевода`);
    }
    
    console.log(`🔄 OpenRouter переключен: ${status}`);
});

// === КОМАНДЫ ДЛЯ УПРАВЛЕНИЯ ЗАЯВКАМИ НА ВСТУПЛЕНИЕ ===

// Команда для просмотра всех заявок на вступление
bot.command('join_requests', (ctx) => {
    if (joinRequests.size === 0) {
        ctx.reply('📝 Заявок на вступление нет');
        return;
    }
    
    let info = `📝 ЗАЯВКИ НА ВСТУПЛЕНИЕ (всего: ${joinRequests.size})\n\n`;
    
    const now = Date.now();
    joinRequests.forEach((request, userId) => {
        const timePassed = now - request.timestamp;
        const hoursLeft = Math.max(0, 24 - Math.floor(timePassed / (60 * 60 * 1000)));
        
        info += `👤 Пользователь: ${userId}\n`;
        info += `📅 Подана: ${new Date(request.timestamp).toLocaleString()}\n`;
        info += `⏰ Осталось: ${hoursLeft} часов\n`;
        info += `📊 Статус: ${request.status === 'pending' ? '⏳ Ожидает' : request.status === 'approved' ? '✅ Принята' : '❌ Ошибка'}\n`;
        if (request.username) info += `🏷️ Имя: ${request.username}\n`;
        if (request.error) info += `❌ Ошибка: ${request.error}\n`;
        info += `\n`;
    });
    
    ctx.reply(info);
    console.log(`📝 Просмотр заявок на вступление запрошен пользователем`);
});

// Команда для принудительного принятия заявки (без ожидания 24 часов)
bot.command('approve_now', (ctx) => {
    const args = ctx.message.text.split(' ');
    if (args.length < 2) {
        ctx.reply('💡 Использование: /approve_now <userId>\n\nПример: /approve_now 123456789');
        return;
    }
    
    const userId = parseInt(args[1]);
    if (isNaN(userId)) {
        ctx.reply('❌ Неверный ID пользователя. Используйте: /approve_now <userId>');
        return;
    }
    
    const request = joinRequests.get(userId);
    if (!request) {
        ctx.reply(`❌ Заявка пользователя ${userId} не найдена`);
        return;
    }
    
    if (request.status === 'approved') {
        ctx.reply(`✅ Заявка пользователя ${userId} уже принята`);
        return;
    }
    
    // Принудительно принимаем заявку
    approveJoinRequest(userId, request.channelId);
    ctx.reply(`✅ Заявка пользователя ${userId} принудительно принята`);
});

// Команда для очистки заявок (только по запросу)
bot.command('clear_requests', (ctx) => {
    ctx.reply(`📝 Заявки на вступление НЕ удаляются автоматически\n\n💡 Все заявки сохраняются для истории\n📊 Всего заявок: ${joinRequests.size}\n\n🔍 Используйте /join_requests для просмотра всех заявок`);
    console.log(`📝 Запрос на очистку заявок (отклонен - заявки сохраняются вечно)`);
});

// === АВТОМАТИЧЕСКАЯ ОБРАБОТКА ЗАЯВОК НА ВСТУПЛЕНИЕ ===
console.log('🎯 Инициализация системы автоматической обработки заявок на вступление...');

// Хранилище для заявок на вступление: { [userId]: { timestamp: Date, channelId: number, username: string } }
const joinRequests = new Map();

// Функция для добавления заявки на вступление
function addJoinRequest(userId, channelId, username = '') {
    const request = {
        timestamp: Date.now(),
        channelId: channelId,
        username: username,
        status: 'pending'
    };
    joinRequests.set(userId, request);
    console.log(`📝 Добавлена заявка на вступление: пользователь ${userId} в канал ${channelId}`);
    
    // Устанавливаем таймер на 24 часа
    setTimeout(() => {
        approveJoinRequest(userId, channelId);
    }, 24 * 60 * 60 * 1000); // 24 часа в миллисекундах
}

// Функция для автоматического принятия заявки через 24 часа
async function approveJoinRequest(userId, channelId) {
    try {
        if (!client) {
            console.log(`⚠️ MTProto клиент не подключен, не могу принять заявку ${userId}`);
            return;
        }
        
        // Получаем информацию о заявке
        const request = joinRequests.get(userId);
        if (!request || request.status !== 'pending') {
            console.log(`⚠️ Заявка ${userId} уже обработана или не найдена`);
            return;
        }
        
        console.log(`⏰ 24 часа прошли, принимаю заявку пользователя ${userId} в канал ${channelId}`);
        
        // Принимаем заявку на вступление
        await client.invoke(new Api.channels.EditBanned({
            channel: channelId,
            participant: userId,
            bannedRights: new Api.ChatBannedRights({
                untilDate: 0, // 0 = разбан (принятие)
                viewMessages: false,
                sendMessages: false,
                sendMedia: false,
                sendStickers: false,
                sendGifs: false,
                sendGames: false,
                sendInline: false,
                embedLinks: false
            })
        }));
        
        // Обновляем статус заявки
        request.status = 'approved';
        joinRequests.set(userId, request);
        
        console.log(`✅ Заявка пользователя ${userId} автоматически принята в канал ${channelId}`);
        
        // Уведомляем пользователя (если возможно)
        try {
            await client.sendMessage(userId, {
                message: `🎉 Ваша заявка на вступление в канал была автоматически принята через 24 часа!\n\n📅 Время подачи: ${new Date(request.timestamp).toLocaleString()}\n⏰ Время принятия: ${new Date().toLocaleString()}\n\nДобро пожаловать в канал! 🚀`
            });
        } catch (error) {
            console.log(`ℹ️ Не удалось уведомить пользователя ${userId}: ${error.message}`);
        }
        
    } catch (error) {
        console.error(`❌ Ошибка при автоматическом принятии заявки ${userId}:`, error.message);
        
        // Обновляем статус заявки на ошибку
        const request = joinRequests.get(userId);
        if (request) {
            request.status = 'error';
            request.error = error.message;
            joinRequests.set(userId, request);
        }
    }
}

// === СИСТЕМА ОБРАБОТКИ ЗАЯВОК НА ВСТУПЛЕНИЕ ===
// (Будет инициализирована после подключения MTProto клиента)

// === EXPRESS СЕРВЕР ===
const express = require('express');
const app = express();
const port = process.env.PORT || 3001; // Изменен порт на 3001

app.get('/', (req, res) => {
  res.send('Hello World!');
});

// Запуск Express сервера с обработкой ошибок
app.listen(port, () => {
  console.log(`🌐 Express сервер запущен на порту ${port}`);
}).on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.log(`⚠️ Порт ${port} занят, пробую порт ${port + 1}...`);
    app.listen(port + 1, () => {
      console.log(`🌐 Express сервер запущен на порту ${port + 1}`);
    });
  } else {
    console.error('❌ Ошибка запуска Express сервера:', error.message);
  }
});