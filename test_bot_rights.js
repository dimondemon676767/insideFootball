const { Telegraf } = require('telegraf');
const config = require('./config');

const bot = new Telegraf(config.BOT_TOKEN);

async function testBotRights() {
    console.log('🔍 ТЕСТ ПРАВ БОТА В КАНАЛАХ');
    console.log('==============================');
    
    try {
        // Получаем информацию о боте
        const botInfo = await bot.telegram.getMe();
        console.log(`🤖 Бот: @${botInfo.username} (${botInfo.first_name})`);
        console.log(`🆔 ID бота: ${botInfo.id}`);
        
        // Тестируем каналы группы 1
        console.log('\n🧪 ТЕСТ ГРУППЫ 1:');
        for (const channelId of config.SOURCE_CHANNELS) {
            try {
                const chat = await bot.telegram.getChat(channelId);
                const member = await bot.telegram.getChatMember(channelId, botInfo.id);
                
                console.log(`✅ Канал ${channelId}: ${chat.title}`);
                console.log(`   Статус: ${member.status}`);
                console.log(`   Права: ${JSON.stringify(member, null, 2)}`);
            } catch (error) {
                console.log(`❌ Канал ${channelId}: ${error.message}`);
            }
        }
        
        // Тестируем каналы группы 2
        console.log('\n🧪 ТЕСТ ГРУППЫ 2:');
        for (const channelId of config.SOURCE_CHANNELS_2) {
            try {
                const chat = await bot.telegram.getChat(channelId);
                const member = await bot.telegram.getChatMember(channelId, botInfo.id);
                
                console.log(`✅ Канал ${channelId}: ${chat.title}`);
                console.log(`   Статус: ${member.status}`);
                console.log(`   Права: ${JSON.stringify(member, null, 2)}`);
            } catch (error) {
                console.log(`❌ Канал ${channelId}: ${error.message}`);
            }
        }
        
        // Тестируем каналы группы 3
        console.log('\n🧪 ТЕСТ ГРУППЫ 3:');
        for (const channelId of config.SOURCE_CHANNELS_3) {
            try {
                const chat = await bot.telegram.getChat(channelId);
                const member = await bot.telegram.getChatMember(channelId, botInfo.id);
                
                console.log(`✅ Канал ${channelId}: ${chat.title}`);
                console.log(`   Статус: ${member.status}`);
                console.log(`   Права: ${JSON.stringify(member, null, 2)}`);
            } catch (error) {
                console.log(`❌ Канал ${channelId}: ${error.message}`);
            }
        }
        
    } catch (error) {
        console.error('❌ Ошибка:', error.message);
    } finally {
        process.exit(0);
    }
}

testBotRights();
