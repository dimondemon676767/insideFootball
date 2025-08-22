const config = require('./config.js');

console.log('🧪 ТЕСТИРОВАНИЕ ГРУПП КАНАЛОВ\n');

// Загружаем конфигурацию
const SOURCE_CHANNELS = config.SOURCE_CHANNELS;
const NEWS_CHANNEL_ID = config.NEWS_CHANNEL_ID;
const TEST_CHANNEL_ID = config.TEST_CHANNEL_ID;

const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2;
const NEWS_CHANNEL_ID_2 = config.NEWS_CHANNEL_ID_2;
const TEST_CHANNEL_ID_2 = config.TEST_CHANNEL_ID_2;

const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3;
const NEWS_CHANNEL_ID_3 = config.NEWS_CHANNEL_ID_3;
const TEST_CHANNEL_ID_3 = config.TEST_CHANNEL_ID_3;

// Функции для тестирования
function getChannelGroup(chatId) {
    console.log(`🔍 Определяю группу для канала: ${chatId}`);
    
    if (SOURCE_CHANNELS.includes(chatId)) {
        console.log(`   ✅ Канал ${chatId} найден в ГРУППЕ 1 (Старые каналы)`);
        return 'GROUP_1';
    } else if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(chatId)) {
        console.log(`   ✅ Канал ${chatId} найден в ГРУППЕ 2 (Новые каналы)`);
        return 'GROUP_2';
    } else if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(chatId)) {
        console.log(`   ✅ Канал ${chatId} найден в ГРУППЕ 3 (Еще новые каналы)`);
        return 'GROUP_3';
    }
    
    console.log(`   ❌ Канал ${chatId} НЕ найден ни в одной группе`);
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
            console.log(`   🎯 ГРУППА 1: ${type === 'NEWS' ? 'новости' : 'тест'} → ${targetChannel}`);
            break;
        case 'GROUP_2':
            if (!NEWS_CHANNEL_ID_2 || !TEST_CHANNEL_ID_2) {
                console.log(`   ⚠️ ГРУППА 2 не настроена: NEWS_CHANNEL_ID_2=${NEWS_CHANNEL_ID_2}, TEST_CHANNEL_ID_2=${TEST_CHANNEL_ID_2}`);
                targetChannel = NEWS_CHANNEL_ID; // Fallback на группу 1
            } else {
                targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID_2 : TEST_CHANNEL_ID_2;
                console.log(`   🎯 ГРУППА 2: ${type === 'NEWS' ? 'новости' : 'тест'} → ${targetChannel}`);
            }
            break;
        case 'GROUP_3':
            if (!NEWS_CHANNEL_ID_3 || !TEST_CHANNEL_ID_3) {
                console.log(`   ⚠️ ГРУППА 3 не настроена: NEWS_CHANNEL_ID_3=${NEWS_CHANNEL_ID_3}, TEST_CHANNEL_ID_3=${TEST_CHANNEL_ID_3}`);
                targetChannel = NEWS_CHANNEL_ID; // Fallback на группу 1
            } else {
                targetChannel = type === 'NEWS' ? NEWS_CHANNEL_ID_3 : TEST_CHANNEL_ID_3;
                console.log(`   🎯 ГРУППА 3: ${type === 'NEWS' ? 'новости' : 'тест'} → ${targetChannel}`);
            }
            break;
        default:
            targetChannel = NEWS_CHANNEL_ID;
            break;
    }
    
    console.log(`   🎯 Целевой канал для ${group} (${type}): ${targetChannel}`);
    return targetChannel;
}

// Тестируем проблемный канал
console.log('🧪 ТЕСТ 1: Канал -1002998771257 (NEWS_CHANNEL_ID_3)');
console.log('=' * 50);
getTargetChannel(-1002998771257, 'NEWS');
getTargetChannel(-1002998771257, 'TEST');

console.log('\n🧪 ТЕСТ 2: Каналы-источники группы 3');
console.log('=' * 50);
SOURCE_CHANNELS_3.forEach((channelId, index) => {
    console.log(`\n📥 Канал-источник ${index + 1}: ${channelId}`);
    getTargetChannel(channelId, 'NEWS');
    getTargetChannel(channelId, 'TEST');
});

console.log('\n🧪 ТЕСТ 3: Все группы');
console.log('=' * 50);
console.log('ГРУППА 1:');
SOURCE_CHANNELS.forEach(channelId => {
    console.log(`   ${channelId} → NEWS: ${getTargetChannel(channelId, 'NEWS')}, TEST: ${getTargetChannel(channelId, 'TEST')}`);
});

console.log('\nГРУППА 2:');
SOURCE_CHANNELS_2.forEach(channelId => {
    console.log(`   ${channelId} → NEWS: ${getTargetChannel(channelId, 'NEWS')}, TEST: ${getTargetChannel(channelId, 'TEST')}`);
});

console.log('\nГРУППА 3:');
SOURCE_CHANNELS_3.forEach(channelId => {
    console.log(`   ${channelId} → NEWS: ${getTargetChannel(channelId, 'NEWS')}, TEST: ${getTargetChannel(channelId, 'TEST')}`);
});

console.log('\n📊 СТАТИСТИКА:');
console.log(`   Группа 1: ${SOURCE_CHANNELS.length} каналов → ${NEWS_CHANNEL_ID} / ${TEST_CHANNEL_ID}`);
console.log(`   Группа 2: ${SOURCE_CHANNELS_2.length} каналов → ${NEWS_CHANNEL_ID_2} / ${TEST_CHANNEL_ID_2}`);
console.log(`   Группа 3: ${SOURCE_CHANNELS_3.length} каналов → ${NEWS_CHANNEL_ID_3} / ${TEST_CHANNEL_ID_3}`);

