// Тест логики определения групп
const config = require('./config');

console.log('🔍 ТЕСТИРОВАНИЕ ЛОГИКИ ГРУПП');
console.log('==============================');

// Загружаем конфигурацию
const SOURCE_CHANNELS = config.SOURCE_CHANNELS;
const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2;
const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3;

console.log('\n📋 КОНФИГУРАЦИЯ:');
console.log('SOURCE_CHANNELS:', SOURCE_CHANNELS);
console.log('SOURCE_CHANNELS_2:', SOURCE_CHANNELS_2);
console.log('SOURCE_CHANNELS_3:', SOURCE_CHANNELS_3);

// Функция определения группы (копия из Bot.js)
function getChannelGroup(chatId) {
    const numericChatId = Number(chatId);
    
    console.log(`\n🔍 Проверяю канал ${chatId} (числовой: ${numericChatId})`);
    
    if (SOURCE_CHANNELS.includes(numericChatId)) {
        console.log(`   ✅ ГРУППА 1: ${chatId} найден в SOURCE_CHANNELS`);
        return 'GROUP_1';
    } else if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(numericChatId)) {
        console.log(`   ✅ ГРУППА 2: ${chatId} найден в SOURCE_CHANNELS_2`);
        return 'GROUP_2';
    } else if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(numericChatId)) {
        console.log(`   ✅ ГРУППА 3: ${chatId} найден в SOURCE_CHANNELS_3`);
        return 'GROUP_3';
    }
    
    console.log(`   ❌ Канал ${chatId} не найден ни в одной группе`);
    return null;
}

// Тестируем все каналы
console.log('\n🧪 ТЕСТИРОВАНИЕ КАЖДОГО КАНАЛА:');

console.log('\n--- ГРУППА 1 ---');
SOURCE_CHANNELS.forEach(channelId => {
    const group = getChannelGroup(channelId);
    console.log(`Канал ${channelId} → Группа: ${group}`);
});

console.log('\n--- ГРУППА 2 ---');
SOURCE_CHANNELS_2.forEach(channelId => {
    const group = getChannelGroup(channelId);
    console.log(`Канал ${channelId} → Группа: ${group}`);
});

console.log('\n--- ГРУППА 3 ---');
SOURCE_CHANNELS_3.forEach(channelId => {
    const group = getChannelGroup(channelId);
    console.log(`Канал ${channelId} → Группа: ${group}`);
});

// Проверяем типы данных
console.log('\n🔍 ПРОВЕРКА ТИПОВ ДАННЫХ:');
console.log('SOURCE_CHANNELS тип:', typeof SOURCE_CHANNELS, 'isArray:', Array.isArray(SOURCE_CHANNELS));
console.log('SOURCE_CHANNELS_2 тип:', typeof SOURCE_CHANNELS_2, 'isArray:', Array.isArray(SOURCE_CHANNELS_2));
console.log('SOURCE_CHANNELS_3 тип:', typeof SOURCE_CHANNELS_3, 'isArray:', Array.isArray(SOURCE_CHANNELS_3));

// Проверяем содержимое массивов
console.log('\n📋 СОДЕРЖИМОЕ МАССИВОВ:');
console.log('SOURCE_CHANNELS:', JSON.stringify(SOURCE_CHANNELS, null, 2));
console.log('SOURCE_CHANNELS_2:', JSON.stringify(SOURCE_CHANNELS_2, null, 2));
console.log('SOURCE_CHANNELS_3:', JSON.stringify(SOURCE_CHANNELS_3, null, 2));
