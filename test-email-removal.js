// Тест полного удаления ссылок и юзернеймов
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
    
    // 11) Очищаем множественные пробелы
    processedText = processedText.replace(/\s+/g, ' ').trim();
    
    return processedText;
}

// Тестовые случаи
const testCases = [
    "Свяжитесь с нами: user@example.com для получения информации",
    "Посетите https://example.com и www.test.ru",
    "Telegram: t.me/+5pkHloGJBGowYWQy или @username",
    "Короткая ссылка: bit.ly/abc123",
    "IP адрес: 192.168.1.1",
    "Смешанный текст: user@example.com https://site.com @admin",
    "Текст без ссылок остается без изменений",
    "Множественные ссылки: https://site1.com www.site2.com t.me/channel @user1 @user2"
];

console.log("🧪 Тестирование полного удаления ссылок и юзернеймов:\n");

testCases.forEach((testCase, index) => {
    const processed = processLinksInText(testCase);
    console.log(`📝 Тест ${index + 1}:`);
    console.log(`   Оригинал: "${testCase}"`);
    console.log(`   Результат: "${processed}"`);
    console.log(`   Изменения: ${testCase !== processed ? '✅ УДАЛЕНО' : '❌ НЕТ ИЗМЕНЕНИЙ'}`);
    console.log('');
});

console.log("✅ Тестирование завершено!");
