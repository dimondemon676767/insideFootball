const axios = require('axios');

// Тест Google Translate как основного переводчика
async function testGoogleTranslate() {
    const testText = "🚨⚽️ | NEW: Crystal Palace have won their first-ever major European game after a 1-0 win over Fredri...";
    
    console.log('🧪 Тестирование Google Translate как основного переводчика');
    console.log('📝 Тестовый текст:', testText);
    
    try {
        // Пробуем Google Translate
        console.log('🌐 Отправляем запрос к Google Translate...');
        
        const response = await axios.get('https://translate.googleapis.com/translate_a/single', {
            params: {
                client: 'gtx',
                sl: 'auto',
                tl: 'ru',
                dt: 't',
                q: testText
            },
            timeout: 8000
        });
        
        console.log('📥 Получен ответ от Google Translate');
        
        if (response.data && response.data[0]) {
            // Собираем полный перевод
            let fullTranslation = '';
            for (let i = 0; i < response.data[0].length; i++) {
                const part = response.data[0][i];
                if (part && part[0]) {
                    fullTranslation += part[0];
                }
            }
            
            console.log('✅ Google Translate успешно перевел текст:');
            console.log('📝 Оригинал:', testText);
            console.log('🌐 Перевод:', fullTranslation);
            
            if (fullTranslation !== testText) {
                console.log('✅ Перевод работает корректно!');
            } else {
                console.log('⚠️ Перевод не изменил текст');
            }
        } else {
            console.log('❌ Google Translate вернул неверную структуру данных');
        }
        
    } catch (error) {
        console.error('❌ Ошибка Google Translate:', error.message);
        
        // Пробуем альтернативный URL
        try {
            console.log('🔄 Пробуем альтернативный URL Google Translate...');
            
            const response2 = await axios.get('https://clients5.google.com/translate_a/t', {
                params: {
                    client: 'gtx',
                    sl: 'auto',
                    tl: 'ru',
                    dt: 't',
                    q: testText
                },
                timeout: 8000
            });
            
            console.log('📥 Получен ответ от альтернативного Google Translate');
            
            if (response2.data && response2.data[0]) {
                let fullTranslation = '';
                for (let i = 0; i < response2.data[0].length; i++) {
                    const part = response2.data[0][i];
                    if (part && part[0]) {
                        fullTranslation += part[0];
                    }
                }
                
                console.log('✅ Альтернативный Google Translate успешно перевел текст:');
                console.log('📝 Оригинал:', testText);
                console.log('🌐 Перевод:', fullTranslation);
            }
            
        } catch (error2) {
            console.error('❌ Ошибка альтернативного Google Translate:', error2.message);
        }
    }
}

// Запускаем тест
testGoogleTranslate();
