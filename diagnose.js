const config = require('./config.js');

console.log('🔍 ДИАГНОСТИКА КОНФИГУРАЦИИ ГРУПП КАНАЛОВ\n');

// Загружаем все переменные
const SOURCE_CHANNELS = config.SOURCE_CHANNELS;
const NEWS_CHANNEL_ID = config.NEWS_CHANNEL_ID;
const TEST_CHANNEL_ID = config.TEST_CHANNEL_ID;

const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2;
const NEWS_CHANNEL_ID_2 = config.NEWS_CHANNEL_ID_2;
const TEST_CHANNEL_ID_2 = config.TEST_CHANNEL_ID_2;

const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3;
const NEWS_CHANNEL_ID_3 = config.NEWS_CHANNEL_ID_3;
const TEST_CHANNEL_ID_3 = config.TEST_CHANNEL_ID_3;

const ALL_SOURCE_CHANNELS = [
    ...(SOURCE_CHANNELS || []),
    ...(SOURCE_CHANNELS_2 || []),
    ...(SOURCE_CHANNELS_3 || [])
];

console.log('📋 ГРУППА 1 (Старые каналы):');
console.log(`   Источники (${SOURCE_CHANNELS?.length || 0}):`, SOURCE_CHANNELS);
console.log(`   Новости: ${NEWS_CHANNEL_ID}`);
console.log(`   Тест: ${TEST_CHANNEL_ID}`);
console.log(`   Статус: ${NEWS_CHANNEL_ID && TEST_CHANNEL_ID && SOURCE_CHANNELS?.length ? '✅ ГОТОВ' : '❌ НЕ ГОТОВ'}\n`);

console.log('📋 ГРУППА 2 (Новые каналы):');
console.log(`   Источники (${SOURCE_CHANNELS_2?.length || 0}):`, SOURCE_CHANNELS_2);
console.log(`   Новости: ${NEWS_CHANNEL_ID_2}`);
console.log(`   Тест: ${TEST_CHANNEL_ID_2}`);
console.log(`   Статус: ${NEWS_CHANNEL_ID_2 && TEST_CHANNEL_ID_2 && SOURCE_CHANNELS_2?.length ? '✅ ГОТОВ' : '❌ НЕ ГОТОВ'}\n`);

console.log('📋 ГРУППА 3 (Еще новые каналы):');
console.log(`   Источники (${SOURCE_CHANNELS_3?.length || 0}):`, SOURCE_CHANNELS_3);
console.log(`   Новости: ${NEWS_CHANNEL_ID_3}`);
console.log(`   Тест: ${TEST_CHANNEL_ID_3}`);
console.log(`   Статус: ${NEWS_CHANNEL_ID_3 && TEST_CHANNEL_ID_3 && SOURCE_CHANNELS_3?.length ? '✅ ГОТОВ' : '❌ НЕ ГОТОВ'}\n`);

console.log(`📊 ОБЩАЯ СТАТИСТИКА:`);
console.log(`   Всего каналов-источников: ${ALL_SOURCE_CHANNELS.length}`);
console.log(`   Активных групп: ${[
    NEWS_CHANNEL_ID && TEST_CHANNEL_ID && SOURCE_CHANNELS?.length,
    NEWS_CHANNEL_ID_2 && TEST_CHANNEL_ID_2 && SOURCE_CHANNELS_2?.length,
    NEWS_CHANNEL_ID_3 && TEST_CHANNEL_ID_3 && SOURCE_CHANNELS_3?.length
].filter(Boolean).length}/3\n`);

// Функции для тестирования
function getChannelGroup(chatId) {
    if (SOURCE_CHANNELS.includes(chatId)) {
        return 'GROUP_1';
    } else if (SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(chatId)) {
        return 'GROUP_2';
    } else if (SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(chatId)) {
        return 'GROUP_3';
    }
    return null;
}

function getTargetChannel(chatId, type = 'NEWS') {
    const group = getChannelGroup(chatId);
    if (!group) {
        return NEWS_CHANNEL_ID; // Fallback на группу 1
    }
    
    switch (group) {
        case 'GROUP_1':
            return type === 'NEWS' ? NEWS_CHANNEL_ID : TEST_CHANNEL_ID;
        case 'GROUP_2':
            if (!NEWS_CHANNEL_ID_2 || !TEST_CHANNEL_ID_2) {
                return NEWS_CHANNEL_ID; // Fallback на группу 1
            }
            return type === 'NEWS' ? NEWS_CHANNEL_ID_2 : TEST_CHANNEL_ID_2;
        case 'GROUP_3':
            if (!NEWS_CHANNEL_ID_3 || !TEST_CHANNEL_ID_3) {
                return NEWS_CHANNEL_ID; // Fallback на группу 1
            }
            return type === 'NEWS' ? NEWS_CHANNEL_ID_3 : TEST_CHANNEL_ID_3;
        default:
            return NEWS_CHANNEL_ID;
    }
}

console.log('🧪 ТЕСТИРОВАНИЕ МАРШРУТИЗАЦИИ:');
ALL_SOURCE_CHANNELS.forEach((channelId, index) => {
    const group = getChannelGroup(channelId);
    const newsTarget = getTargetChannel(channelId, 'NEWS');
    const testTarget = getTargetChannel(channelId, 'TEST');
    
    console.log(`   ${index + 1}. Канал ${channelId}:`);
    console.log(`      Группа: ${group}`);
    console.log(`      Новости → ${newsTarget}`);
    console.log(`      Тест → ${testTarget}`);
    console.log(`      Статус: ${group ? '✅' : '❌'}\n`);
});

// Проверяем, есть ли проблемы с fallback
console.log('⚠️ АНАЛИЗ ПРОБЛЕМ:');
let problems = [];

if (!NEWS_CHANNEL_ID_2 || !TEST_CHANNEL_ID_2) {
    problems.push('Группа 2: отсутствуют целевые каналы');
}

if (!NEWS_CHANNEL_ID_3 || !TEST_CHANNEL_ID_3) {
    problems.push('Группа 3: отсутствуют целевые каналы');
}

// Проверяем fallback
SOURCE_CHANNELS_2?.forEach(channelId => {
    const target = getTargetChannel(channelId, 'NEWS');
    if (target === NEWS_CHANNEL_ID) {
        problems.push(`Канал ${channelId} (Группа 2) использует fallback на Группу 1`);
    }
});

SOURCE_CHANNELS_3?.forEach(channelId => {
    const target = getTargetChannel(channelId, 'NEWS');
    if (target === NEWS_CHANNEL_ID) {
        problems.push(`Канал ${channelId} (Группа 3) использует fallback на Группу 1`);
    }
});

if (problems.length === 0) {
    console.log('   ✅ Проблем не найдено!');
} else {
    console.log('   ❌ Найдены проблемы:');
    problems.forEach(problem => {
        console.log(`      • ${problem}`);
    });
}

console.log('\n💡 РЕКОМЕНДАЦИИ:');
if (problems.length > 0) {
    console.log('   1. Проверьте config.js на наличие всех необходимых переменных');
    console.log('   2. Убедитесь, что все целевые каналы настроены правильно');
    console.log('   3. Перезапустите бота после исправления конфигурации');
} else {
    console.log('   ✅ Конфигурация выглядит корректной');
    console.log('   💡 Если проблемы продолжаются, проверьте права доступа бота к каналам');
}

