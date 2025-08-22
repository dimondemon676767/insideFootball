// Тест исправленного перевода
const { translateForeignWords } = require('./Bot.js');

async function testTranslation() {
    const testText = "🚨⚽️ | NEW: Crystal Palace have won their first-ever major European game after a 1-0 win over Fredri...";
    
    console.log('🧪 Тестирование исправленного перевода');
    console.log('📝 Тестовый текст:', testText);
    
    try {
        const result = await translateForeignWords(testText);
        console.log('✅ Результат перевода:', result);
        
        if (result !== testText) {
            console.log('✅ Перевод работает!');
        } else {
            console.log('⚠️ Текст не изменился');
        }
    } catch (error) {
        console.error('❌ Ошибка:', error.message);
    }
}

testTranslation();
