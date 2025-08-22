const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { NewMessage } = require('telegram/events');
const config = require('./config');

async function testEventListener() {
    console.log('🔍 ТЕСТ ПОЛУЧЕНИЯ СОБЫТИЙ');
    console.log('==========================');
    
    const apiId = config.API_ID;
    const apiHash = config.API_HASH;
    const phoneNumber = config.PHONE_NUMBER;
    
    // Загружаем конфигурацию
    const SOURCE_CHANNELS = config.SOURCE_CHANNELS;
    const SOURCE_CHANNELS_2 = config.SOURCE_CHANNELS_2;
    const SOURCE_CHANNELS_3 = config.SOURCE_CHANNELS_3;
    
    // Объединенные каналы (как в Bot.js)
    const ALL_SOURCE_CHANNELS = [
        ...(Array.isArray(SOURCE_CHANNELS) ? SOURCE_CHANNELS : []),
        ...(Array.isArray(SOURCE_CHANNELS_2) ? SOURCE_CHANNELS_2 : []),
        ...(Array.isArray(SOURCE_CHANNELS_3) ? SOURCE_CHANNELS_3 : [])
    ];
    
    console.log('📋 КОНФИГУРАЦИЯ:');
    console.log('SOURCE_CHANNELS:', SOURCE_CHANNELS);
    console.log('SOURCE_CHANNELS_2:', SOURCE_CHANNELS_2);
    console.log('SOURCE_CHANNELS_3:', SOURCE_CHANNELS_3);
    console.log('ALL_SOURCE_CHANNELS:', ALL_SOURCE_CHANNELS);
    
    // Создаем клиент
    const stringSession = new StringSession('');
    const client = new TelegramClient(stringSession, apiId, apiHash, { 
        connectionRetries: 5,
        useWSS: false
    });
    
    try {
        console.log('⏳ Подключение к Telegram...');
        await client.start({
            phoneNumber: async () => phoneNumber,
            phoneCode: async () => await require('input').text('📨 Введите код из Telegram: '),
            onError: (err) => console.log('❌ Ошибка:', err),
        });
        
        console.log('✅ Подключение успешно!');
        
        // Функция определения группы (копия из Bot.js)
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
        
        function getGroupName(group) {
            switch (group) {
                case 'GROUP_1': return 'Старые каналы';
                case 'GROUP_2': return 'Новые каналы';
                case 'GROUP_3': return 'Еще новые каналы';
                default: return 'Неизвестная группа';
            }
        }
        
        // Добавляем обработчик событий
        console.log('🎯 Добавляю обработчик событий...');
        
        client.addEventHandler(async (event) => {
            const msg = event.message;
            const chatId = msg.chatId;
            const numericChatId = Number(chatId);
            
            console.log(`\n🔍 СОБЫТИЕ ПОЛУЧЕНО:`);
            console.log(`   chatId: ${chatId} (numeric: ${numericChatId})`);
            console.log(`   messageId: ${msg.id}`);
            console.log(`   groupedId: ${msg.groupedId || 'нет'}`);
            
            // Определяем группу
            const group = getChannelGroup(numericChatId);
            if (group) {
                console.log(`   ✅ ГРУППА: ${group} (${getGroupName(group)})`);
            } else {
                console.log(`   ❌ ГРУППА: НЕ ОПРЕДЕЛЕНА`);
            }
            
            // Проверяем, в какой группе канал
            console.log(`   📊 Проверка канала ${numericChatId}:`);
            console.log(`      В ГРУППЕ 1: ${SOURCE_CHANNELS.includes(numericChatId)}`);
            console.log(`      В ГРУППЕ 2: ${SOURCE_CHANNELS_2 && SOURCE_CHANNELS_2.includes(numericChatId)}`);
            console.log(`      В ГРУППЕ 3: ${SOURCE_CHANNELS_3 && SOURCE_CHANNELS_3.includes(numericChatId)}`);
            
        }, new NewMessage({ chats: ALL_SOURCE_CHANNELS.map(id => BigInt(id)) }));
        
        console.log('✅ Обработчик событий добавлен!');
        console.log('🎯 Слушаем каналы:', ALL_SOURCE_CHANNELS);
        console.log('📡 Ожидаем сообщения...');
        console.log('💡 Отправьте сообщение в любой канал-источник для тестирования');
        console.log('⏰ Ожидание 60 секунд...');
        
        // Ждем 60 секунд для тестирования
        await new Promise(resolve => setTimeout(resolve, 60000));
        
    } catch (error) {
        console.error('❌ Критическая ошибка:', error.message);
    } finally {
        await client.disconnect();
        console.log('🔌 Клиент отключен');
    }
}

testEventListener();
