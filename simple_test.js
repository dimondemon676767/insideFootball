const config = require('./config');

console.log('=== ТЕСТ ГРУПП ===');

const SOURCE_CHANNELS = config.SOURCE_CHANNELS;
const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2;
const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3;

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

console.log('Группа 1:', SOURCE_CHANNELS.map(id => getChannelGroup(id)));
console.log('Группа 2:', SOURCE_CHANNELS_2.map(id => getChannelGroup(id)));
console.log('Группа 3:', SOURCE_CHANNELS_3.map(id => getChannelGroup(id)));

console.log('Все работает!');
