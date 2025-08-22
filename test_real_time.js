// Тест логики определения групп в реальном времени
const config = require('./config');

console.log('🔍 ТЕСТ ЛОГИКИ В РЕАЛЬНОМ ВРЕМЕНИ');
console.log('====================================');

// Загружаем конфигурацию
const SOURCE_CHANNELS = config.SOURCE_CHANNELS;
const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2;
const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3;

const NEWS_CHANNEL_ID = config.NEWS_CHANNEL_ID;
const TEST_CHANNEL_ID = config.TEST_CHANNEL_ID;
const NEWS_CHANNEL_ID_2 = config.NEWS_CHANNEL_ID_2;
const TEST_CHANNEL_ID_2 = config.TEST_CHANNEL_ID_2;
const NEWS_CHANNEL_ID_3 = config.NEWS_CHANNEL_ID_3;
const TEST_CHANNEL_ID_3 = config.TEST_CHANNEL_ID_3;

// Объединенные каналы (как в Bot.js)
const ALL_SOURCE_CHANNELS = [
    ...(Array.isArray(SOURCE_CHANNELS) ? SOURCE_CHANNELS : []),
    ...(Array.isArray(SOURCE_CHANNELS_2) ? SOURCE_CHANNELS_2 : []),
    ...(Array.isArray(SOURCE_CHANNELS_3) ? SOURCE_CHANNELS_3 : [])
];

console.log('\n📋 КОНФИГУРАЦИЯ:');
console.log('SOURCE_CHANNELS:', SOURCE_CHANNELS);
console.log('SOURCE_CHANNELS_2:', SOURCE_CHANNELS_2);
console.log('SOURCE_CHANNELS_3:', SOURCE_CHANNELS_3);
console.log('ALL_SOURCE_CHANNELS:', ALL_SOURCE_CHANNELS);

// Функции из Bot.js
function getChannelGroup(chatId) {
    const numericChatId = Number(chatId);
    
    if (SOURCE_CHANNELS.includes(numericChatId)) {
        return 'GROUP_1';
    } else if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(numericChatId)) {
        return 'GROUP_2';
    } else if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(numericChatId)) {
        return 'GROUP_3';
    }
    
    return null;
}

function getTargetChannel(chatId, type = 'NEWS') {
    const group = getChannelGroup(chatId);
    if (!group) {
        console.log(`   ⚠️ Группа не определена, fallback на NEWS_CHANNEL_ID: ${NEWS_CHANNEL_ID}`);
        return NEWS_CHANNEL_ID;
    }
    
    let targetChannel;
    switch (group) {
        case 'GROUP_1':
            targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID : TEST_CHANNEL_ID;
            break;
        case 'GROUP_2':
            if (!NEWS_CHANNEL_ID_2 || !TEST_CHANNEL_ID_2) {
                console.log(`   ⚠️ ГРУППА 2 не настроена: NEWS_CHANNEL_ID_2=${NEWS_CHANNEL_ID_2}, TEST_CHANNEL_ID_2=${TEST_CHANNEL_ID_2}`);
                targetChannel = NEWS_CHANNEL_ID;
            } else {
                targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID_2 : TEST_CHANNEL_ID_2;
            }
            break;
        case 'GROUP_3':
            if (!NEWS_CHANNEL_ID_3 || !TEST_CHANNEL_ID_3) {
                console.log(`   ⚠️ ГРУППА 3 не настроена: NEWS_CHANNEL_ID_3=${NEWS_CHANNEL_ID_3}, TEST_CHANNEL_ID_3=${TEST_CHANNEL_ID_3}`);
                targetChannel = NEWS_CHANNEL_ID;
            } else {
                targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID_3 : TEST_CHANNEL_ID_3;
            }
            break;
        default:
            targetChannel = NEWS_CHANNEL_ID;
            break;
    }
    
    return targetChannel;
}

function getGroupName(group) {
    switch (group) {
        case 'GROUP_1': return 'Старые каналы';
        case 'GROUP_2': return 'Новые каналы';
        case 'GROUP_3': return 'Еще новые каналы';
        default: return 'Неизвестная группа';
    }
}

// Симуляция обработки сообщения
function simulateMessageProcessing(chatId) {
    console.log(`\n🔍 СИМУЛЯЦИЯ ОБРАБОТКИ СООБЩЕНИЯ ИЗ КАНАЛА ${chatId}`);
    console.log('================================================');
    
    const numericChatId = Number(chatId);
    
    // Проверяем, что это канал-источник
    if (!ALL_SOURCE_CHANNELS.includes(numericChatId)) {
        console.log(`❌ КАНАЛ ${chatId} НЕ НАЙДЕН В ALL_SOURCE_CHANNELS`);
        return;
    }
    
    console.log(`✅ КАНАЛ ${chatId} НАЙДЕН В ALL_SOURCE_CHANNELS`);
    
    // Определяем группу
    const group = getChannelGroup(numericChatId);
    if (!group) {
        console.log(`❌ ГРУППА НЕ ОПРЕДЕЛЕНА ДЛЯ КАНАЛА ${chatId}`);
        return;
    }
    
    console.log(`✅ ГРУППА ОПРЕДЕЛЕНА: ${group} (${getGroupName(group)})`);
    
    // Получаем целевые каналы
    const newsTarget = getTargetChannel(numericChatId, 'NEWS');
    const testTarget = getTargetChannel(numericChatId, 'TEST');
    
    console.log(`🎯 ЦЕЛЕВЫЕ КАНАЛЫ:`);
    console.log(`   NEWS: ${newsTarget}`);
    console.log(`   TEST: ${testTarget}`);
    
    return { group, newsTarget, testTarget };
}

// Тестируем все каналы
console.log('\n🧪 ТЕСТИРОВАНИЕ ВСЕХ КАНАЛОВ:');

console.log('\n--- ГРУППА 1 ---');
SOURCE_CHANNELS.forEach(channelId => {
    simulateMessageProcessing(channelId);
});

console.log('\n--- ГРУППА 2 ---');
SOURCE_CHANNELS_2.forEach(channelId => {
    simulateMessageProcessing(channelId);
});

console.log('\n--- ГРУППА 3 ---');
SOURCE_CHANNELS_3.forEach(channelId => {
    simulateMessageProcessing(channelId);
});

// Проверяем, что все каналы в ALL_SOURCE_CHANNELS
console.log('\n🔍 ПРОВЕРКА ALL_SOURCE_CHANNELS:');
ALL_SOURCE_CHANNELS.forEach(channelId => {
    const group = getChannelGroup(channelId);
    console.log(`Канал ${channelId} → Группа: ${group || 'НЕИЗВЕСТНА'}`);
});
