const { TelegramClient } = require('telegram');
const { StringSession } = require('telegram/sessions');
const config = require('./config');

async function testChannelAccess() {
    console.log('🔍 ТЕСТ ДОСТУПА К КАНАЛАМ');
    console.log('============================');
    
    const apiId = config.API_ID;
    const apiHash = config.API_HASH;
    const phoneNumber = config.PHONE_NUMBER;
    
    console.log('API_ID:', apiId);
    console.log('API_HASH:', apiHash);
    console.log('PHONE:', phoneNumber);
    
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
        
        // Тестируем доступ к каналам группы 1
        console.log('\n🧪 ТЕСТ ГРУППЫ 1:');
        for (const channelId of config.SOURCE_CHANNELS) {
            try {
                const entity = await client.getEntity(channelId);
                console.log(`✅ Канал ${channelId}: ${entity.title || entity.firstName || 'Название недоступно'}`);
            } catch (error) {
                console.log(`❌ Канал ${channelId}: ${error.message}`);
            }
        }
        
        // Тестируем доступ к каналам группы 2
        console.log('\n🧪 ТЕСТ ГРУППЫ 2:');
        for (const channelId of config.SOURCE_CHANNELS_2) {
            try {
                const entity = await client.getEntity(channelId);
                console.log(`✅ Канал ${channelId}: ${entity.title || entity.firstName || 'Название недоступно'}`);
            } catch (error) {
                console.log(`❌ Канал ${channelId}: ${error.message}`);
            }
        }
        
        // Тестируем доступ к каналам группы 3
        console.log('\n🧪 ТЕСТ ГРУППЫ 3:');
        for (const channelId of config.SOURCE_CHANNELS_3) {
            try {
                const entity = await client.getEntity(channelId);
                console.log(`✅ Канал ${channelId}: ${entity.title || entity.firstName || 'Название недоступно'}`);
            } catch (error) {
                console.log(`❌ Канал ${channelId}: ${error.message}`);
            }
        }
        
        // Тестируем доступ к целевым каналам
        console.log('\n🧪 ТЕСТ ЦЕЛЕВЫХ КАНАЛОВ:');
        const targetChannels = [
            config.NEWS_CHANNEL_ID,
            config.TEST_CHANNEL_ID,
            config.NEWS_CHANNEL_ID_2,
            config.TEST_CHANNEL_ID_2,
            config.NEWS_CHANNEL_ID_3,
            config.TEST_CHANNEL_ID_3
        ];
        
        for (const channelId of targetChannels) {
            try {
                const entity = await client.getEntity(channelId);
                console.log(`✅ Целевой канал ${channelId}: ${entity.title || entity.firstName || 'Название недоступно'}`);
            } catch (error) {
                console.log(`❌ Целевой канал ${channelId}: ${error.message}`);
            }
        }
        
    } catch (error) {
        console.error('❌ Критическая ошибка:', error.message);
    } finally {
        await client.disconnect();
        console.log('🔌 Клиент отключен');
    }
}

testChannelAccess();
