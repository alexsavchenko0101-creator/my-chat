const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.json());
app.use(express.static('public'));

// Хранилища данных
const onlineUsers = new Set();                    // онлайн-пользователи
const users = {};                                 // username -> socket.id
const messages = {};                              // room -> array of messages
const contacts = {};                              // user -> array of contacts (username)
const pendingRequests = {};                       // user -> array of pending requests
let messageIdCounter = Date.now();

// === Маршруты Express ===
app.post('/register', (req, res) => {
  const { login, password } = req.body;
  console.log(`[REGISTER] ${login}`);
  res.json({ success: true });
});

app.post('/login', (req, res) => {
  const { login, password } = req.body;
  console.log(`[LOGIN] ${login}`);
  res.json({ success: true });
});

app.post('/send-request', (req, res) => {
  const { login, contact } = req.body;
  console.log(`[SEND REQUEST] from ${login} to ${contact}`);
  if (!pendingRequests[contact]) pendingRequests[contact] = [];
  if (!pendingRequests[contact].includes(login)) {
    pendingRequests[contact].push(login);
  }
  res.json({ success: true });
});

app.post('/set-username', (req, res) => {
  const { login, newUsername } = req.body;
  console.log(`[SET USERNAME] ${login} → ${newUsername}`);
  res.json({ success: true, username: newUsername });
});

// === Socket.io ===
io.on('connection', (socket) => {
  console.log('Новый клиент подключился');

  let currentUsername = null;

  socket.on('set username', (username) => {
    if (!username) return;
    currentUsername = username;
    users[username] = socket.id;
    onlineUsers.add(username);

    console.log(`Пользователь ${username} онлайн`);
    io.emit('user status', { user: username, status: 'online' });
    socket.emit('contacts', contacts[username] || []);
  });

  // Запрос статуса пользователя
  socket.on('get user status', (targetUser) => {
    if (!targetUser) return;
    const isOnline = onlineUsers.has(targetUser);
    console.log(`=== GET USER STATUS REQUEST === ${targetUser} → ${isOnline ? 'online' : 'offline'}`);
    socket.emit('user status', { 
      user: targetUser, 
      status: isOnline ? 'online' : 'offline' 
    });
  });

  // Присоединение к приватной комнате
  socket.on('join private', (room) => {
    socket.join(room);
    if (messages[room]) {
      socket.emit('message history', messages[room]);
    }
  });

  // Отправка приватного сообщения
  socket.on('private message', (data) => {
    const { to, text } = data;
    const from = currentUsername;
    if (!from || !to || !text) return;

    const room = [from, to].sort().join('_');
    if (!messages[room]) messages[room] = [];

    const message = {
      id: messageIdCounter++,
      from,
      text,
      time: new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }),
      room
    };

    messages[room].push(message);
    io.to(room).emit('private message', message);
  });

  // Удаление сообщения
  socket.on('delete message', ({ room, messageId, forAll }) => {
    if (!messages[room]) return;
    messages[room] = messages[room].filter(m => m.id !== messageId);
    io.to(room).emit('message deleted', { room, messageId });
  });

  // Получение контактов
  socket.on('get contacts', () => {
    if (!currentUsername) return;
    const userContacts = contacts[currentUsername] || [];
    console.log(`=== SENDING CONTACTS TO ${currentUsername} ===`, userContacts);
    socket.emit('contacts', userContacts);
  });

  // Получение запросов на добавление
  socket.on('get pending requests', () => {
    if (!currentUsername) return;
    const requests = pendingRequests[currentUsername] || [];
    console.log(`=== SENDING PENDING REQUESTS TO ${currentUsername} ===`, requests);
    socket.emit('pending requests', requests);
  });

  // Принятие запроса
  socket.on('accept request', (requester) => {
    if (!currentUsername) return;
    console.log(`=== ACCEPT REQUEST === ${requester} → ${currentUsername}`);

    if (!contacts[currentUsername]) contacts[currentUsername] = [];
    if (!contacts[requester]) contacts[requester] = [];

    contacts[currentUsername].push(requester);
    contacts[requester].push(currentUsername);

    if (pendingRequests[currentUsername]) {
      pendingRequests[currentUsername] = pendingRequests[currentUsername].filter(r => r !== requester);
    }

    // Обновляем списки у обоих
    const requesterSocket = users[requester];
    if (requesterSocket) {
      io.to(requesterSocket).emit('contacts', contacts[requester] || []);
    }
    socket.emit('contacts', contacts[currentUsername] || []);
    socket.emit('pending requests', pendingRequests[currentUsername] || []);
  });

  // Отклонение запроса
  socket.on('reject request', (requester) => {
    if (!currentUsername) return;
    console.log(`=== REJECT REQUEST === ${requester} → ${currentUsername}`);

    if (pendingRequests[currentUsername]) {
      pendingRequests[currentUsername] = pendingRequests[currentUsername].filter(r => r !== requester);
    }
    socket.emit('pending requests', pendingRequests[currentUsername] || []);
  });

  // Отключение
  socket.on('disconnect', () => {
    if (currentUsername) {
      onlineUsers.delete(currentUsername);
      delete users[currentUsername];
      io.emit('user status', { user: currentUsername, status: 'offline' });
      console.log(`Пользователь ${currentUsername} оффлайн`);
    }
  });
});

const PORT = 3000;
server.listen(PORT, () => {
  console.log(`My Chat сервер запущен на http://localhost:${PORT}`);
  console.log('Готов к работе! Контакты и чаты теперь отображаются корректно.');
});
