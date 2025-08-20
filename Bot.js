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

const config = require('./config');
const settings = require('./settings');
const tokenPool = require('./tokenPool');

// === НАСТРОЙКИ ===
const BOT_TOKEN = config.BOT_TOKEN;
const SOURCE_CHAT_ID = config.NEWS_CHANNEL_ID; // исходный канал (новости)
const TARGET_CHAT_ID = config.TEST_CHANNEL_ID; // целевой канал (тестовый, где будет перевод)
const SOURCE_CHANNELS = config.SOURCE_CHANNELS; // каналы-источники для сбора новостей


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
const SEND_DELAY = 3000; // задержка между отправками (3 секунды)
const COPY_EMOJI_MODE = false; // режим копирования эмодзи (отключен)
const HIDE_SENDER = true; // скрыть имя отправителя
const ENABLE_TEXT_MODIFICATION = settings.ENABLE_TEXT_MODIFICATION; // включить изменение текста
const ENABLE_TRANSLATION = settings.ENABLE_TRANSLATION; // включить перевод иностранных слов
const MAX_WORDS_TO_TRANSLATE = settings.MAX_WORDS_TO_TRANSLATE; // максимальное количество слов для перевода

// === ЗАГРУЗКА ТОКЕНОВ ===
let tokens = [];
let currentTokenIndex = 0;
let openaiClient = null;
let tokenModels = [];
let selectedModel = settings.OPENROUTER_MODEL;
let activeTokens = []; // Массив активных (рабочих) токенов
let activeTokenModels = []; // Модели для активных токенов

// === ПРОВЕРКА АКТИВНЫХ ТОКЕНОВ ===
async function findActiveTokens() {
    console.log('🔍 Поиск активных токенов...');
    activeTokens = [];
    activeTokenModels = [];
    
    if (tokens.length === 0) {
        console.log('❌ Нет токенов для проверки');
        return;
    }
    
    for (let i = 0; i < tokens.length; i++) {
        try {
            console.log(`🧪 Проверяю токен ${i + 1}/${tokens.length}...`);
            const result = await testToken(i);
            
            if (result) {
                activeTokens.push(tokens[i]);
                activeTokenModels.push(tokenModels[i]);
                console.log(`✅ Токен ${i + 1} активен: ${tokens[i].substring(0, 20)}...`);
            } else {
                console.log(`❌ Токен ${i + 1} неактивен: ${tokens[i].substring(0, 20)}...`);
            }
            
            // Небольшая задержка между проверками
            await new Promise(resolve => setTimeout(resolve, 500));
            
        } catch (error) {
            console.error(`❌ Ошибка проверки токена ${i + 1}:`, error.message);
        }
    }
    
    console.log(`📊 Результат поиска активных токенов:`);
    console.log(`✅ Активных: ${activeTokens.length}`);
    console.log(`❌ Неактивных: ${tokens.length - activeTokens.length}`);
    
    if (activeTokens.length > 0) {
        console.log(`🔑 Активные токены: ${activeTokens.map(t => t.substring(0, 20) + '...').join(', ')}`);
        console.log(`🧠 Активные модели: ${activeTokenModels.join(', ')}`);
    } else {
        console.log('⚠️ Нет активных токенов! Проверьте баланс на OpenRouter.');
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
    // Используем активные токены вместо всех токенов
    const availableTokens = activeTokens.length > 0 ? activeTokens : tokens;
    const availableModels = activeTokens.length > 0 ? activeTokenModels : tokenModels;
    
    if (availableTokens.length === 0 || tokenIndex >= availableTokens.length) {
        console.log('⚠️ Нет доступных активных токенов, используется бесплатный перевод');
        return null;
    }
    
    const token = availableTokens[tokenIndex];
    const model = availableModels[tokenIndex] || settings.OPENROUTER_MODEL;
    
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
        
        const tokenSource = activeTokens.length > 0 ? 'активных' : 'всех';
        console.log(`🤖 OpenAI клиент инициализирован с токеном ${tokenIndex + 1}/${availableTokens.length} (из ${tokenSource} токенов)`);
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
    
    // Ищем активные токены
    console.log('🔍 Запускаю поиск активных токенов...');
    findActiveTokens().then(() => {
        // После поиска активных токенов инициализируем клиент
        if (settings.USE_OPENROUTER && activeTokens.length > 0) {
            openaiClient = initializeOpenAIClient(0);
            if (openaiClient) {
                console.log('✅ OpenRouter клиент успешно инициализирован с активным токеном');
            } else {
                console.log('❌ Не удалось инициализировать OpenRouter клиент');
            }
        } else if (settings.USE_OPENROUTER && tokens.length > 0) {
            // Если нет активных токенов, но есть все токены - пробуем использовать все
            console.log('⚠️ Нет активных токенов, пробую использовать все токены...');
            openaiClient = initializeOpenAIClient(0);
            if (openaiClient) {
                console.log('✅ OpenRouter клиент инициализирован со всеми токенами');
            } else {
                console.log('❌ Не удалось инициализировать OpenRouter клиент');
            }
        } else {
            console.log('⚠️ OpenRouter API не настроен, используется бесплатный перевод');
        }
        
        // Всегда выводим статус AI клиента
        console.log(`🤖 Статус AI клиента: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
        console.log(`🔑 Активных токенов: ${activeTokens.length}`);
        console.log(`🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
        
    }).catch(error => {
        console.error('❌ Ошибка поиска активных токенов:', error.message);
        // При ошибке используем все токены
        if (settings.USE_OPENROUTER && tokens.length > 0) {
            openaiClient = initializeOpenAIClient(0);
        }
        
        // Всегда выводим статус AI клиента
        console.log(`🤖 Статус AI клиента: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}`);
        console.log(`🔑 Активных токенов: ${activeTokens.length}`);
        console.log(`🌐 USE_OPENROUTER: ${settings.USE_OPENROUTER}`);
    });
}

// === ОБРАБОТКА ТЕКСТА ===
function processText(text) {
    if (!text) return '';
    
    // 🏷️ ПРОВЕРЯЕМ И ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКИ
    let processedText = text;
    const hashtags = text.match(/#\w+/g) || [];
    if (hashtags.length > 0) {
        console.log(`🏷️ Найдены кликабельные хештеги: [${hashtags.join(', ')}]`);
        processedText = text.replace(/#\w+/g, '.');
        console.log(`🏷️ Хештеги заменены на точки`);
    }
    
    // Очищаем контент от рекламы и ссылок
    let cleanedText = cleanContent(processedText);
    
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
    
    return cleanedText;
}

// Перевод всего текста на русский (возвращает только перевод без оригинала)
async function translateWholeTextToRussian(text) {
    if (!text || text.trim() === '') return '';
    try {
        if (openaiClient && settings.USE_OPENROUTER) {
            const completion = await openaiClient.chat.completions.create({
                model: selectedModel,
                messages: [
                    { role: 'system', content: 'Переведи полученный текст на русский язык. Верни только перевод, без оригинала и без дополнительного текста.' },
                    { role: 'user', content: text }
                ],
                max_tokens: settings.MAX_TOKENS,
                temperature: settings.TEMPERATURE
            });
            const res = completion.choices[0]?.message?.content?.trim();
            return res || '';
        }
    } catch (error) {
        // Автоматически проверяем и переключаем токены при ошибках
        if (error.message.includes('Insufficient credits') || error.message.includes('402') || 
            error.message.includes('Invalid API key') || error.message.includes('Rate limit')) {
            console.log('🔄 Автоматически проверяю токены при ошибке перевода...');
            const switched = await checkAndSwitchTokenOnError();
            if (switched) {
                // Повторная попытка с новым токеном
                try {
                    console.log('🔄 Повторная попытка перевода с новым токеном...');
                    const retryCompletion = await openaiClient.chat.completions.create({
                        model: selectedModel,
                        messages: [
                            { role: 'system', content: 'Переведи полученный текст на русский язык. Верни только перевод, без оригинала и без дополнительного текста.' },
                            { role: 'user', content: text }
                        ],
                        max_tokens: settings.MAX_TOKENS,
                        temperature: settings.TEMPERATURE
                    });
                    const res = retryCompletion.choices[0]?.message?.content?.trim();
                    if (res) return res.trim();
                } catch (retryError) {
                    console.error('❌ Ошибка повторной попытки перевода:', retryError.message);
                }
            }
        }
    }

    // Фолбэк на Google Translate - ПЕРВАЯ ПОПЫТКА
    console.log('🔄 AI переводчик недоступен, переключаемся на Google Translate (попытка 1/2)...');
    try {
        const result = await translateWithGoogleTranslate(text, [], false);
        if (result && result !== text) {
            console.log('✅ Google Translate успешно перевел текст (попытка 1)');
            return result;
        } else {
            console.log('⚠️ Google Translate не смог качественно перевести (попытка 1), пробуем еще раз...');
        }
    } catch (error) {
        console.log('⚠️ Google Translate недоступен (попытка 1), пробуем еще раз...');
        console.error('❌ Ошибка Google Translate (попытка 1):', error.message);
    }
    
    // ВТОРАЯ ПОПЫТКА Google Translate
    console.log('🔄 Повторная попытка Google Translate (попытка 2/2)...');
    try {
        // Небольшая задержка перед повторной попыткой
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        const result = await translateWithGoogleTranslate(text, [], false);
        if (result && result !== text) {
            console.log('✅ Google Translate успешно перевел текст (попытка 2)');
            return result;
        } else {
            console.log('⚠️ Google Translate не смог качественно перевести (попытка 2), возвращаем оригинал');
            return text;
        }
    } catch (error) {
        console.error('❌ Ошибка Google Translate (попытка 2):', error.message);
        return text; // Возвращаем оригинальный текст при ошибке
    }
}

// === ПЕРЕВОД ИНОСТРАННЫХ СЛОВ ===
async function translateForeignWords(text) {
    if (!text) return text;
    
    console.log(`🔍 translateForeignWords вызвана с текстом: "${text.substring(0, 100)}..."`);
    
    try {
        // Регулярное выражение для поиска иностранных слов:
        //  - латиница и другие некириллические алфавиты
        //  - ИСКЛЮЧАЕМ базовую русскую кириллицу, чтобы не ловить русские слова
        const foreignWordRegex = new RegExp(`[a-zA-Z\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af\u0600-\u06ff\u0590-\u05ff]{${settings.MIN_WORD_LENGTH},}`, 'g');
        const foreignWords = text.match(foreignWordRegex) || [];
        
        // Отдельно определяем украинский по характерным буквам
        const ukrainianRegex = /[іїєґ]/gi;
        const hasUkrainian = ukrainianRegex.test(text);
        
        if (foreignWords.length === 0 && !hasUkrainian) {
            return text; // Нет иностранных слов для перевода
        }
        
        console.log(`🔍 Найдено иностранных слов: ${foreignWords.length}`);
        if (hasUkrainian) {
            console.log(`🇺🇦 Обнаружен украинский текст!`);
        }
        
        // Показываем найденные слова для отладки
        if (foreignWords.length > 0) {
            console.log(`🔍 Слова для перевода: [${foreignWords.slice(0, 5).join(', ')}${foreignWords.length > 5 ? '...' : ''}]`);
        }
        
        // Переводим только первые N слов (чтобы не перегружать API)
        let wordsToTranslate = foreignWords.slice(0, MAX_WORDS_TO_TRANSLATE);
        
        // Если найдены украинские символы, но нет слов, добавляем весь текст для перевода
        if (wordsToTranslate.length === 0 && hasUkrainian) {
            console.log(`🇺🇦 Добавляем весь украинский текст для перевода`);
            wordsToTranslate = [text.trim()];
        }
        
        let translatedText = text;
        
        // Сначала пробуем Google Translate (основной переводчик) - ПЕРВАЯ ПОПЫТКА
        console.log('🌐 Используем Google Translate как основной переводчик (попытка 1/2)');
        console.log(`📝 Исходный текст: "${text.substring(0, 100)}..."`);
        console.log(`📏 Длина текста: ${text.length} символов`);
        
        let googleTranslateSuccess = false;
        
        try {
            translatedText = await translateWithGoogleTranslate(text, wordsToTranslate, hasUkrainian);
            console.log(`🔄 Результат Google Translate (попытка 1):`, translatedText ? 'успех' : 'неудача');
            
            if (translatedText && translatedText !== text) {
                console.log(`✅ Google Translate успешно перевел текст (попытка 1)`);
                console.log(`📝 Переведенный текст: "${translatedText.substring(0, 100)}..."`);
                return translatedText;
            } else if (translatedText === null) {
                console.log('⚠️ Google Translate вернул некачественный перевод (попытка 1), пробуем еще раз...');
            } else {
                console.log('⚠️ Google Translate не изменил текст (попытка 1), пробуем еще раз...');
            }
        } catch (error) {
            console.log('⚠️ Google Translate недоступен (попытка 1), пробуем еще раз...');
            console.error('❌ Ошибка Google Translate (попытка 1):', error.message);
        }
        
        // ВТОРАЯ ПОПЫТКА Google Translate
        console.log('🌐 Повторная попытка Google Translate (попытка 2/2)');
        
        try {
            // Небольшая задержка перед повторной попыткой
            await new Promise(resolve => setTimeout(resolve, 1000));
            
            translatedText = await translateWithGoogleTranslate(text, wordsToTranslate, hasUkrainian);
            console.log(`🔄 Результат Google Translate (попытка 2):`, translatedText ? 'успех' : 'неудача');
            
            if (translatedText && translatedText !== text) {
                console.log(`✅ Google Translate успешно перевел текст (попытка 2)`);
                console.log(`📝 Переведенный текст: "${translatedText.substring(0, 100)}..."`);
                return translatedText;
            } else if (translatedText === null) {
                console.log('⚠️ Google Translate вернул некачественный перевод (попытка 2), переключаемся на AI...');
            } else {
                console.log('⚠️ Google Translate не изменил текст (попытка 2), переключаемся на AI...');
            }
        } catch (error) {
            console.log('⚠️ Google Translate недоступен (попытка 2), переключаемся на AI...');
            console.error('❌ Ошибка Google Translate (попытка 2):', error.message);
        }
        
        // Если Google Translate не сработал, пробуем AI (резервный переводчик)
        if (openaiClient && settings.USE_OPENROUTER) {
            console.log('🤖 Используем OpenRouter API как резервный переводчик');
            try {
                console.log(`🤖 Используем DeepSeek для перевода ${wordsToTranslate.length} слов`);
                
                // Создаем промпт для перевода
                let prompt;
                if (hasUkrainian) {
                    prompt = `Переведи следующий украинский текст на русский язык. Если это отдельные слова - переведи каждое через запятую. Если это предложение - переведи целиком. Верни только перевод, без дополнительного текста:
${wordsToTranslate.join(', ')}`;
                } else {
                    prompt = `Переведи следующие иностранные слова на русский язык. Определи язык каждого слова и переведи его. Верни только переводы через запятую, без дополнительного текста:
${wordsToTranslate.join(', ')}`;
                }
                
                const completion = await openaiClient.chat.completions.create({
                    model: selectedModel,
                    messages: [
                        {
                            role: 'system',
                            content: 'Ты - помощник для перевода иностранных слов на русский язык. Особое внимание уделяй украинскому языку (слова с буквами і, ї, є, ґ). Если получаешь украинский текст целиком - переведи его полностью. Если отдельные слова - переведи каждое. ВАЖНО: Отвечай ТОЛЬКО переводами, БЕЗ пометок о языке, БЕЗ скобок, БЕЗ дополнительного текста.'
                        },
                        {
                            role: 'user',
                            content: prompt
                        }
                    ],
                    max_tokens: settings.MAX_TOKENS,
                    temperature: settings.TEMPERATURE
                });
                
                const translationResponse = completion.choices[0]?.message?.content?.trim();
                if (translationResponse) {
                    if (hasUkrainian && wordsToTranslate.length === 1 && wordsToTranslate[0] === text.trim()) {
                        // Если это украинский текст целиком, заменяем весь текст
                        translatedText = translationResponse; // Убираем пометку в скобках
                        console.log(`🤖 DeepSeek украинский текст: "${text}" → "${translationResponse}"`);
                    } else {
                        // Обычная обработка отдельных слов
                        const translations = translationResponse.split(',').map(t => t.trim());
                        
                        // Применяем переводы к словам - ЗАМЕНЯЕМ полностью
                        for (let i = 0; i < wordsToTranslate.length && i < translations.length; i++) {
                            const word = wordsToTranslate[i];
                            const translation = translations[i];
                            const wordRegex = new RegExp(`\\b${word}\\b`, 'gi');
                            translatedText = translatedText.replace(wordRegex, translation);
                            console.log(`🤖 DeepSeek: ${word} → ${translation} (заменено)`);
                        }
                    }
                    return translatedText;
                }
                
            } catch (openaiError) {
                console.error('❌ Ошибка OpenRouter API:', openaiError.message);
                
                // Пробуем переключиться на следующий токен
                if (settings.AUTO_SWITCH_TOKENS && tokens.length > 1) {
                    const nextTokenIndex = (currentTokenIndex + 1) % tokens.length;
                    console.log(`🔄 Переключаемся на токен ${nextTokenIndex + 1}/${tokens.length}...`);
                    
                    currentTokenIndex = nextTokenIndex;
                    openaiClient = initializeOpenAIClient(currentTokenIndex);
                    
                    if (openaiClient) {
                        try {
                            console.log(`🔄 Повторная попытка с новым токеном...`);
                            
                            // Создаем промпт для повторной попытки
                            let retryPrompt;
                            if (hasUkrainian) {
                                retryPrompt = `Переведи следующий украинский текст на русский язык. Если это отдельные слова - переведи каждое через запятую. Если это предложение - переведи целиком. Верни только перевод, без дополнительного текста:
${wordsToTranslate.join(', ')}`;
                            } else {
                                retryPrompt = `Переведи следующие иностранные слова на русский язык. Определи язык каждого слова и переведи его. Верни только переводы через запятую, без дополнительного текста:
${wordsToTranslate.join(', ')}`;
                            }
                            
                            const retryCompletion = await openaiClient.chat.completions.create({
                                model: selectedModel,
                                messages: [
                                    {
                                        role: 'system',
                                        content: 'Ты - помощник для перевода иностранных слов на русский язык. Особое внимание уделяй украинскому языку (слова с буквами і, ї, є, ґ). Если получаешь украинский текст целиком - переведи его полностью. Если отдельные слова - переведи каждое. ВАЖНО: Отвечай ТОЛЬКО переводами, БЕЗ пометок о языке, БЕЗ скобок, БЕЗ дополнительного текста.'
                                    },
                                    {
                                        role: 'user',
                                        content: retryPrompt
                                    }
                                ],
                                max_tokens: settings.MAX_TOKENS,
                                temperature: settings.TEMPERATURE
                            });
                            
                            const retryResponse = retryCompletion.choices[0]?.message?.content?.trim();
                            if (retryResponse) {
                                if (hasUkrainian && wordsToTranslate.length === 1 && wordsToTranslate[0] === text.trim()) {
                                    translatedText = retryResponse; // Убираем пометку в скобках
                                    console.log(`🤖 DeepSeek с новым токеном: "${text}" → "${retryResponse}"`);
                                } else {
                                    const translations = retryResponse.split(',').map(t => t.trim());
                                    for (let i = 0; i < wordsToTranslate.length && i < translations.length; i++) {
                                        const word = wordsToTranslate[i];
                                        const translation = translations[i];
                                        const wordRegex = new RegExp(`\\b${word}\\b`, 'gi');
                                        translatedText = translatedText.replace(wordRegex, translation);
                                        console.log(`🤖 DeepSeek с новым токеном: ${word} → ${translation} (заменено)`);
                                    }
                                }
                                return translatedText;
                            }
                        } catch (retryError) {
                            console.error('❌ Ошибка повторной попытки:', retryError.message);
                        }
                    }
                }
                
                console.log('❌ AI переводчик недоступен, возвращаем оригинальный текст');
                return text;
            }
        } else {
            // AI клиент недоступен - возвращаем оригинальный текст
            console.log('❌ AI клиент недоступен, возвращаем оригинальный текст');
            return text;
        }
        
        console.log(`🔍 translateForeignWords возвращает: "${translatedText.substring(0, 100)}..."`);
        return translatedText;
        
    } catch (error) {
        console.error('❌ Ошибка при переводе:', error);
        console.log('🔄 Возвращаю оригинальный текст при ошибке');
        return text;
    }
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
        
        // Пробуем разные URL для Google Translate
        let response;
        let translationUrl = `https://translate.googleapis.com/translate_a/single`;
        
        try {
            response = await axios.get(translationUrl, {
                params: {
                    client: 'gtx',
                    sl: 'auto',
                    tl: 'ru',
                    dt: 't',
                    q: text
                },
                timeout: 8000
            });
        } catch (error) {
            console.log(`⚠️ Основной URL Google Translate не работает, пробуем альтернативный...`);
            try {
                // Альтернативный URL
                translationUrl = `https://clients5.google.com/translate_a/t`;
                response = await axios.get(translationUrl, {
                    params: {
                        client: 'gtx',
                        sl: 'auto',
                        tl: 'ru',
                        dt: 't',
                        q: text
                    },
                    timeout: 8000
                });
                console.log(`✅ Альтернативный URL Google Translate сработал`);
            } catch (error2) {
                console.log(`❌ Оба URL Google Translate не работают`);
                throw error2;
            }
        }
        
        console.log(`📥 Получен ответ от Google Translate API`);
        console.log(`📊 Статус ответа:`, response.status);
        console.log(`📋 Структура ответа:`, JSON.stringify(response.data).substring(0, 200));
        
        if (response.data && response.data[0]) {
            // Собираем полный перевод из всех частей
            let fullTranslation = '';
            console.log(`🔍 Обрабатываем ${response.data[0].length} частей ответа...`);
            
            for (let i = 0; i < response.data[0].length; i++) {
                const part = response.data[0][i];
                if (part && part[0]) {
                    fullTranslation += part[0];
                }
            }
            
            console.log(`🌐 Собранный перевод: "${fullTranslation}"`);
            console.log(`📏 Длина перевода: ${fullTranslation.length}`);
            console.log(`📏 Длина оригинала: ${text.length}`);
            
            if (fullTranslation && fullTranslation.trim() !== text.trim()) {
                // Проверяем качество перевода
                const quality = checkTranslationQuality(text, fullTranslation);
                console.log(`📊 Качество перевода: ${quality.score}/10`);
                
                // Если перевод есть и он отличается от оригинала - возвращаем его
                if (quality.score >= 3) { // Снижаем требования к качеству
                    console.log(`🌐 Google Translate (основной): весь текст переведен качественно`);
                    console.log(`🌐 Google Translate (основной) возвращает: "${fullTranslation.substring(0, 100)}..."`);
                    return fullTranslation;
                } else {
                    console.log(`⚠️ Google Translate вернул некачественный перевод (${quality.score}/10), но все равно используем его`);
                    console.log(`🌐 Возвращаем перевод Google Translate: "${fullTranslation}"`);
                    return fullTranslation; // Возвращаем перевод даже если качество низкое
                }
            } else {
                console.log(`⚠️ Google Translate вернул тот же текст или пустой результат`);
                console.log(`🔍 Оригинал: "${text}"`);
                console.log(`🔍 Перевод: "${fullTranslation}"`);
            }
        } else {
            console.log(`⚠️ Google Translate вернул неверную структуру данных`);
            console.log(`📋 Ответ:`, response.data);
        }
        
        console.log(`⚠️ Google Translate не вернул перевод, возвращаем null`);
        
        // Если Google Translate не работает, сразу переключаемся на AI
        if (openaiClient && settings.USE_OPENROUTER) {
            console.log(`🔄 Google Translate недоступен, переключаемся на AI...`);
            try {
                const aiTranslation = await openaiClient.chat.completions.create({
                    model: 'openai/gpt-3.5-turbo',
                    messages: [
                        {
                            role: 'system',
                            content: 'Ты - профессиональный переводчик. Переведи текст на русский язык, сохранив смысл и стиль. Возвращай только перевод, без комментариев.'
                        },
                        {
                            role: 'user',
                            content: `Переведи на русский: ${text}`
                        }
                    ],
                    max_tokens: 2000,
                    temperature: 0.3
                });
                
                if (aiTranslation.choices && aiTranslation.choices[0] && aiTranslation.choices[0].message) {
                    const translatedText = aiTranslation.choices[0].message.content.trim();
                    console.log(`🤖 AI перевел текст: "${translatedText.substring(0, 100)}..."`);
                    return translatedText;
                }
            } catch (aiError) {
                console.log(`❌ AI переводчик тоже не сработал:`, aiError.message);
            }
        }
        
        return null;
        
    } catch (error) {
        console.log(`⚠️ Не удалось перевести текст через Google Translate:`, error.message);
        return null;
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
        
        // Переводим каждую часть
        const translatedChunks = [];
        for (let i = 0; i < chunks.length; i++) {
            try {
                const response = await axios.get(`https://translate.googleapis.com/translate_a/single`, {
                    params: {
                        client: 'gtx',
                        sl: 'auto',
                        tl: 'ru',
                        dt: 't',
                        q: chunks[i]
                    },
                    timeout: 5000
                });
                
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
    
    // Убираем лишние пробелы и переносы строк
    cleanText = cleanText.trim().replace(/\n\s*\n/g, '\n');
    
    return cleanText;
}

// === ФУНКЦИЯ ОБРАБОТКИ ССЫЛОК В ТЕКСТЕ ===
function processLinksInText(text) {
    if (!text) return text;
    
    let processedText = text;
    
    // Обработка ссылок - делаем их обычным текстом
    // Заменяем http://, https://, www. на обычный текст
    processedText = processedText.replace(/https?:\/\/[^\s]+/g, (match) => {
        // Убираем протокол и делаем ссылку обычным текстом
        return match.replace(/^https?:\/\//, '');
    });
    
    // Заменяем www. ссылки на обычный текст
    processedText = processedText.replace(/www\.[^\s]+/g, (match) => {
        // Убираем www. и делаем ссылку обычным текстом
        return match.replace(/^www\./, '');
    });
    
    // 🚀 НОВОЕ: Обработка Telegram ссылок (t.me, telegram.me)
    if (settings.REMOVE_TELEGRAM_LINKS_COMPLETELY) {
        // Полностью удаляем Telegram ссылки
        processedText = processedText.replace(/t\.me\/[^\s]+/gi, '');
        processedText = processedText.replace(/telegram\.me\/[^\s]+/gi, '');
        // Обрабатываем ссылки с уже замененными точками (t․me)
        processedText = processedText.replace(/t\u2024me\/[^\s]+/gi, '');
    } else {
        // Обрабатываем ссылки типа t.me/+5pkHloGJBGowYWQy (убираем только t.me/)
        processedText = processedText.replace(/t\.me\/[^\s]+/gi, (match) => {
            // Заменяем t.me на обычный текст
            return match.replace(/^t\.me\//, '');
        });
        
        // Обрабатываем ссылки типа telegram.me/+5pkHloGJBGowYWQy
        processedText = processedText.replace(/telegram\.me\/[^\s]+/gi, (match) => {
            // Заменяем telegram.me на обычный текст
            return match.replace(/^telegram\.me\//, '');
        });
        
        // 🚀 НОВОЕ: Обработка ссылок с уже замененными точками (t․me)
        // Используем Unicode escape для символа U+2024
        processedText = processedText.replace(/t\u2024me\/[^\s]+/gi, (match) => {
            // Заменяем t․me на обычный текст
            return match.replace(/^t\u2024me\//, '');
        });
    }
    
    // 🚀 НОВОЕ: Удаляем юзернеймы (@username)
    processedText = processedText.replace(/@\w+/g, '');
    
    // Дополнительно деактивируем автоссылки Telegram:
    // 1) заменяем точку внутри доменов на U+2024 (example.com -> example․com)
    processedText = processedText.replace(/([A-Za-z0-9\-])\.([A-Za-z0-9\-])/g, '$1\u2024$2');
    // 2) добавляем нулевой пробел после точки перед TLD, чтобы не склеивалось в URL
    processedText = processedText.replace(/\.(?=[A-Za-z]{2,})/g, '.\u200B');
    
    return processedText;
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
- Сохраняй все эмодзи, хештеги и форматирование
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
"Важно отметить, что данная новость имеет большое значение" → "Новость имеет большое значение"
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
        
        // 4. Проверка на хештеги
        const originalHashtags = (originalText.match(/#\w+/g) || []).length;
        const rewrittenHashtags = (rewrittenText.match(/#\w+/g) || []).length;
        
        if (rewrittenHashtags >= originalHashtags) {
            score += 1; // Хештеги сохранены
        } else {
            issues.push(`Потеряны хештеги: было ${originalHashtags}, стало ${rewrittenHashtags}`);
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

// === ОЧИСТКА КОНТЕНТА ОТ РЕКЛАМЫ И ССЫЛОК ===
function cleanContent(text) {
    if (!text) return '';
    
    let cleanedText = text;
    
    // Удаляем ссылки (http, https, www)
    cleanedText = cleanedText.replace(/https?:\/\/[^\s]+/gi, '');
    cleanedText = cleanedText.replace(/www\.[^\s]+/gi, '');
    
    // Удаляем @username
    cleanedText = cleanedText.replace(/@\w+/g, '');
    
    // Удаляем телеграм ссылки
    cleanedText = cleanedText.replace(/t\.me\/[^\s]+/gi, '');
    cleanedText = cleanedText.replace(/telegram\.me\/[^\s]+/gi, '');
    // 🚀 НОВОЕ: Удаляем ссылки с уже замененными точками (t․me)
    // Используем Unicode escape для символа U+2024
    cleanedText = cleanedText.replace(/t\u2024me\/[^\s]+/gi, '');
    
    // 🏷️ ЗАМЕНЯЕМ ХЕШТЕГИ НА ТОЧКУ
    cleanedText = cleanedText.replace(/#\w+/g, '.');
    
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
    
    // Удаляем множественные пробелы и переносы
    cleanedText = cleanedText.replace(/\s+/g, ' ').trim();
    
    // Удаляем пустые строки
    cleanedText = cleanedText.replace(/\n\s*\n/g, '\n');
    
    console.log(`🧹 Контент очищен от рекламы и ссылок (хештеги сохранены)`);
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
        
        // 📧 EMAIL АДРЕСА (блокируем всегда)
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
        
        // 📱 ТЕЛЕФОНЫ (блокируем всегда)
        /\+?[\d\s\-\(\)]{10,}/g,
        
        // 🔗 ССЫЛКИ НА САЙТЫ (блокируем всегда)
        /\b(www\.|http|https|\.com|\.ru|\.org|\.net)\b/gi,
        
        // 🏷️ РЕКЛАМНЫЕ ХЕШТЕГИ (блокируем всегда)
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
    let processedText = text;
    const hashtags = text.match(/#\w+/g) || [];
    if (hashtags.length > 0) {
        console.log(`🏷️ Найдены кликабельные хештеги: [${hashtags.join(', ')}]`);
        processedText = text.replace(/#\w+/g, '.');
        console.log(`🏷️ Хештеги заменены на точки в processTextCompletely`);
    }
    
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
            modifiedText = await translateForeignWords(modifiedText);
            
            if (originalText !== modifiedText) {
                console.log(`✅ Перевод выполнен успешно!`);
                console.log(`📝 Было: "${originalText.substring(0, 100)}..."`);
                console.log(`📝 Стало: "${modifiedText.substring(0, 100)}..."`);
            } else {
                console.log(`⚠️ Текст не изменился после перевода`);
            }
        } catch (error) {
            console.error('❌ Ошибка при переводе:', error.message);
            console.log('🔄 Возвращаю оригинальный текст');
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
        
        const statusText = `🔑 Статус токенов:

📊 Текущий: ${currentTokenIndex + 1}/${availableTokens.length} (из ${tokenSource})
🧠 Модель: ${currentModel}
🌐 API: ${apiType}
🔑 Токен: ${currentToken.substring(0, 20)}...
🔄 Автопереключение: ${settings.AUTO_SWITCH_TOKENS ? 'ВКЛ' : 'ОТКЛ'}
🤖 Клиент: ${openaiClient ? 'ПОДКЛЮЧЕН' : 'НЕ ПОДКЛЮЧЕН'}

📋 Всего токенов: ${tokens.length}
✅ Активных: ${activeTokens.length}
❌ Неактивных: ${tokens.length - activeTokens.length}`;
        
        ctx.reply(statusText);
    } else {
        ctx.reply('⚠️ Токены не загружены');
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

⏰ Автоматическая проверка токенов:
/toggle_auto_check - Включить/выключить автоматическую проверку
/set_check_interval <минуты> - Установить интервал проверки
/token_status - Показать статус автоматической проверки

🧪 Тестирование токенов:
/test_token [номер] - Протестировать конкретный токен
/test_all_tokens - Протестировать все токены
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
/test_translate - Протестировать перевод
/test_links - Протестировать обработку ссылок
/test_telegram_links - Протестировать обработку Telegram ссылок
/test_usernames - Протестировать обработку юзернеймов
/stats - Показать статистику бота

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

// Команда для тестирования обработки юзернеймов
bot.command('test_usernames', async (ctx) => {
    const testTexts = [
        'Свяжитесь с @admin для получения информации',
        'Наши контакты: @support @help @info',
        'Важная новость от @news_channel',
        'Реклама: @shop @store @sale купить сейчас!',
        'Смешанный текст: @user и https://example.com'
    ];
    
    ctx.reply(`👤 Тестирую обработку юзернеймов...`);
    
    for (let i = 0; i < testTexts.length; i++) {
        const originalText = testTexts[i];
        try {
            const processedText = processLinksInText(originalText);
            const cleanedText = cleanContent(originalText);
            const isAd = isAdContent(originalText);
            
            await ctx.reply(`📝 Тест ${i + 1}:\nОригинал: "${originalText}"\nОбработано: "${processedText}"\nОчищено: "${cleanedText}"\nРеклама: ${isAd ? 'ДА' : 'НЕТ'}`);
            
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

// Команда для принудительного включения переформулировки
bot.command('force_rewrite_on', (ctx) => {
    settings.ENABLE_REWRITE_FOR_ALL_MESSAGES = true;
    settings.USE_OPENROUTER = true;
    
    ctx.reply(`🚀 Переформулировка ПРИНУДИТЕЛЬНО ВКЛЮЧЕНА!\n🌐 OpenRouter API ВКЛЮЧЕН!\n\nТеперь все сообщения будут переформулированы.`);
    console.log(`🚀 Переформулировка принудительно включена`);
    
    // Переинициализируем клиент если нужно
    if (!openaiClient && tokens.length > 0) {
        console.log('🔄 Переинициализирую AI клиент...');
        openaiClient = initializeOpenAIClient(0);
    }
});

// Команда для настройки параметров переформулировки
bot.command('rewrite_settings', (ctx) => {
    const currentSettings = {
        'Минимальная оценка качества': settings.MIN_REWRITE_QUALITY_SCORE || 7,
        'Проверка качества': settings.ENABLE_QUALITY_CHECK ? 'ВКЛ' : 'ОТКЛ',
        'Автоисправление': settings.AUTO_FIX_LOW_QUALITY ? 'ВКЛ' : 'ОТКЛ',
        'Всегда применять': settings.ALWAYS_APPLY_REWRITE ? 'ВКЛ' : 'ОТКЛ',
        'Максимум попыток': settings.MAX_REWRITE_ATTEMPTS || 2,
        'Температура': settings.TEMPERATURE || 0.2,
        'Максимум токенов': settings.MAX_TOKENS || 300
    };
    
    const albumSettings = {
        'Переформулировка альбомов': settings.ENABLE_ALBUM_REWRITE ? 'ВКЛ' : 'ОТКЛ',
        'Задержка обработки альбомов': `${settings.ALBUM_PROCESSING_DELAY || 500}мс`,
        'Попытки поиска текста': settings.ALBUM_TEXT_SEARCH_ATTEMPTS || 1,
        'Задержка между попытками': `${settings.ALBUM_SEARCH_RETRY_DELAY || 500}мс`,
        'Задержка дебаунса альбомов': `${settings.ALBUM_DEBOUNCE_DELAY || 800}мс`,
        'Быстрый поиск текста': settings.FAST_ALBUM_TEXT_SEARCH ? 'ВКЛ' : 'ОТКЛ',
        'Максимальное время поиска': `${settings.MAX_ALBUM_SEARCH_TIME || 1500}мс`
    };
    
    let settingsText = `⚙️ Настройки переформулировки:\n\n`;
    for (const [key, value] of Object.entries(currentSettings)) {
        settingsText += `${key}: ${value}\n`;
    }
    
    settingsText += `\n🖼️ Настройки альбомов:\n`;
    for (const [key, value] of Object.entries(albumSettings)) {
        settingsText += `${key}: ${value}\n`;
    }
    
    settingsText += `\n💡 Используйте /set_rewrite_param для изменения параметров`;
    
    ctx.reply(settingsText);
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
    } catch (error) {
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
    console.log(`📋 Каналы-источники: ${SOURCE_CHANNELS.join(', ')}`);
    console.log(`🎯 NEWS_CHANNEL_ID: ${SOURCE_CHAT_ID}`);
    
    // === ОБРАБОТКА ОСНОВНОГО КАНАЛА (NEWS_CHANNEL_ID) ===
    if (!ctx.chat || ctx.chat.id !== SOURCE_CHAT_ID) {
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
            albumTextBuffer[groupId] = originalCaption;
            console.log(`📝 Сохраняю ОРИГИНАЛЬНЫЙ текст альбома для группы ${groupId}: "${originalCaption.substring(0, 100)}..."`);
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
                const sentMessages = await ctx.telegram.sendMediaGroup(TARGET_CHAT_ID, mediaGroup);
                console.log(`📦 Альбом из ${mediaGroup.length} элементов отправлен`);

                // Поручаем MTProto точно заменить подпись на оригинал из source (1:1), используя сохранённый source message id
                if (Array.isArray(sentMessages) && sentMessages.length > 0) {
                    const firstId = sentMessages.reduce((min, m) => (m.message_id < min ? m.message_id : min), sentMessages[0].message_id);
                    const savedId = albumCaptionSourceId[groupId] || null;
                    
                    // 🚀 ИСПРАВЛЯЕМ: Сохраняем текст альбома в задаче, чтобы не терять его
                    const originalCaption = savedId ? (post.caption || '') : '';
                    
                    // 🚀 ИСПРАВЛЯЕМ: Всегда создаем задачу, даже если текст не найден
                    queue.push({
                        type: 'album_edit_replace',
                        message_id: firstId,
                        target_chat: TARGET_CHAT_ID,
                        source_chat: SOURCE_CHAT_ID,
                        group_id: groupId,
                        source_caption_msg_id: savedId,
                        original_caption: originalCaption // 🆕 Сохраняем оригинальный текст
                    });
                    
                    if (originalCaption && originalCaption.trim() !== '') {
                        console.log(`📝 Задача album_edit_replace добавлена (group ${groupId}, target msg ${firstId}, source msg ${savedId || 'auto'})`);
                        console.log(`📄 Оригинальный текст: "${originalCaption.substring(0, 100)}..."`);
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
                
                // Очищаем контент от рекламы и ссылок (после проверки)
                cleanedText = cleanContent(originalText);
            }
            
            const hasCustomEmoji = Array.isArray(post.entities) && post.entities.some(e => e.type === 'custom_emoji');
            const hasMedia = Boolean(post.photo || post.video || post.document || post.animation || post.sticker);
            
            // Добавляем задачу на пересылку с удалением отправителя
            queue.push({
                type: 'forward',
                from_chat: SOURCE_CHAT_ID,
                message_id: post.message_id,
                target_chat: TARGET_CHAT_ID,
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
console.log(`📡 Исходный канал: ${SOURCE_CHAT_ID} (новости)`);
console.log(`🚫 Фильтрация рекламы: ${global.AD_FILTER_ENABLED ? 'ВКЛЮЧЕНА' : 'ОТКЛЮЧЕНА'}`);
console.log(`🎯 Целевой канал: ${TARGET_CHAT_ID} (перевод и изменение текста)`);
console.log(`📥 Каналы-источники: ${SOURCE_CHANNELS.join(', ')}`);
console.log(`🔄 Схема: ${SOURCE_CHANNELS.length} каналов → NEWS_CHANNEL_ID → TEST_CHANNEL_ID (с AI обработкой)`);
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
    
    // Очищаем старые записи из albumBuffer
    for (const [groupId, timestamp] of Object.entries(albumBuffer)) {
        if (timestamp < tenMinutesAgo) {
            delete albumBuffer[groupId];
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

    // === ОБРАБОТЧИК ДЛЯ КАНАЛОВ-ИСТОЧНИКОВ ЧЕРЕЗ ОСНОВНОЙ MTProto ===
    console.log('🎯 Добавляю обработчик для каналов-источников через основной MTProto...');
    
    // Буфер для альбомов каналов-источников
    const folderBuffers = new Map();
    
    // Простой обработчик сообщений из каналов-источников (через основной клиент)
    client.addEventHandler(async (event) => {
        const msg = event.message;
        const key = `${msg.chatId}_${msg.groupedId || msg.id}`;
        
        if (msg.groupedId) {
            // Обработка альбомов
            if (!folderBuffers.has(key)) {
                folderBuffers.set(key, []);
                setTimeout(async () => {
                    const group = folderBuffers.get(key) || [];
                    folderBuffers.delete(key);
                    const ids = group.map(m => m.id).sort((a,b)=>a-b);
                    
                    // ⚡ ПРОСТАЯ ПЕРЕСЫЛКА - сохраняется "переслано от"
                    await client.forwardMessages(SOURCE_CHAT_ID, { 
                        messages: ids, 
                        fromPeer: group[0].chatId 
                    });
                    console.log('✅ Альбом переслан (с пометкой)');
                }, 3000);
            }
            folderBuffers.get(key).push(msg);
        } else {
            // ⚡ ПРОСТАЯ ПЕРЕСЫЛКА - сохраняется "переслано от"
            await client.forwardMessages(SOURCE_CHAT_ID, { 
                messages: [msg.id], 
                fromPeer: msg.chatId 
            });
            console.log('✅ Сообщение переслано (с пометкой)');
        }
    }, new NewMessage({ chats: SOURCE_CHANNELS.map(id => BigInt(id)) }));

    // Обработчик для альбомов в целевом канале
    const albumProcessed = new Set();
    client.addEventHandler(async ({ message }) => {
        if (message.chatId.toString() !== TARGET_CHAT_ID.toString()) return;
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
            if (savedId) {
                try {
                    const gm = await client.invoke(new Api.messages.GetHistory({
                        peer: SOURCE_CHAT_ID,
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
                    peer: SOURCE_CHAT_ID,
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
                peer: TARGET_CHAT_ID,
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
                        peer: TARGET_CHAT_ID,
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
    }, new NewMessage({ chats: [TARGET_CHAT_ID] }));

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
                
                // Проверяем наличие кастомных эмодзи (как в одиночных сообщениях)
                const hasCustom = Array.isArray(finalEntities) && finalEntities.some(e => e.className === 'MessageEntityCustomEmoji');
                if (hasCustom) {
                    // Копируем entities, но удаляем линк-entities, эмодзи сохраняем (как в одиночных)
                    const originalEntitiesCount = finalEntities.length;
                    finalEntities = finalEntities.filter(e => e.className !== 'MessageEntityUrl' && e.className !== 'MessageEntityTextUrl');
                    if (finalEntities.length !== originalEntitiesCount) {
                        console.log(`🔗 Удалено ${originalEntitiesCount - finalEntities.length} ссылочных entities из альбома`);
                    }
                    baseTextForEntities = srcWithText.message || '';
                }
                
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

                // 2) Применяем финальный текст (переформулированный или оригинальный) и entities
                await client.invoke(new Api.messages.EditMessage({
                    peer: task.target_chat,
                    id: task.message_id,
                    message: finalText,
                    entities: finalEntities
                }));
                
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
                        
                        // Проверяем наличие кастомных эмодзи (как в альбомах)
                        const hasCustom = Array.isArray(finalEntities) && finalEntities.some(e => e.className === 'MessageEntityCustomEmoji');
                        if (hasCustom) {
                            // Копируем entities, но удаляем линк-entities, эмодзи сохраняем (как в альбомах)
                            const originalEntitiesCount = finalEntities.length;
                            finalEntities = finalEntities.filter(e => e.className !== 'MessageEntityUrl' && e.className !== 'MessageEntityTextUrl');
                            if (finalEntities.length !== originalEntitiesCount) {
                                console.log(`🔗 Удалено ${originalEntitiesCount - finalEntities.length} ссылочных entities из одиночного сообщения`);
                            }
                            baseTextForEntities = srcMsg?.message || task.original_text || '';
                        }
                        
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
        
        // Тестовый запрос
        const completion = await testClient.chat.completions.create({
            model: model,
            messages: [
                { role: 'system', content: 'Ответь одним словом: "работает"' },
                { role: 'user', content: 'Тест' }
            ],
            max_tokens: 10,
            temperature: 0.1
        });
        
        const response = completion.choices[0]?.message?.content?.trim();
        console.log(`✅ Токен работает! Ответ: "${response}"`);
        return true;
        
    } catch (error) {
        console.error(`❌ Ошибка тестирования токена:`, error.message);
        if (error.message.includes('Insufficient credits')) {
            console.log('💰 Недостаточно кредитов - пополните баланс на https://openrouter.ai/');
        } else if (error.message.includes('Invalid API key')) {
            console.log('🔑 Неверный API ключ');
        } else if (error.message.includes('Rate limit')) {
            console.log('⏰ Превышен лимит запросов');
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
    console.log('🔄 Перезапускаю бота через 5 секунд...');
    
    setTimeout(() => {
        console.log('🚀 Перезапуск бота...');
        process.exit(1); // Выход с кодом ошибки для перезапуска
    }, 5000);
});

// Обработчик необработанных отклонений промисов
process.on('unhandledRejection', (reason, promise) => {
    console.error('❌ Необработанное отклонение промиса:', reason);
    console.log('🔄 Перезапускаю бота через 5 секунд...');
    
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

// === EXPRESS СЕРВЕР ===
const express = require('express');
const app = express();
const port = 3000;

app.get('/', (req, res) => {
  res.send('Hello World!');
});

// Запуск Express сервера
app.listen(port, () => {
  console.log(`🌐 Express сервер запущен на порту ${port}`);
});