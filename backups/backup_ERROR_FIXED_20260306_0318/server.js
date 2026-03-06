const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*", methods: ["GET", "POST"] } });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

const MESSAGES_DIR = path.join(__dirname, 'messages');
if (!fs.existsSync(MESSAGES_DIR)) fs.mkdirSync(MESSAGES_DIR);

const USERS_FILE = path.join(__dirname, 'users.json');
let users = fs.existsSync(USERS_FILE) ? JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) : {};

// Защита от undefined для старых аккаунтов
Object.keys(users).forEach(key => {
  if (!users[key]) users[key] = {};
  if (!users[key].contacts) users[key].contacts = [];
  if (!users[key].pendingRequests) users[key].pendingRequests = [];
});

function loadMessages(room) {
  const file = path.join(MESSAGES_DIR, `${room}.json`);
  if (fs.existsSync(file)) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch(e) { return []; }
  }
  return [];
}

function saveMessages(room, messages) {
  const file = path.join(MESSAGES_DIR, `${room}.json`);
  fs.writeFileSync(file, JSON.stringify(messages.slice(-200), null, 2));
}

app.post('/register', async (req, res) => {
  const { login, password } = req.body;
  if (users[login]) return res.json({ success: false, error: 'Пользователь уже существует' });
  const hashed = await bcrypt.hash(password, 10);
  users[login] = { password: hashed, username: login, contacts: [], pendingRequests: [] };
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  res.json({ success: true });
});

app.post('/login', async (req, res) => {
  const { login, password } = req.body;
  if (!users[login] || !(await bcrypt.compare(password, users[login].password))) {
    return res.json({ success: false, error: 'Неверный логин или пароль' });
  }
  res.json({ success: true });
});

app.post('/send-request', (req, res) => {
  const { login, contact } = req.body;
  let target = Object.keys(users).find(l => l === contact || users[l].username === contact);
  if (!target || target === login) return res.json({ success: false, error: 'Пользователь не найден' });
  if (!users[target]) return res.json({ success: false, error: 'Пользователь не найден' });
  if (!users[target].pendingRequests) users[target].pendingRequests = [];
  if (users[target].pendingRequests.includes(login)) return res.json({ success: false, error: 'Запрос уже отправлен' });
  if (users[login].contacts.includes(target)) return res.json({ success: false, error: 'Уже в контактах' });

  users[target].pendingRequests.push(login);
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));

  if (userSockets[target]) {
    io.to(userSockets[target]).emit('pending requests', users[target].pendingRequests);
  }

  res.json({ success: true });
});

app.post('/accept-request', (req, res) => {
  const { login, from } = req.body;
  if (!users[login] || !users[from]) return res.json({ success: false, error: 'Пользователь не найден' });
  if (!users[login].pendingRequests) users[login].pendingRequests = [];
  if (!users[login].pendingRequests.includes(from)) return res.json({ success: false, error: 'Запрос не найден' });

  users[login].contacts.push(from);
  users[from].contacts.push(login);
  users[login].pendingRequests = users[login].pendingRequests.filter(u => u !== from);
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));

  if (userSockets[login]) io.to(userSockets[login]).emit('contacts', users[login].contacts);
  if (userSockets[from]) io.to(userSockets[from]).emit('contacts', users[from].contacts);
  if (userSockets[login]) io.to(userSockets[login]).emit('pending requests', users[login].pendingRequests);

  res.json({ success: true });
});

app.post('/reject-request', (req, res) => {
  const { login, from } = req.body;
  if (!users[login]) return res.json({ success: false, error: 'Пользователь не найден' });
  if (!users[login].pendingRequests) users[login].pendingRequests = [];
  users[login].pendingRequests = users[login].pendingRequests.filter(u => u !== from);
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  if (userSockets[login]) io.to(userSockets[login]).emit('pending requests', users[login].pendingRequests);
  res.json({ success: true });
});

app.post('/remove-contact', (req, res) => {
  const { login, contact } = req.body;
  if (!users[login]) return res.json({ success: false, error: 'Пользователь не найден' });
  users[login].contacts = users[login].contacts.filter(c => c !== contact);
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  res.json({ success: true });
});

app.post('/set-username', (req, res) => {
  const { login, newUsername } = req.body;
  if (!users[login]) return res.json({ success: false, error: 'Пользователь не найден' });
  if (Object.values(users).some(u => u.username === newUsername)) return res.json({ success: false, error: 'Этот @username уже занят' });
  users[login].username = newUsername;
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  res.json({ success: true, username: newUsername });
});

const onlineUsers = {};
const userSockets = {};

io.on('connection', (socket) => {
  let currentUsername = null;

  socket.on('set username', (name) => {
    currentUsername = name;
    onlineUsers[socket.id] = name;
    userSockets[name] = socket.id;
    socket.emit('contacts', users[name] ? users[name].contacts : []);
    socket.emit('pending requests', users[name] ? users[name].pendingRequests || [] : []);
    io.emit('user status', { user: name, status: 'online' });
  });

  socket.on('get contacts', () => {
    if (currentUsername && users[currentUsername]) socket.emit('contacts', users[currentUsername].contacts);
  });

  socket.on('get pending requests', () => {
    if (currentUsername && users[currentUsername]) socket.emit('pending requests', users[currentUsername].pendingRequests || []);
  });

  socket.on('join private', (room) => {
    socket.join(room);
    const history = loadMessages(room);
    history.forEach(msg => socket.emit('private message', msg));
  });

  socket.on('private message', ({ to, text }) => {
    if (!currentUsername) return;
    const room = [currentUsername, to].sort().join('_');
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const message = { id: Date.now(), from: currentUsername, to, text, time, room, reactions: {} };

    const history = loadMessages(room);
    history.push(message);
    saveMessages(room, history);

    io.to(room).emit('private message', message);
  });

  socket.on('react message', ({ room, messageId, emoji }) => {
    if (!currentUsername) return;
    let history = loadMessages(room);
    const msg = history.find(m => m.id === messageId);
    if (msg) {
      if (!msg.reactions) msg.reactions = {};
      msg.reactions[emoji] = (msg.reactions[emoji] || 0) + 1;
      saveMessages(room, history);
      io.to(room).emit('message reacted', { room, messageId, reactions: msg.reactions });
    }
  });

  socket.on('typing', (to) => {
    if (!currentUsername) return;
    const room = [currentUsername, to].sort().join('_');
    socket.to(room).emit('typing', currentUsername);
  });

  socket.on('stop typing', (to) => {
    if (!currentUsername) return;
    const room = [currentUsername, to].sort().join('_');
    socket.to(room).emit('stop typing');
  });

  socket.on('edit message', ({ room, messageId, newText }) => {
    let history = loadMessages(room);
    const msg = history.find(m => m.id === messageId);
    if (msg && msg.from === currentUsername) {
      msg.text = newText;
      msg.edited = true;
      saveMessages(room, history);
      io.to(room).emit('message edited', { room, messageId, newText });
    }
  });

  socket.on('delete message', ({ room, messageId }) => {
    let history = loadMessages(room);
    const index = history.findIndex(m => m.id === messageId);
    if (index !== -1 && history[index].from === currentUsername) {
      history.splice(index, 1);
      saveMessages(room, history);
      io.to(room).emit('message deleted', { room, messageId });
    }
  });

  socket.on('disconnect', () => {
    if (currentUsername) {
      io.emit('user status', { user: currentUsername, status: 'offline' });
      delete userSockets[currentUsername];
    }
    delete onlineUsers[socket.id];
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`Сервер запущен на порту ${PORT}`));
