// Тестовый файл для демонстрации функций обработки текста
const { processTextCompletely, modifyText, translateEnglishWords, preserveEmojis } = require('./Bot.js');

// Тестовые примеры
async function testFunctions() {
    console.log('🧪 Тестирование функций обработки текста\n');
    
    // Тест 1: Простой текст с эмодзи
    console.log('📝 Тест 1: Простой текст с эмодзи');
    const text1 = 'Привет! 😊 Как дела?';
    const result1 = await processTextCompletely(text1);
    console.log(`Исходный: ${text1}`);
    console.log(`Результат: ${result1}\n`);
    
    // Тест 2: Текст с английскими словами
    console.log('📝 Тест 2: Текст с английскими словами');
    const text2 = 'Breaking news! Важная информация о новом update';
    const result2 = await processTextCompletely(text2);
    console.log(`Исходный: ${text2}`);
    console.log(`Результат: ${result2}\n`);
    
    // Тест 3: Текст с кастомными эмодзи
    console.log('📝 Тест 3: Текст с кастомными эмодзи');
    const text3 = ':star: Важная новость :heart: Срочно!';
    const result3 = await processTextCompletely(text3);
    console.log(`Исходный: ${text3}`);
    console.log(`Результат: ${result3}\n`);
    
    // Тест 4: Смешанный текст
    console.log('📝 Тест 4: Смешанный текст');
    const text4 = '🚨 Breaking news! :star: Важная информация о новом update 😊';
    const result4 = await processTextCompletely(text4);
    console.log(`Исходный: ${text4}`);
    console.log(`Результат: ${result4}\n`);
}

// Запуск тестов
testFunctions().catch(console.error);

