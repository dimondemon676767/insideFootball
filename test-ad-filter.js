// Тестовый файл для проверки фильтрации рекламы
// Запуск: node test-ad-filter.js

// Копируем функцию isAdContent из Bot.js
function isAdContent(text) {
    if (!text) return false;
    
    const adPatterns = [
        // 🎯 ОСНОВНЫЕ РЕКЛАМНЫЕ СЛОВА (блокируем всегда)
        /\b(реклама|advertisement|sponsored|промо|promo|рекламный|advertising|рекламная|рекламное)\b/gi,
        
        // 🎰 РОЗЫГРЫШИ И КОНКУРСЫ (блокируем всегда)
        /(розыгрыш|конкурс|giveaway|contest|приз|призы|prize|prizes|лотерея|lottery)/gi,
        
        // 📱 ПРИЗЫВЫ К ПОДПИСКЕ (блокируем всегда)
        /(подписывайтесь|subscribe|подпишитесь|подпишись|follow|следите|follow us|присоединяйтесь|join|подписка|subscription)/gi,
        
        // 🎲 СТАВКИ И АЗАРТНЫЕ ИГРЫ (блокируем всегда)
        /\b(ставки|ставка|bet|betting|казино|casino|играть|play|выигрыш|win|выиграть|winning|выигрывайте)\b/gi,
        
        // 💰 ЯВНЫЕ ПРИЗЫВЫ К ПОКУПКЕ (блокируем всегда)
        /\b(купить|buy|заказать|order|приобрести|purchase|закажите|купите|покупайте|buy now)\b/gi,
        
        // 🏪 МАГАЗИНЫ И ТОВАРЫ (блокируем всегда)
        /\b(магазин|shop|store|товар|product|услуга|service|заказ|booking)\b/gi,
        
        // 📞 КОНТАКТЫ ДЛЯ ЗАКАЗА (блокируем всегда)
        /\b(звоните|call|пишите|write|whatsapp|telegram|viber|контакты|contacts|свяжитесь|связаться|напишите|написать)\b/gi,
        
        // 🌐 СОЦИАЛЬНЫЕ СЕТИ (блокируем всегда)
        /\b(instagram|facebook|vk|youtube|tiktok|twitter|x\.com)\b/gi,
        
        // 📧 EMAIL АДРЕСА (блокируем всегда)
        /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g,
        
        // 📱 ТЕЛЕФОНЫ (блокируем всегда)
        /\+?[\d\s\-\(\)]{10,}/g,
        
        // 🔗 ССЫЛКИ НА САЙТЫ (блокируем всегда)
        /\b(www\.|http|https|\.com|\.ru|\.org|\.net)\b/gi,
        
        // 🏷️ РЕКЛАМНЫЕ ХЕШТЕГИ (блокируем всегда)
        /#(реклама|розыгрыш|конкурс|подпишись|ставки|купить|заказать|магазин|shop|sale|contest|giveaway|prize|win)/gi
    ];
    
    let adScore = 0;
    const foundPatterns = [];
    
    let textToCheck = text;
    
    adPatterns.forEach((pattern, index) => {
        const matches = textToCheck.match(pattern);
        if (matches) {
            adScore += matches.length;
            foundPatterns.push({
                pattern: index,
                matches: matches,
                count: matches.length
            });

        }
    });
    
    // Строгая фильтрация - порог 1
    const isAd = adScore >= 1;
    
    return isAd;
}

// Тестовые случаи
const testCases = [
    {
        name: "Розыгрыш",
        text: "🔥 РОЗЫГРЫШ iPhone! Подписывайтесь и участвуйте! Приз - новый телефон!",
        expected: true
    },
    {
        name: "Призыв к подписке",
        text: "Подписывайтесь на наш канал для новостей!",
        expected: true
    },
    {
        name: "Ставки",
        text: "Делайте ставки на матчи! Выигрывайте деньги!",
        expected: true
    },
    {
        name: "Реклама магазина",
        text: "Купить товар можно в нашем магазине. Звоните: +1234567890",
        expected: true
    },
    {
        name: "Социальные сети",
        text: "Подписывайтесь на Instagram и Facebook!",
        expected: true
    },
    {
        name: "Спортивная новость с эмодзи (должна пройти)",
        text: "🔥💥⚡ Отличный матч! ⚽🎯🏆",
        expected: false
    },
    {
        name: "Конкурс",
        text: "КОНКУРС! Участвуйте и выигрывайте призы!",
        expected: true
    },
    {
        name: "Футбольная новость (должна пройти)",
        text: "Матч завершен со счетом 2:1. Отличная игра!",
        expected: false
    },
    {
        name: "Спортивная новость (должна пройти)",
        text: "Команда выиграла со счетом 3:0. Отличный результат!",
        expected: false
    },
    {
        name: "Новость без рекламы (должна пройти)",
        text: "Важная новость: забит гол в матче между командами",
        expected: false
    },
    {
        name: "Новость с цифрами (должна пройти)",
        text: "Матч завершен со счетом 2:1. Команда заняла 3 место в турнире.",
        expected: false
    },
    {
        name: "Новость с эмодзи (должна пройти)",
        text: "⚽ Отличный гол! 🎯 Точный удар!",
        expected: false
    },
    {
        name: "Новость с французским флагом (должна пройти)",
        text: "🇫🇷 Килиан Мбаппе стремится к четвёртому подряд сезону с 40+ голами 😮‍💨",
        expected: false
    },
    {
        name: "Спортивная новость с эмодзи огня (должна пройти)",
        text: "🔥 Невероятный матч! Команда показала отличную игру 💪⚽",
        expected: false
    },
    {
        name: "Новость с between (должна пройти)",
        text: "🚨⚽️ | NEW: Jules Koundé will sign his new five-year contract with Barcelona on Thursday.",
        expected: false
    }
];

console.log("🧪 Тестирование фильтрации рекламы\n");

let passed = 0;
let total = testCases.length;

testCases.forEach((testCase, index) => {
    console.log(`\n📝 Тест ${index + 1}: ${testCase.name}`);
    console.log(`📄 Текст: "${testCase.text}"`);
    
    const result = isAdContent(testCase.text);
    const status = result === testCase.expected ? "✅ ПРОШЕЛ" : "❌ ПРОВАЛЕН";
    
    console.log(`🎯 Результат: ${result ? "РЕКЛАМА" : "НЕ РЕКЛАМА"}`);
    console.log(`📊 Ожидалось: ${testCase.expected ? "РЕКЛАМА" : "НЕ РЕКЛАМА"}`);
    console.log(`📈 Статус: ${status}`);
    
    if (result === testCase.expected) {
        passed++;
    }
});

console.log(`\n📊 Итоговый результат: ${passed}/${total} тестов прошли`);
console.log(`📈 Успешность: ${Math.round((passed / total) * 100)}%`);

if (passed === total) {
    console.log("🎉 Все тесты прошли успешно! Фильтрация работает корректно.");
} else {
    console.log("⚠️ Некоторые тесты не прошли. Проверьте настройки фильтрации.");
}
