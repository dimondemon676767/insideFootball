// Тест перевода с рабочими токенами
const OpenAI = require('openai');
const settings = require('./settings');
const tokenPool = require('./tokenPool');

console.log("🧪 Тестирование перевода с рабочими токенами\n");

async function testTranslation() {
    try {
        // Используем первый рабочий токен
        const token = tokenPool[0].token;
        const model = tokenPool[0].model;
        
        console.log(`🔑 Используем токен: ${token.substring(0, 20)}...`);
        console.log(`🧠 Модель: ${model}`);
        
        const client = new OpenAI({
            apiKey: token,
            baseURL: settings.OPENROUTER_BASE_URL,
            defaultHeaders: {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            }
        });
        
        // Тестовый текст для перевода
        const testText = "Hello world! Crystal Palace have won their first-ever major European game.";
        
        console.log(`📝 Тестовый текст: "${testText}"`);
        console.log("🔄 Отправляем запрос на перевод...");
        
        const response = await client.chat.completions.create({
            model: model,
            messages: [
                {
                    role: 'system',
                    content: 'Ты - помощник для перевода иностранных слов на русский язык. Особое внимание уделяй украинскому языку (слова с буквами і, ї, є, ґ). Если получаешь украинский текст целиком - переведи его полностью. Если отдельные слова - переведи каждое. ВАЖНО: Отвечай ТОЛЬКО переводами, БЕЗ пометок о языке, БЕЗ скобок, БЕЗ дополнительного текста.'
                },
                {
                    role: 'user',
                    content: `Переведи следующие иностранные слова на русский язык. Определи язык каждого слова и переведи его. Верни только переводы через запятую, без дополнительного текста:\n${testText}`
                }
            ],
            max_tokens: settings.MAX_TOKENS,
            temperature: settings.TEMPERATURE
        });
        
        const translation = response.choices[0]?.message?.content?.trim();
        
        if (translation) {
            console.log(`✅ Перевод выполнен успешно!`);
            console.log(`📝 Результат: "${translation}"`);
        } else {
            console.log(`❌ Пустой ответ от API`);
        }
        
    } catch (error) {
        console.log(`❌ Ошибка перевода: ${error.message}`);
        if (error.response) {
            console.log(`   Статус: ${error.response.status}`);
            console.log(`   Данные: ${JSON.stringify(error.response.data)}`);
        }
    }
}

testTranslation().catch(console.error);

