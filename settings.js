// Файл настроек для пользователя
// Измените значения по своему усмотрению
// 
// ⚠️ ПЕРЕФОРМУЛИРОВКА ОТКЛЮЧЕНА - бот будет только переводить текст, не изменяя его структуру

module.exports = {
    // === ОСНОВНЫЕ НАСТРОЙКИ ===
    
    // Включить/отключить изменение текста
    ENABLE_TEXT_MODIFICATION: true,
    
    // Включить/отключить обработку ссылок (делает их обычным текстом)
    ENABLE_LINK_PROCESSING: true,
    
    // Полностью удалять Telegram ссылки (включая код приглашения)
    REMOVE_TELEGRAM_LINKS_COMPLETELY: true,
    
    // Включить/отключить перевод иностранных слов
    ENABLE_TRANSLATION: true,
    
    // Принудительная проверка английских слов (даже если слово русское)
    FORCE_ENGLISH_WORD_CHECK: true,
    
    // Использовать Google Translate как основной переводчик (первый приоритет)
    USE_GOOGLE_TRANSLATE_FALLBACK: true,
    
    // Google Translate как основной переводчик (вместо AI)
    GOOGLE_TRANSLATE_AS_PRIMARY: true,
    
    // === НАСТРОЙКИ GOOGLE TRANSLATE (ОПТИМИЗИРОВАНО ДЛЯ СКОРОСТИ) ===
    
    // Количество попыток для Google Translate
    GOOGLE_TRANSLATE_ATTEMPTS: 2, // Уменьшено с 3 до 2
    
    // Timeout для Google Translate (в миллисекундах) - УМЕНЬШЕНО
    GOOGLE_TRANSLATE_TIMEOUT: 5000, // Уменьшено с 10000 до 5000
    
    // Задержка между попытками Google Translate (в миллисекундах) - УМЕНЬШЕНО
    GOOGLE_TRANSLATE_RETRY_DELAY: 300, // Уменьшено с 1000 до 300
    
    // Использовать улучшенные заголовки для Google Translate
    GOOGLE_TRANSLATE_USE_HEADERS: true,
    
    // Минимальное качество перевода для принятия (1-10)
    GOOGLE_TRANSLATE_MIN_QUALITY: 1, // Уменьшено с 2 до 1 для ускорения
    
    // === НАСТРОЙКИ БЫСТРОГО AI ПЕРЕВОДА (ОПТИМИЗИРОВАНО) ===
    
    // Использовать AI как основной переводчик
    AI_AS_PRIMARY_TRANSLATOR: false, // Отключено для ускорения - используем только Google Translate
    
    // Максимальное время ожидания AI перевода (в миллисекундах) - УМЕНЬШЕНО
    AI_TRANSLATION_TIMEOUT: 3000, // Уменьшено с 5000 до 3000
    
    // Оптимизация для скорости AI перевода
    AI_OPTIMIZE_FOR_SPEED: true,
    
    // Минимальная температура для AI перевода (0.0-1.0)
    AI_TRANSLATION_TEMPERATURE: 0.0, // Уменьшено с 0.1 до 0.0 для детерминированности
    
    // Максимальное количество токенов для AI перевода - УМЕНЬШЕНО
    AI_MAX_TOKENS: 1000, // Уменьшено с 2000 до 1000
    
    // Автоматическое переключение токенов при ошибках AI
    AI_AUTO_SWITCH_TOKENS: true,
    
    // === ОСНОВНЫЕ НАСТРОЙКИ ===
    
    // Максимальное количество слов для перевода (рекомендуется 3-10)
    MAX_WORDS_TO_TRANSLATE: 3, // Уменьшено с 5 до 3 для ускорения
    
    // Скрыть имя отправителя в пересланных сообщениях
    HIDE_SENDER: true,
    
    // === НАСТРОЙКИ ИЗМЕНЕНИЯ ТЕКСТА ===
    
    // Слова для замены (можно добавить свои)
    WORD_REPLACEMENTS: {
        'новость': '📰 новость',
        'важно': '⚡ важно',
        'срочно': '🚨 срочно',
        'обновление': '🔄 обновление',
        'информация': 'ℹ️ информация',
        'новости': '📰 новости',
        'событие': '🎯 событие',
        'анонс': '📢 анонс',
        
        // === СПОРТИВНЫЕ ТЕРМИНЫ ===
        'Goal': 'Гол',
        'goal': 'гол',
        'Assist': 'Передача',
        'assist': 'передача',
        'Goal -': 'Гол -',
        'goal -': 'гол -',
        'Assist -': 'Передача -',
        'assist -': 'передача -',
        'Score': 'Счет',
        'score': 'счет',
        'Match': 'Матч',
        'match': 'матч',
        'Game': 'Игра',
        'game': 'игра',
        'Team': 'Команда',
        'team': 'команда',
        'Player': 'Игрок',
        'player': 'игрок',
        'Coach': 'Тренер',
        'coach': 'тренер',
        'League': 'Лига',
        'league': 'лига',
        'Championship': 'Чемпионат',
        'championship': 'чемпионат',
        'Final': 'Финал',
        'final': 'финал',
        'Victory': 'Победа',
        'victory': 'победа',
        'Defeat': 'Поражение',
        'defeat': 'поражение',
        'Draw': 'Ничья',
        'draw': 'ничья',
        'Win': 'Победа',
        'win': 'победа',
        'Lose': 'Поражение',
        'lose': 'поражение',
        'Tie': 'Ничья',
        'tie': 'ничья',
        
        // === НАЗВАНИЯ ФУТБОЛЬНЫХ КЛУБОВ (НЕ ПЕРЕВОДИТЬ) ===
        // Премьер-лига Англии
        'Crystal Palace': 'Crystal Palace',
        'Nottingham Forest': 'Nottingham Forest',
        'Brentford': 'Brentford',
        'Manchester United': 'Manchester United',
        'Manchester City': 'Manchester City',
        'Liverpool': 'Liverpool',
        'Chelsea': 'Chelsea',
        'Arsenal': 'Arsenal',
        'Tottenham': 'Tottenham',
        'West Ham': 'West Ham',
        'Aston Villa': 'Aston Villa',
        'Newcastle': 'Newcastle',
        'Brighton': 'Brighton',
        'Wolves': 'Wolves',
        'Fulham': 'Fulham',
        'Bournemouth': 'Bournemouth',
        'Burnley': 'Burnley',
        'Sheffield United': 'Sheffield United',
        'Luton': 'Luton',
        'Everton': 'Everton',
        
        // Испанская Ла Лига
        'Real Madrid': 'Real Madrid',
        'Barcelona': 'Barcelona',
        'Atletico Madrid': 'Atletico Madrid',
        'Sevilla': 'Sevilla',
        'Valencia': 'Valencia',
        'Villarreal': 'Villarreal',
        'Athletic Bilbao': 'Athletic Bilbao',
        'Real Sociedad': 'Real Sociedad',
        'Real Betis': 'Real Betis',
        'Girona': 'Girona',
        'Las Palmas': 'Las Palmas',
        'Rayo Vallecano': 'Rayo Vallecano',
        'Osasuna': 'Osasuna',
        'Getafe': 'Getafe',
        'Celta Vigo': 'Celta Vigo',
        'Mallorca': 'Mallorca',
        'Alaves': 'Alaves',
        'Granada': 'Granada',
        'Cadiz': 'Cadiz',
        'Almeria': 'Almeria',
        
        // Итальянская Серия А
        'Inter': 'Inter',
        'Milan': 'Milan',
        'Juventus': 'Juventus',
        'Napoli': 'Napoli',
        'Roma': 'Roma',
        'Lazio': 'Lazio',
        'Atalanta': 'Atalanta',
        'Fiorentina': 'Fiorentina',
        'Bologna': 'Bologna',
        'Torino': 'Torino',
        'Genoa': 'Genoa',
        'Monza': 'Monza',
        'Lecce': 'Lecce',
        'Sassuolo': 'Sassuolo',
        'Frosinone': 'Frosinone',
        'Cagliari': 'Cagliari',
        'Verona': 'Verona',
        'Empoli': 'Empoli',
        'Udinese': 'Udinese',
        'Salernitana': 'Salernitana',
        
        // Немецкая Бундеслига
        'Bayern Munich': 'Bayern Munich',
        'Bayer Leverkusen': 'Bayer Leverkusen',
        'Stuttgart': 'Stuttgart',
        'RB Leipzig': 'RB Leipzig',
        'Borussia Dortmund': 'Borussia Dortmund',
        'Hoffenheim': 'Hoffenheim',
        'Eintracht Frankfurt': 'Eintracht Frankfurt',
        'Heidenheim': 'Heidenheim',
        'Freiburg': 'Freiburg',
        'Wolfsburg': 'Wolfsburg',
        'Augsburg': 'Augsburg',
        'Werder Bremen': 'Werder Bremen',
        'Mainz': 'Mainz',
        'Borussia Monchengladbach': 'Borussia Monchengladbach',
        'Union Berlin': 'Union Berlin',
        'Cologne': 'Cologne',
        'Bochum': 'Bochum',
        'Darmstadt': 'Darmstadt',
        
        // Французская Лига 1
        'PSG': 'PSG',
        'Nice': 'Nice',
        'Monaco': 'Monaco',
        'Brest': 'Brest',
        'Lille': 'Lille',
        'Lens': 'Lens',
        'Reims': 'Reims',
        'Le Havre': 'Le Havre',
        'Lyon': 'Lyon',
        'Strasbourg': 'Strasbourg',
        'Nantes': 'Nantes',
        'Marseille': 'Marseille',
        'Toulouse': 'Toulouse',
        'Rennes': 'Rennes',
        'Montpellier': 'Montpellier',
        'Metz': 'Metz',
        'Clermont': 'Clermont',
        'Lorient': 'Lorient',
        
        // Российская Премьер-лига
        'Zenit': 'Zenit',
        'Krasnodar': 'Krasnodar',
        'Dynamo Moscow': 'Dynamo Moscow',
        'Lokomotiv Moscow': 'Lokomotiv Moscow',
        'CSKA Moscow': 'CSKA Moscow',
        'Spartak Moscow': 'Spartak Moscow',
        'Rubin Kazan': 'Rubin Kazan',
        'Akhmat Grozny': 'Akhmat Grozny',
        'Sochi': 'Sochi',
        'Ural': 'Ural',
        'Rostov': 'Rostov',
        'Krylia Sovetov': 'Krylia Sovetov',
        'Orenburg': 'Orenburg',
        'Fakel Voronezh': 'Fakel Voronezh',
        'Baltika': 'Baltika',
        'Pari NN': 'Pari NN',
        
        // Украинская Премьер-лига
        'Shakhtar Donetsk': 'Shakhtar Donetsk',
        'Dynamo Kyiv': 'Dynamo Kyiv',
        'Dnipro-1': 'Dnipro-1',
        'Kryvbas': 'Kryvbas',
        'Vorskla': 'Vorskla',
        'Kolos': 'Kolos',
        'LNZ': 'LNZ',
        'Rukh': 'Rukh',
        'Obolon': 'Obolon',
        'Metalist 1925': 'Metalist 1925',
        'Polissya': 'Polissya',
        'Minai': 'Minai',
        'Chornomorets': 'Chornomorets',
        'Veres': 'Veres',
        'Prykarpattia': 'Prykarpattia',
        
        // Другие известные клубы
        'Ajax': 'Ajax',
        'Porto': 'Porto',
        'Benfica': 'Benfica',
        'Sporting CP': 'Sporting CP',
        'Feyenoord': 'Feyenoord',
        'PSV': 'PSV',
        'Celtic': 'Celtic',
        'Rangers': 'Rangers',
        'Red Bull Salzburg': 'Red Bull Salzburg',
        'Club Brugge': 'Club Brugge',
        'Anderlecht': 'Anderlecht',
        'Basel': 'Basel',
        'Young Boys': 'Young Boys',
        'Dinamo Zagreb': 'Dinamo Zagreb',
        'Red Star Belgrade': 'Red Star Belgrade',
        'Partizan': 'Partizan',
        'Slavia Prague': 'Slavia Prague',
        'Sparta Prague': 'Sparta Prague',
        'Legia Warsaw': 'Legia Warsaw',
        'Ferencvaros': 'Ferencvaros',
        
        // Отдельные слова клубов (для предотвращения перевода)
        'Crystal': 'Crystal',
        'Palace': 'Palace',
        'Manchester': 'Manchester',
        'United': 'United',
        'City': 'City',
        'Real': 'Real',
        'Madrid': 'Madrid',
        'Barcelona': 'Barcelona',
        'Atletico': 'Atletico',
        'Bayern': 'Bayern',
        'Munich': 'Munich',
        'Bayer': 'Bayer',
        'Leverkusen': 'Leverkusen',
        'Borussia': 'Borussia',
        'Dortmund': 'Dortmund',
        'Inter': 'Inter',
        'Milan': 'Milan',
        'Juventus': 'Juventus',
        'Napoli': 'Napoli',
        'Roma': 'Roma',
        'Lazio': 'Lazio',
        'PSG': 'PSG',
        'Nice': 'Nice',
        'Monaco': 'Monaco',
        'Lyon': 'Lyon',
        'Marseille': 'Marseille',
        'Zenit': 'Zenit',
        'Dynamo': 'Dynamo',
        'Moscow': 'Moscow',
        'Kyiv': 'Kyiv',
        'Shakhtar': 'Shakhtar',
        'Donetsk': 'Donetsk',
        'Ajax': 'Ajax',
        'Porto': 'Porto',
        'Benfica': 'Benfica',
        'Celtic': 'Celtic',
        'Rangers': 'Rangers',
        'Salzburg': 'Salzburg',
        'Brugge': 'Brugge',
        'Basel': 'Basel',
        'Zagreb': 'Zagreb',
        'Belgrade': 'Belgrade',
        'Prague': 'Prague',
        'Warsaw': 'Warsaw',
        
        // === ИМЕНА ФУТБОЛИСТОВ (НЕ ПЕРЕВОДИТЬ) ===
        // Звезды футбола
        'Messi': 'Messi',
        'Ronaldo': 'Ronaldo',
        'Mbappe': 'Mbappe',
        'Haaland': 'Haaland',
        'Bellingham': 'Bellingham',
        'Kane': 'Kane',
        'Salah': 'Salah',
        'De Bruyne': 'De Bruyne',
        'Benzema': 'Benzema',
        'Lewandowski': 'Lewandowski',
        'Neymar': 'Neymar',
        'Vinicius': 'Vinicius',
        'Rodrygo': 'Rodrygo',
        'Bellingham': 'Bellingham',
        'Foden': 'Foden',
        'Saka': 'Saka',
        'Rashford': 'Rashford',
        'Garnacho': 'Garnacho',
        'Hojlund': 'Hojlund',
        'Alvarez': 'Alvarez',
        'Doku': 'Doku',
        'Grealish': 'Grealish',
        'Silva': 'Silva',
        'Diaz': 'Diaz',
        'Nunez': 'Nunez',
        'Gakpo': 'Gakpo',
        'Jota': 'Jota',
        'Palmer': 'Palmer',
        'Jackson': 'Jackson',
        'Mudryk': 'Mudryk',
        'Sterling': 'Sterling',
        'Odegaard': 'Odegaard',
        'Martinelli': 'Martinelli',
        'Trossard': 'Trossard',
        'Jesus': 'Jesus',
        'Son': 'Son',
        'Kulusevski': 'Kulusevski',
        'Richarlison': 'Richarlison',
        'Johnson': 'Johnson',
        'Bowen': 'Bowen',
        'Kudus': 'Kudus',
        'Paqueta': 'Paqueta',
        'Watkins': 'Watkins',
        'Bailey': 'Bailey',
        'Isak': 'Isak',
        'Gordon': 'Gordon',
        'Wilson': 'Wilson',
        'Mitoma': 'Mitoma',
        'Ferguson': 'Ferguson',
        'Pedro': 'Pedro',
        'Neto': 'Neto',
        'Cunha': 'Cunha',
        'Hwang': 'Hwang',
        'Solanke': 'Solanke',
        'Semenyo': 'Semenyo',
        'Foster': 'Foster',
        'Amdouni': 'Amdouni',
        'Brownhill': 'Brownhill',
        'Berge': 'Berge',
        'McBurnie': 'McBurnie',
        'Archer': 'Archer',
        'Adebayo': 'Adebayo',
        'Morris': 'Morris',
        'Wood': 'Wood',
        'Awoniyi': 'Awoniyi',
        'Elanga': 'Elanga',
        'Gibbs-White': 'Gibbs-White',
        'Hudson-Odoi': 'Hudson-Odoi',
        'Eze': 'Eze',
        'Olise': 'Olise',
        'Mateta': 'Mateta',
        'Edouard': 'Edouard',
        'Calvert-Lewin': 'Calvert-Lewin',
        'Doucoure': 'Doucoure',
        'Harrison': 'Harrison',
        'Danjuma': 'Danjuma',
        'Beto': 'Beto',
        'Chermiti': 'Chermiti',
        'DCL': 'DCL',
        'TBC': 'TBC',
        'TBD': 'TBD',
        'OG': 'OG',
        'Own Goal': 'Own Goal',
        'Penalty': 'Penalty',
        'Free Kick': 'Free Kick',
        'Corner': 'Corner',
        'Header': 'Header',
        'Volley': 'Volley',
        'Chip': 'Chip',
        'Bicycle': 'Bicycle',
        'Scissor': 'Scissor',
        'Backheel': 'Backheel',
        'Rocket': 'Rocket',
        'Screamer': 'Screamer',
        'Banger': 'Banger',
        'Stunner': 'Stunner',
        'Wonder': 'Wonder',
        'Worldie': 'Worldie',
        'Golazo': 'Golazo',
        'Puskas': 'Puskas',
        'Golden Boot': 'Golden Boot',
        'Golden Ball': 'Golden Ball',
        'Ballon d\'Or': 'Ballon d\'Or',
        'FIFA': 'FIFA',
        'UEFA': 'UEFA',
        'Champions League': 'Champions League',
        'Europa League': 'Europa League',
        'Conference League': 'Conference League',
        'Premier League': 'Premier League',
        'La Liga': 'La Liga',
        'Serie A': 'Serie A',
        'Bundesliga': 'Bundesliga',
        'Ligue 1': 'Ligue 1',
        'World Cup': 'World Cup',
        'European Championship': 'European Championship',
        'Copa America': 'Copa America',
        'African Cup': 'African Cup',
        'Asian Cup': 'Asian Cup',
        'CONCACAF': 'CONCACAF',
        'CONMEBOL': 'CONMEBOL',
        'CAF': 'CAF',
        'AFC': 'AFC',
        'OFC': 'OFC',
        
        // === ДОПОЛНИТЕЛЬНЫЕ СПОРТИВНЫЕ ТЕРМИНЫ ===
        'ahead': 'вперед',
        'puts ahead': 'выводит вперед',
        'goes ahead': 'выходит вперед',
        'takes the lead': 'выходит в лидеры',
        'equalizes': 'сравнивает счет',
        'equaliser': 'гол в ответ',
        'equalizer': 'гол в ответ',
        'draws level': 'сравнивает счет',
        'levels': 'сравнивает',
        'pulls one back': 'отвечает голом',
        'pulls back': 'отвечает',
        'reduces deficit': 'сокращает отставание',
        'extends lead': 'увеличивает преимущество',
        'doubles lead': 'удваивает преимущество',
        'triples lead': 'утраивает преимущество',
        'seals victory': 'обеспечивает победу',
        'wraps up': 'завершает',
        'secures': 'обеспечивает',
        'confirms': 'подтверждает',
        'guarantees': 'гарантирует',
        'clinches': 'добывает',
        'nabs': 'забивает',
        'slots': 'забивает',
        'tucks': 'забивает',
        'drills': 'забивает',
        'blasts': 'забивает',
        'powers': 'забивает',
        'curls': 'забивает',
        'bends': 'забивает',
        'flicks': 'забивает',
        'dinks': 'забивает',
        'chips': 'забивает',
        'lobs': 'забивает',
        'volleys': 'забивает',
        'headers': 'забивает',
        'tap-in': 'добивание',
        'rebound': 'отскок',
        'deflection': 'рикошет',
        'own goal': 'автогол',
        'penalty': 'пенальти',
        'free kick': 'свободный удар',
        'corner': 'угловой',
        'throw-in': 'вбрасывание',
        'kick-off': 'начальный удар',
        'half-time': 'перерыв',
        'full-time': 'конец матча',
        'extra time': 'дополнительное время',
        'injury time': 'компенсированное время',
        'added time': 'добавленное время',
        'stoppage time': 'компенсированное время',
        'first half': 'первый тайм',
        'second half': 'второй тайм',
        'opening goal': 'первый гол',
        'winner': 'победный гол',
        'late goal': 'поздний гол',
        'early goal': 'ранний гол',
        'last-minute': 'в последнюю минуту',
        'injury-time': 'в компенсированное время',
        'stoppage-time': 'в компенсированное время',
        'added-time': 'в добавленное время',
        'extra-time': 'в дополнительное время',
        'half-time': 'в перерыве',
        'full-time': 'по окончании матча',
        'kick-off': 'с начального удара',
        'from kick-off': 'с начального удара',
        'from corner': 'с углового',
        'from free kick': 'со свободного удара',
        'from penalty': 'с пенальти',
        'from throw-in': 'со вбрасывания',
        'from rebound': 'с отскока',
        'from deflection': 'с рикошета',
        'from own goal': 'с автогола',
        'from tap-in': 'с добивания',
        'from volley': 'с удара в падении',
        'from header': 'с удара головой',
        'from bicycle': 'с удара через себя',
        'from scissor': 'с удара ножницами',
        'from backheel': 'с удара пяткой',
        'from chip': 'с удара подъемом',
        'from lob': 'с удара через вратаря',
        'from dink': 'с удара подъемом',
        'from flick': 'с удара подъемом',
        'from bend': 'с удара с закруткой',
        'from curl': 'с удара с закруткой',
        'from power': 'с сильного удара',
        'from blast': 'с мощного удара',
        'from drill': 'с точного удара',
        'from slot': 'с точного удара',
        'from tuck': 'с точного удара',
        'from nab': 'с точного удара'
    },
    
    // Слова для добавления хештегов
    HASHTAG_WORDS: ['новости', 'важно', 'срочно', 'обновление', 'событие', 'гол', 'передача', 'матч', 'игра', 'команда', 'игрок', 'тренер', 'лига', 'чемпионат', 'финал', 'победа', 'поражение', 'ничья'],
    
    // === НАСТРОЙКИ ПЕРЕВОДА (ОПТИМИЗИРОВАНО ДЛЯ СКОРОСТИ) ===
    
    // Минимальная длина иностранного слова для перевода
    MIN_WORD_LENGTH: 3,
    
    // Задержка между запросами перевода (в миллисекундах) - УМЕНЬШЕНО
    TRANSLATION_DELAY: 100, // Уменьшено с 200 до 100
    
    // Языковая пара для перевода (auto|ru = автоопределение языка на русский)
    TRANSLATION_LANG_PAIR: 'auto|ru',
    
    // === НАСТРОЙКИ OPENROUTER API ===
    
    // Использовать OpenRouter API вместо бесплатного
    // false = использовать бесплатный MyMemory API
    // true = использовать OpenRouter API (требует кредиты)
    USE_OPENROUTER: true, // ВКЛЮЧЕНО - автоматически определит рабочие токены
    
    // API ключи загружаются из tokenPool.js
    // OPENROUTER_API_KEY: 'sk-or-v1-...', // Убрано - используется tokenPool.js
    
    // Модель по умолчанию (будет переопределена токенами из tokenPool.js)
    OPENROUTER_MODEL: 'deepseek/deepseek-chat-v3-0324:free',
    
    // Альтернативные модели (если основная недоступна)
    ALTERNATIVE_MODELS: [
        'deepseek/deepseek-chat-v3-0324:free',
        'deepseek/deepseek-chat',
        'deepseek/deepseek-coder-6.7b-instruct',
        'openai/gpt-4o-mini'
    ],
    
    // Базовый URL OpenRouter
    OPENROUTER_BASE_URL: 'https://openrouter.ai/api/v1',
    
    // Максимальное количество токенов для запроса
    MAX_TOKENS: 500, // Уменьшено с 1000 до 500 для ускорения
    
    // Температура для генерации (0.0 = детерминированно, 1.0 = креативно)
    TEMPERATURE: 0.0, // Уменьшено с 0.2 до 0.0 для детерминированности
    
    // Автоматически переключаться на альтернативные модели при ошибках
    AUTO_SWITCH_MODELS: false,
    
    // Максимальное количество попыток с разными моделями
    MAX_MODEL_ATTEMPTS: 2, // Уменьшено с 3 до 2
    
    // === НАСТРОЙКИ АВТОПЕРЕКЛЮЧЕНИЯ ТОКЕНОВ ===
    
    // Автоматически переключаться на следующий токен при ошибках
    AUTO_SWITCH_TOKENS: true,
    
    // Максимальное количество попыток с разными токенами
    MAX_TOKEN_ATTEMPTS: 3, // Уменьшено с 5 до 3
    
    // === НАСТРОЙКИ АВТОМАТИЧЕСКОЙ ПРОВЕРКИ ТОКЕНОВ (ОПТИМИЗИРОВАНО) ===
    
    // Автоматически проверять токены каждые 30 минут
    AUTO_CHECK_TOKENS: false, // ОТКЛЮЧЕНО для ускорения
    
    // Интервал автоматической проверки токенов (в минутах) - УВЕЛИЧЕНО
    TOKEN_CHECK_INTERVAL: 120, // Увеличено с 30 до 120 минут
    
    // Автоматически проверять токены при ошибках API
    AUTO_CHECK_TOKENS_ON_ERROR: false, // ОТКЛЮЧЕНО для ускорения
    
    // === НАСТРОЙКИ ФИЛЬТРАЦИИ СООБЩЕНИЙ ===
    
    // Задержка после запуска бота для фильтрации старых сообщений (в миллисекундах)
    // Сообщения, отправленные до этого времени, будут пропущены
    // 0 = обрабатывать все сообщения сразу, включая старые
    // Положительное значение = пропускать сообщения, отправленные до этого времени
    // Рекомендуется: 0 для обработки ВСЕХ сообщений
    OLD_MESSAGE_FILTER_DELAY: 0, // 0 секунд (обрабатывать ВСЕ сообщения, включая старые)
    
    // === НАСТРОЙКИ ЭМОДЗИ ===
    
    // Размещать эмодзи в начале текста
    PLACE_EMOJIS_AT_START: true,
    
    // Убирать дубликаты эмодзи
    REMOVE_DUPLICATE_EMOJIS: true,
    
    // === НАСТРОЙКИ ЛОГИРОВАНИЯ ===
    
    // Показывать подробные логи
    VERBOSE_LOGGING: false, // ОТКЛЮЧЕНО для ускорения
    
    // Показывать найденные эмодзи
    LOG_EMOJIS: false, // ОТКЛЮЧЕНО для ускорения
    
    // Показывать результаты перевода
    LOG_TRANSLATIONS: false, // ОТКЛЮЧЕНО для ускорения
    
    // Включить правку альбомов через MTProto ради сохранения кастомных эмодзи
    // Отключено по умолчанию, чтобы не терять подписи
    ENABLE_ALBUM_EDIT_FOR_CUSTOM_EMOJI: true,

    // Переводить подпись альбома при MTProto-редактировании (вторая строка под оригиналом)
    // По умолчанию ВКЛЮЧЕНО — переводим текст на русский
    ENABLE_ALBUM_TRANSLATION_AFTER_PUBLISH: false,

    // Одиночные: перевод и переформулировка после публикации
    ENABLE_SINGLE_TRANSLATION_AFTER_PUBLISH: false,
    ENABLE_SINGLE_REWRITE_AFTER_PUBLISH: false,
    
    // Переформулировка для всех пересылаемых сообщений (включая альбомы)
    ENABLE_REWRITE_FOR_ALL_MESSAGES: false,
    
    // Переформулировка для альбомов (отдельная настройка)
    ENABLE_ALBUM_REWRITE: false,
    
    // Задержка обработки альбомов (в миллисекундах) - УМЕНЬШЕНО
    // Telegram медленнее обрабатывает альбомы, поэтому нужна большая задержка
    ALBUM_PROCESSING_DELAY: 1000, // Уменьшено с 2000 до 1000
    
    // Количество попыток найти текст альбома - УМЕНЬШЕНО
    ALBUM_TEXT_SEARCH_ATTEMPTS: 3, // Уменьшено с 5 до 3
    
    // Задержка между попытками поиска текста (в миллисекундах) - УМЕНЬШЕНО
    ALBUM_SEARCH_RETRY_DELAY: 500, // Уменьшено с 1000 до 500
    
    // Быстрый поиск текста альбомов (уменьшает задержки, но может пропустить некоторые тексты)
    FAST_ALBUM_TEXT_SEARCH: true, // ВКЛЮЧЕНО для ускорения
    
    // Максимальное время поиска текста альбома (в миллисекундах) - УМЕНЬШЕНО
    MAX_ALBUM_SEARCH_TIME: 3000, // Уменьшено с 5000 до 3000
    
    // Задержка дебаунса для сборки альбома (в миллисекундах) - УМЕНЬШЕНО
    ALBUM_DEBOUNCE_DELAY: 1000, // Уменьшено с 2000 до 1000
    
    // Модель для официального OpenAI API (ключи sk-...)
    OPENAI_MODEL: 'gpt-4o-mini',
    
    // === НАСТРОЙКИ УЛУЧШЕННОЙ ПЕРЕФОРМУЛИРОВКИ ===
    
    // Минимальная оценка качества для принятия переформулировки (1-10)
    // 5 = принимать даже низкокачественные переформулировки
    // 7 = принимать только качественные переформулировки
    // 10 = принимать только отличные переформулировки
    MIN_REWRITE_QUALITY_SCORE: 5,
    
    // Включить проверку качества переформулировки
    ENABLE_QUALITY_CHECK: false,
    
    // Автоматически исправлять низкокачественные переформулировки
    AUTO_FIX_LOW_QUALITY: false,
    
    // Применять переформулировку даже при низком качестве (вместо возврата оригинала)
    // true = всегда применять переформулировку, даже если качество ниже MIN_REWRITE_QUALITY_SCORE
    // false = возвращать оригинал при низком качестве
    ALWAYS_APPLY_REWRITE: false,
    
    // Максимальное количество попыток улучшения текста
    MAX_REWRITE_ATTEMPTS: 1, // Уменьшено с 2 до 1
    
    // Предпочтительные модели для переформулировки (в порядке приоритета)
    REWRITE_MODELS: [
        'anthropic/claude-3.5-sonnet',
        'deepseek/deepseek-chat',
        'openai/gpt-4o-mini',
        'meta-llama/llama-3.1-70b-instruct'
    ],
    
    // === НАСТРОЙКИ ХЕШТЕГОВ ===
    
    // Добавлять точку в конец текста, если хештегов нет
    ADD_DOT_IF_NO_HASHTAGS: false
};

// Инструкция по использованию:
// 1. Получите API ключ на https://openrouter.ai/ (для AI перевода)
// 2. Вставьте ключ в tokenPool.js
// 3. При необходимости измените модель (по умолчанию DeepSeek)
// 4. Бот теперь переводит ВСЕ языки на русский через Google Translate (первый приоритет) + AI (резервный)
// 5. Измените другие настройки по своему усмотрению
