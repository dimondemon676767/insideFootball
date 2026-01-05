// Упрощенный тест регулярного выражения
try {
    const settings = require('./settings');
    console.log('✅ Settings загружены');
    console.log('MIN_WORD_LENGTH:', settings.MIN_WORD_LENGTH);
    
    const testText = "🚨⚽️ | NEW: Crystal Palace have won their first-ever major European game after a 1-0 win over Fredri...";
    console.log('📝 Тестовый текст:', testText);
    
    // Простое регулярное выражение для английских слов
    const englishWords = testText.match(/[a-zA-Z]{3,}/g) || [];
    console.log('🔍 Найдено английских слов:', englishWords.length);
    console.log('🔍 Слова:', englishWords);
    
} catch (error) {
    console.error('❌ Ошибка:', error.message);
}
