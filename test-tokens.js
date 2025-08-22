// Тестирование первых 5 токенов для поиска рабочих
const OpenAI = require('openai');
const settings = require('./settings');
const tokenPool = require('./tokenPool');

console.log("🔍 Тестирование первых 5 токенов OpenRouter\n");

let workingTokens = [];
let failedTokens = [];

async function testToken(token, index) {
    try {
        console.log(`🧪 Тестирую токен ${index + 1}/5: ${token.substring(0, 20)}...`);
        
        const client = new OpenAI({
            apiKey: token,
            baseURL: settings.OPENROUTER_BASE_URL,
            defaultHeaders: {
                'HTTP-Referer': 'https://github.com/your-repo',
                'X-Title': 'Telegram Bot Reposter'
            }
        });
        
        const response = await client.chat.completions.create({
            model: 'deepseek/deepseek-chat-v3-0324:free',
            messages: [
                { role: 'system', content: 'Ты помощник для перевода.' },
                { role: 'user', content: 'Переведи слово "hello" на русский' }
            ],
            max_tokens: 10,
            temperature: 0.1
        });
        
        if (response.choices && response.choices[0] && response.choices[0].message) {
            console.log(`   ✅ Токен ${index + 1} РАБОТАЕТ!`);
            workingTokens.push({ token, index: index + 1 });
            return true;
        } else {
            console.log(`   ❌ Токен ${index + 1} неверный ответ`);
            failedTokens.push({ token, index: index + 1, error: 'Неверный ответ' });
            return false;
        }
        
    } catch (error) {
        console.log(`   ❌ Токен ${index + 1} ОШИБКА: ${error.message}`);
        failedTokens.push({ token, index: index + 1, error: error.message });
        return false;
    }
}

async function testFirstTokens() {
    const tokensToTest = tokenPool.slice(0, 5);
    console.log(`📊 Начинаю тестирование первых ${tokensToTest.length} токенов...\n`);
    
    for (let i = 0; i < tokensToTest.length; i++) {
        await testToken(tokensToTest[i].token, i);
        
        // Небольшая задержка между запросами
        if (i < tokensToTest.length - 1) {
            await new Promise(resolve => setTimeout(resolve, 500));
        }
    }
    
    console.log("\n📊 РЕЗУЛЬТАТЫ ТЕСТИРОВАНИЯ:");
    console.log(`✅ Рабочих токенов: ${workingTokens.length}`);
    console.log(`❌ Нерабочих токенов: ${failedTokens.length}`);
    
    if (workingTokens.length > 0) {
        console.log("\n✅ РАБОЧИЕ ТОКЕНЫ:");
        workingTokens.forEach((item, i) => {
            console.log(`   ${i + 1}. Токен ${item.index}: ${item.token.substring(0, 20)}...`);
        });
    }
    
    if (failedTokens.length > 0) {
        console.log("\n❌ НЕРАБОЧИЕ ТОКЕНЫ:");
        failedTokens.forEach((item, i) => {
            console.log(`   ${i + 1}. Токен ${item.index}: ${item.error}`);
        });
    }
    
    console.log(`\n💡 Рекомендации:`);
    if (workingTokens.length === 0) {
        console.log(`   • Первые 5 токенов недействительны`);
        console.log(`   • Проверьте баланс на OpenRouter`);
        console.log(`   • Обновите токены в tokenPool.js`);
        console.log(`   • Запустите полный тест: node test-all-tokens.js`);
    } else {
        console.log(`   • Найдено ${workingTokens.length} рабочих токенов`);
        console.log(`   • Бот будет использовать эти токены для перевода`);
    }
}

testFirstTokens().catch(console.error);
