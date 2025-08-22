// Тест приоритета перевода: Google Translate → Google Translate → AI
const axios = require('axios');
const OpenAI = require('openai');
const settings = require('./settings');
const tokenPool = require('./tokenPool');

console.log("🧪 Тестирование приоритета перевода\n");

async function translateWithGoogleTranslate(text, forceFail = false) {
    console.log(`🌐 Google Translate: перевод "${text}"`);
    
    if (forceFail) {
        console.log(`❌ Google Translate принудительно отключен для теста`);
        return null;
    }
    
    try {
        const response = await axios.get('https://translate.googleapis.com/translate_a/single', {
            params: {
                client: 'gtx',
                sl: 'auto',
                tl: 'ru',
                dt: 't',
                q: text
            },
            timeout: 5000
        });
        
        if (response.data && response.data[0]) {
            let fullTranslation = '';
            for (let i = 0; i < response.data[0].length; i++) {
                const part = response.data[0][i];
                if (part && part[0]) {
                    fullTranslation += part[0];
                }
            }
            
            if (fullTranslation && fullTranslation.trim() !== text.trim()) {
                console.log(`✅ Google Translate: "${text}" → "${fullTranslation}"`);
                return fullTranslation;
            } else {
                console.log(`⚠️ Google Translate: текст не изменился`);
                return null;
            }
        }
    } catch (error) {
        console.log(`❌ Google Translate ошибка: ${error.message}`);
        return null;
    }
    
    return null;
}

async function translateWithAI(text) {
    console.log(`🤖 AI перевод: перевод "${text}"`);
    
    try {
        const token = tokenPool[0].token;
        const model = tokenPool[0].model;
        
        const client = new OpenAI({
            apiKey: token,
            baseURL: settings.OPENROUTER_BASE_URL,
            defaultHeaders: {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            }
        });
        
        const response = await client.chat.completions.create({
            model: model,
            messages: [
                {
                    role: 'system',
                    content: 'Ты - помощник для перевода иностранных слов на русский язык. Верни только перевод, без дополнительного текста.'
                },
                {
                    role: 'user',
                    content: `Переведи на русский: ${text}`
                }
            ],
            max_tokens: 100,
            temperature: 0.1
        });
        
        const translation = response.choices[0]?.message?.content?.trim();
        if (translation) {
            console.log(`✅ AI перевод: "${text}" → "${translation}"`);
            return translation;
        }
    } catch (error) {
        console.log(`❌ AI перевод ошибка: ${error.message}`);
        return null;
    }
    
    return null;
}

async function testTranslationPriority(forceGoogleFail = false) {
    const testText = "Hello world! Crystal Palace have won their first-ever major European game.";
    
    console.log(`📝 Тестовый текст: "${testText}"`);
    if (forceGoogleFail) {
        console.log("🔧 Тест с принудительным отключением Google Translate");
    }
    console.log("🔄 Начинаем перевод по приоритету...\n");
    
    // 1. ПЕРВАЯ ПОПЫТКА Google Translate
    console.log("1️⃣ ПЕРВАЯ ПОПЫТКА Google Translate:");
    let result = await translateWithGoogleTranslate(testText, forceGoogleFail);
    
    if (result) {
        console.log("✅ Перевод завершен через Google Translate (попытка 1)");
        return result;
    }
    
    // 2. ВТОРАЯ ПОПЫТКА Google Translate
    console.log("\n2️⃣ ВТОРАЯ ПОПЫТКА Google Translate:");
    await new Promise(resolve => setTimeout(resolve, 1000)); // Задержка
    result = await translateWithGoogleTranslate(testText, forceGoogleFail);
    
    if (result) {
        console.log("✅ Перевод завершен через Google Translate (попытка 2)");
        return result;
    }
    
    // 3. AI ПЕРЕВОД
    console.log("\n3️⃣ AI ПЕРЕВОД:");
    result = await translateWithAI(testText);
    
    if (result) {
        console.log("✅ Перевод завершен через AI");
        return result;
    }
    
    console.log("❌ Все методы перевода не сработали");
    return testText; // Возвращаем оригинал
}

async function runTests() {
    // Тест 1: Нормальная работа Google Translate
    console.log("=".repeat(60));
    console.log("ТЕСТ 1: Google Translate работает");
    console.log("=".repeat(60));
    const result1 = await testTranslationPriority(false);
    console.log(`\n🎯 ФИНАЛЬНЫЙ РЕЗУЛЬТАТ: "${result1}"`);

    console.log("\n" + "=".repeat(60));
    console.log("ТЕСТ 2: Google Translate недоступен → переход к AI");
    console.log("=".repeat(60));
    const result2 = await testTranslationPriority(true);
    console.log(`\n🎯 ФИНАЛЬНЫЙ РЕЗУЛЬТАТ: "${result2}"`);
}

runTests().catch(error => {
    console.error("❌ Ошибка тестирования:", error.message);
});
