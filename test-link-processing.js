// Тестовый файл для проверки обработки ссылок
// Запуск: node test-link-processing.js

// Копируем функции из Bot.js для тестирования
const settings = {
    REMOVE_TELEGRAM_LINKS_COMPLETELY: false
};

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
    
    // Дополнительно деактивируем автоссылки Telegram:
    // 1) заменяем точку внутри доменов на U+2024 (example.com -> example․com)
    processedText = processedText.replace(/([A-Za-z0-9\-])\.([A-Za-z0-9\-])/g, '$1\u2024$2');
    // 2) добавляем нулевой пробел после точки перед TLD, чтобы не склеивалось в URL
    processedText = processedText.replace(/\.(?=[A-Za-z]{2,})/g, '.\u200B');
    
    return processedText;
}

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
    
    return cleanedText;
}

// Тестовые случаи
const testCases = [
    '🔗 Ссылка для приглашения👇 t.me/+5pkHloGJBGowYWQy',
    'Присоединяйтесь: telegram.me/+5pkHloGJBGowYWQy',
    'Наш канал: t․me/+5pkHloGJBGowYWQy',
    'Смешанный текст: https://example.com и t.me/+5pkHloGJBGowYWQy',
    'Обычная ссылка: www.google.com',
    'Протокол: http://test.ru',
    'Без ссылок: просто текст',
    'Ссылка с эмодзи: 🔗 t.me/+5pkHloGJBGowYWQy 📱'
];

console.log('🧪 Тестирование обработки ссылок...\n');

testCases.forEach((testCase, index) => {
    console.log(`📝 Тест ${index + 1}:`);
    console.log(`Оригинал: "${testCase}"`);
    
    const processed = processLinksInText(testCase);
    console.log(`Обработано: "${processed}"`);
    
    const cleaned = cleanContent(testCase);
    console.log(`Очищено: "${cleaned}"`);
    
    console.log('---');
});

console.log('✅ Тестирование завершено!');
