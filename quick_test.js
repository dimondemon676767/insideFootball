const config = require('./config.js');

console.log('🚀 БЫСТРЫЙ ТЕСТ ГРУПП КАНАЛОВ\n');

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

console.log('📋 КОНФИГУРАЦИЯ:');
console.log(`   Группа 1: ${SOURCE_CHANNELS.length} каналов → ${NEWS_CHANNEL_ID} / ${TEST_CHANNEL_ID}`);
console.log(`   Группа 2: ${SOURCE_CHANNELS_2?.length || 0} каналов → ${NEWS_CHANNEL_ID_2} / ${TEST_CHANNEL_ID_2}`);
console.log(`   Группа 3: ${SOURCE_CHANNELS_3?.length || 0} каналов → ${NEWS_CHANNEL_ID_3} / ${TEST_CHANNEL_ID_3}\n`);

console.log('🧪 ТЕСТИРОВАНИЕ:');
console.log('   Отправьте сообщение в ЛЮБОЙ канал-источник:');
console.log(`   Группа 1: ${SOURCE_CHANNELS.join(', ')}`);
console.log(`   Группа 2: ${SOURCE_CHANNELS_2?.join(', ') || 'НЕ НАСТРОЕНА'}`);
console.log(`   Группа 3: ${SOURCE_CHANNELS_3?.join(', ') || 'НЕ НАСТРОЕНА'}\n`);

console.log('🚫 НЕ отправляйте в целевые каналы:');
console.log(`   ${NEWS_CHANNEL_ID}, ${NEWS_CHANNEL_ID_2}, ${NEWS_CHANNEL_ID_3}`);
console.log(`   ${TEST_CHANNEL_ID}, ${TEST_CHANNEL_ID_2}, ${TEST_CHANNEL_ID_3}\n`);

console.log('💡 ПРОБЛЕМА:');
console.log('   Бот получает сообщения из целевых каналов вместо каналов-источников!');
console.log('   Нужно исправить логику в Bot.js\n');

console.log('🔧 РЕШЕНИЕ:');
console.log('   1. Бот должен слушать SOURCE_CHANNELS (каналы-источники)');
console.log('   2. Пересылать в NEWS_CHANNEL_ID (целевые каналы)');
console.log('   3. Сейчас логика перевернута\n');

console.log('📱 КОМАНДЫ БОТА:');
console.log('   /test_sources - показать все каналы-источники');
console.log('   /test_group3 - тест группы 3');
console.log('   /restart_handlers - перезапуск обработчиков');

