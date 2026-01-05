// Тест сохранения форматирования текста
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
    
    // 11) Сохраняем форматирование текста
    // Заменяем множественные пробелы на один, но сохраняем переносы строк
    processedText = processedText.replace(/[ \t]+/g, ' ');
    // Убираем пробелы в начале и конце строк, но сохраняем переносы
    processedText = processedText.replace(/^[ \t]+/gm, '');
    processedText = processedText.replace(/[ \t]+$/gm, '');
    // Убираем пустые строки в начале и конце
    processedText = processedText.replace(/^\n+/, '');
    processedText = processedText.replace(/\n+$/, '');
    
    return processedText;
}

// Тестовые случаи с форматированием
const testCases = [
    `📰 Важная новость!

⚽️ Футбольный матч состоялся вчера.

🏆 Результат: 2-1

📱 Подробности: https://example.com
📧 Контакт: user@example.com
👤 Автор: @username`,

    `🔥 СРОЧНО!

Новости футбола:

• Матч завершен
• Счет: 3-0
• Лучший игрок: @player

Ссылки:
- t.me/channel
- www.site.com
- bit.ly/abc123`,

    `📊 Статистика матча

Команда А vs Команда B

Голы:
• 15' - Первый гол
• 45' - Второй гол
• 67' - Третий гол

IP сервера: 192.168.1.1
Email: admin@site.com`
];

console.log("🧪 Тестирование сохранения форматирования:\n");

testCases.forEach((testCase, index) => {
    const processed = processLinksInText(testCase);
    console.log(`📝 Тест ${index + 1}:`);
    console.log(`   Оригинал:`);
    console.log(`   "${testCase}"`);
    console.log(`   Результат:`);
    console.log(`   "${processed}"`);
    console.log(`   Сохранено форматирование: ${processed.includes('\n') ? '✅ ДА' : '❌ НЕТ'}`);
    console.log(`   Количество строк: ${(processed.match(/\n/g) || []).length + 1}`);
    console.log('');
});

console.log("✅ Тестирование завершено!");

