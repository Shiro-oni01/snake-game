// index.js
const TelegramBot = require('node-telegram-bot-api');

// ====== CONFIG ======
const TOKEN = process.env.BOT_TOKEN || '8460042563:AAGG0nzM1xpYtRO4AODXCfysBgfYBMH4gR0';
const GRID_ROWS = 8;
const GRID_COLS = 12;
const EMOJI_EMPTY = '⬜';
const EMOJI_SNAKE = '🟩';
const EMOJI_HEAD = '🟢';
const EMOJI_FOOD = '🍎';

// ====== init bot ======
const bot = new TelegramBot(TOKEN, { polling: true });

// ====== in-memory game states per chat (simple) ======
const games = new Map();

// ====== helpers ======
function randInt(n) { return Math.floor(Math.random() * n); }

function posEq(a, b) { return a.r === b.r && a.c === b.c; }

function spawnFood(snake) {
  // find free cells
  const free = [];
  for (let r = 0; r < GRID_ROWS; r++) {
    for (let c = 0; c < GRID_COLS; c++) {
      if (!snake.some(s => s.r === r && s.c === c)) free.push({ r, c });
    }
  }
  if (free.length === 0) return null;
  return free[randInt(free.length)];
}

function renderGrid(state) {
  const grid = Array.from({ length: GRID_ROWS }, () =>
    Array.from({ length: GRID_COLS }, () => EMOJI_EMPTY)
  );
  // food
  if (state.food) grid[state.food.r][state.food.c] = EMOJI_FOOD;
  // snake
  state.snake.forEach((seg, idx) => {
    grid[seg.r][seg.c] = idx === 0 ? EMOJI_HEAD : EMOJI_SNAKE;
  });
  // build string
  let s = `Score: ${state.score}\n`;
  for (let r = 0; r < GRID_ROWS; r++) {
    s += grid[r].join('') + '\n';
  }
  s += `\nUse the inline buttons to move.`;
  return s;
}

function keyboard() {
  return {
    reply_markup: {
      inline_keyboard: [
        [
          { text: '⬆️', callback_data: 'up' }
        ],
        [
          { text: '⬅️', callback_data: 'left' },
          { text: '⏹️', callback_data: 'pause' },
          { text: '➡️', callback_data: 'right' }
        ],
        [
          { text: '⬇️', callback_data: 'down' }
        ],
        [
          { text: '🔄 Restart', callback_data: 'restart' }
        ]
      ]
    }
  };
}

function newGame() {
  // snake as array of {r,c}, head at index 0
  const startR = Math.floor(GRID_ROWS / 2);
  const startC = Math.floor(GRID_COLS / 2);
  const snake = [{ r: startR, c: startC }, { r: startR, c: startC - 1 }, { r: startR, c: startC - 2 }];
  const state = {
    snake,
    dir: 'right', // current direction: 'up','down','left','right'
    food: null,
    score: 0,
    paused: false
  };
  state.food = spawnFood(state.snake);
  return state;
}

function moveSnake(state, newDir) {
  if (state.paused) return state;
  // Prevent immediate reverse
  const opposite = { up: 'down', down: 'up', left: 'right', right: 'left' };
  if (newDir && opposite[newDir] === state.dir) {
    // ignore reverse command
    newDir = null;
  }
  const dir = newDir || state.dir;
  state.dir = dir;
  const head = state.snake[0];
  const delta = { up: [-1,0], down: [1,0], left: [0,-1], right: [0,1] }[dir];
  const newHead = { r: head.r + delta[0], c: head.c + delta[1] };

  // Collision with walls
  if (newHead.r < 0 || newHead.r >= GRID_ROWS || newHead.c < 0 || newHead.c >= GRID_COLS) {
    return { dead: true, reason: 'wall' };
  }
  // Collision with self
  if (state.snake.some(seg => posEq(seg, newHead))) {
    return { dead: true, reason: 'self' };
  }

  // Move
  state.snake.unshift(newHead);

  // Check food
  if (state.food && posEq(newHead, state.food)) {
    state.score += 1;
    state.food = spawnFood(state.snake);
    // grow (don’t pop tail)
  } else {
    // normal move: remove tail
    state.snake.pop();
  }
  return { dead: false };
}

// ====== Commands ======
bot.onText(/\/start/, (msg) => {
  const chatId = msg.chat.id;
  bot.sendMessage(chatId, `Salom! Matnli Snake o‘yiniga xush kelibsiz.\n\n/play bilan o‘ynashni boshlang.`);
});

bot.onText(/\/play/, async (msg) => {
  const chatId = msg.chat.id;
  const state = newGame();
  games.set(chatId, state);
  const text = renderGrid(state);
  const sent = await bot.sendMessage(chatId, text, keyboard());
  // store message id for editing
  state.message_id = sent.message_id;
});

// ====== button handlers ======
bot.on('callback_query', async (q) => {
  const data = q.data;
  const chatId = q.message.chat.id;
  const messageId = q.message.message_id;
  const state = games.get(chatId);

  // If no game yet, prompt to start
  if (!state) {
    await bot.answerCallbackQuery(q.id, { text: 'O‘yin yo‘q — /play bilan boshlang.' });
    return;
  }

  if (messageId !== state.message_id) {
    // ignore callbacks from older messages
    await bot.answerCallbackQuery(q.id, { text: 'Bu eski oynadan tugma.' });
    return;
  }

  if (data === 'pause') {
    state.paused = !state.paused;
    await bot.answerCallbackQuery(q.id, { text: state.paused ? 'Pauza' : 'Davom etmoqda' });
  } else if (data === 'restart') {
    const newState = newGame();
    newState.message_id = state.message_id;
    games.set(chatId, newState);
    await bot.editMessageText(renderGrid(newState), { chat_id: chatId, message_id: state.message_id, ...keyboard() });
    await bot.answerCallbackQuery(q.id, { text: 'Yangi o‘yin boshlandi!' });
    return;
  } else {
    // directional command
    const dirMap = { up: 'up', down: 'down', left: 'left', right: 'right' };
    if (!dirMap[data]) {
      await bot.answerCallbackQuery(q.id);
      return;
    }
    const result = moveSnake(state, dirMap[data]);
    if (result.dead) {
      // game over
      const reason = result.reason === 'wall' ? 'Devor bilan urildi' : 'O‘zingga tegib olindi';
      const text = `${renderGrid(state)}\n\n💥 Game Over — ${reason}\nScore: ${state.score}\n🔄 /play bilan qayta boshlang`;
      games.delete(chatId);
      try {
        await bot.editMessageText(text, { chat_id: chatId, message_id: messageId });
      } catch (e) {
        // ignoring edit errors
      }
      await bot.answerCallbackQuery(q.id, { text: `Game Over — ${reason}` });
      return;
    } else {
      // normal update: edit message with new grid
      try {
        await bot.editMessageText(renderGrid(state), { chat_id: chatId, message_id: messageId, ...keyboard() });
      } catch (e) {
        // editing can fail if user deleted message etc.
      }
      await bot.answerCallbackQuery(q.id);
    }
  }
});
