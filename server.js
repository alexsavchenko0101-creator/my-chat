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
const onlineUsers = new Set();
const users = {};
const messages = {};
const contacts = {};
const pendingRequests = {};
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

  socket.on('get user status', (targetUser) => {
    if (!targetUser) return;
    const isOnline = onlineUsers.has(targetUser);
    socket.emit('user status', { 
      user: targetUser, 
      status: isOnline ? 'online' : 'offline' 
    });
  });

  socket.on('join private', (room) => {
    socket.join(room);
    if (messages[room]) {
      socket.emit('message history', messages[room]);
    }
  });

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

  socket.on('delete message', ({ room, messageId }) => {
    if (!messages[room]) return;
    messages[room] = messages[room].filter(m => m.id !== messageId);
    io.to(room).emit('message deleted', { room, messageId });
  });

  socket.on('get contacts', () => {
    if (!currentUsername) return;
    socket.emit('contacts', contacts[currentUsername] || []);
  });

  socket.on('get pending requests', () => {
    if (!currentUsername) return;
    socket.emit('pending requests', pendingRequests[currentUsername] || []);
  });

  socket.on('accept request', (requester) => {
    if (!currentUsername) return;

    if (!contacts[currentUsername]) contacts[currentUsername] = [];
    if (!contacts[requester]) contacts[requester] = [];

    contacts[currentUsername].push(requester);
    contacts[requester].push(currentUsername);

    if (pendingRequests[currentUsername]) {
      pendingRequests[currentUsername] = pendingRequests[currentUsername].filter(r => r !== requester);
    }

    const requesterSocket = users[requester];
    if (requesterSocket) io.to(requesterSocket).emit('contacts', contacts[requester] || []);
    socket.emit('contacts', contacts[currentUsername] || []);
    socket.emit('pending requests', pendingRequests[currentUsername] || []);
  });

  socket.on('reject request', (requester) => {
    if (!currentUsername) return;
    if (pendingRequests[currentUsername]) {
      pendingRequests[currentUsername] = pendingRequests[currentUsername].filter(r => r !== requester);
    }
    socket.emit('pending requests', pendingRequests[currentUsername] || []);
  });

  socket.on('disconnect', () => {
    if (currentUsername) {
      onlineUsers.delete(currentUsername);
      delete users[currentUsername];
      io.emit('user status', { user: currentUsername, status: 'offline' });
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, '0.0.0.0', () => {
  console.log(`My Chat сервер запущен на порту ${PORT}`);
});
