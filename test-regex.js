// Тест регулярного выражения для поиска иностранных слов
const settings = require('./settings');

const testText = "🚨⚽️ | NEW: Crystal Palace have won their first-ever major European game after a 1-0 win over Fredri...";

console.log('🧪 Тестирование регулярного выражения для поиска иностранных слов');
console.log('📝 Тестовый текст:', testText);
console.log('📏 Длина текста:', testText.length);
console.log('🔧 MIN_WORD_LENGTH:', settings.MIN_WORD_LENGTH);

// Регулярное выражение из Bot.js
const foreignWordRegex = new RegExp(`[a-zA-Z\u4e00-\u9fff\u3040-\u309f\u30a0-\u30ff\uac00-\ud7af\u0600-\u06ff\u0590-\u05ff]{${settings.MIN_WORD_LENGTH},}`, 'g');
const foreignWords = testText.match(foreignWordRegex) || [];

console.log('🔍 Найдено иностранных слов:', foreignWords.length);
console.log('🔍 Слова для перевода:', foreignWords);

// Проверяем украинские символы
const ukrainianRegex = /[іїєґ]/gi;
const hasUkrainian = ukrainianRegex.test(testText);
console.log('🇺🇦 Обнаружен украинский текст:', hasUkrainian);

// Проверяем каждое слово отдельно
console.log('\n🔍 Анализ каждого слова:');
const words = testText.split(/\s+/);
words.forEach((word, index) => {
    const cleanWord = word.replace(/[^\w]/g, ''); // убираем спецсимволы
    if (cleanWord.length >= settings.MIN_WORD_LENGTH) {
        const isForeign = foreignWordRegex.test(cleanWord);
        console.log(`${index + 1}. "${cleanWord}" (${cleanWord.length} символов) - ${isForeign ? 'ИНОСТРАННОЕ' : 'русское'}`);
    }
});

// Проверяем настройки
console.log('\n📋 Настройки перевода:');
console.log('ENABLE_TRANSLATION:', settings.ENABLE_TRANSLATION);
console.log('MAX_WORDS_TO_TRANSLATE:', settings.MAX_WORDS_TO_TRANSLATE);
console.log('FORCE_ENGLISH_WORD_CHECK:', settings.FORCE_ENGLISH_WORD_CHECK);

if (foreignWords.length === 0 && !hasUkrainian) {
    console.log('\n❌ ПРОБЛЕМА: Текст не содержит иностранных слов для перевода!');
    console.log('💡 Возможные причины:');
    console.log('   1. Регулярное выражение слишком строгое');
    console.log('   2. Слова короче MIN_WORD_LENGTH');
    console.log('   3. Слова содержат спецсимволы');
} else {
    console.log('\n✅ Текст содержит иностранные слова для перевода');
}
