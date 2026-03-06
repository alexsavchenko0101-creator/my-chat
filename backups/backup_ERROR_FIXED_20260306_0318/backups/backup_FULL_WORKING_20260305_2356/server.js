const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const fs = require('fs');
const bcrypt = require('bcrypt');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: "*" } });

app.use(express.static(path.join(__dirname, 'public')));
app.use(express.json());

const MESSAGES_DIR = path.join(__dirname, 'messages');
if (!fs.existsSync(MESSAGES_DIR)) fs.mkdirSync(MESSAGES_DIR);

function loadMessages(room) {
  const file = path.join(MESSAGES_DIR, `${room}.json`);
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
}

function saveMessages(room, msgs) {
  const file = path.join(MESSAGES_DIR, `${room}.json`);
  fs.writeFileSync(file, JSON.stringify(msgs.slice(-200), null, 2));
}

const USERS_FILE = path.join(__dirname, 'users.json');
let users = fs.existsSync(USERS_FILE) ? JSON.parse(fs.readFileSync(USERS_FILE, 'utf8')) : {};

// Миграция
Object.keys(users).forEach(login => {
  if (typeof users[login] === 'string') users[login] = { password: users[login], username: null, contacts: [] };
  if (!users[login].contacts) users[login].contacts = [];
});
fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));

app.post('/register', async (req, res) => {
  const { login, password } = req.body;
  if (users[login]) return res.status(400).json({ error: 'Логин занят' });
  users[login] = { password: await bcrypt.hash(password, 10), username: null, contacts: [] };
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  res.json({ success: true });
});

app.post('/login', async (req, res) => {
  const { login, password } = req.body;
  const user = users[login];
  if (!user || !await bcrypt.compare(password, user.password)) return res.status(401).json({ error: 'Неверно' });
  res.json({ success: true });
});

app.post('/add-contact', (req, res) => {
  let { login, contact } = req.body;
  contact = contact.trim().replace('@', '');
  let targetLogin = null;
  for (let l in users) {
    if (l === contact || users[l].username === contact) {
      targetLogin = l;
      break;
    }
  }
  if (!targetLogin) return res.status(400).json({ error: 'Пользователь не найден' });
  if (!users[login].contacts.includes(targetLogin)) {
    users[login].contacts.push(targetLogin);
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  }
  res.json({ success: true });
});

app.post('/remove-contact', (req, res) => {
  const { login, contact } = req.body;
  if (users[login]) {
    users[login].contacts = users[login].contacts.filter(c => c !== contact);
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  }
  res.json({ success: true });
});

const onlineUsers = {};

io.on('connection', socket => {
  socket.on('set username', login => {
    onlineUsers[socket.id] = { login, username: users[login]?.username || login };
    socket.emit('contacts', users[login]?.contacts || []);
  });

  socket.on('get contacts', () => {
    const user = onlineUsers[socket.id];
    if (user) socket.emit('contacts', users[user.login]?.contacts || []);
  });

  socket.on('join private', room => {
    socket.join(room);
    loadMessages(room).forEach(msg => socket.emit('private message', msg));
  });

  socket.on('private message', ({ to, text }) => {
    const sender = onlineUsers[socket.id];
    if (!sender) return;
    const receiver = Object.values(onlineUsers).find(u => (u.username || u.login) === to);
    if (!receiver) return;

    const room = [sender.username || sender.login, receiver.username || receiver.login].sort().join('_');
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const msg = { id: Date.now().toString(), from: sender.username || sender.login, to, text, time, room, edited: false };

    const history = loadMessages(room);
    history.push(msg);
    saveMessages(room, history);

    socket.join(room);
    const receiverId = Object.keys(onlineUsers).find(id => onlineUsers[id].login === receiver.login);
    if (receiverId) io.sockets.sockets.get(receiverId)?.join(room);

    io.to(room).emit('private message', msg);
  });

  socket.on('edit message', ({ room, messageId, newText }) => {
    let history = loadMessages(room);
    const msg = history.find(m => m.id === messageId);
    if (msg && msg.from === onlineUsers[socket.id]?.username) {
      msg.text = newText;
      msg.edited = true;
      saveMessages(room, history);
      io.to(room).emit('message edited', { room, messageId, newText });
    }
  });

  socket.on('delete message', ({ room, messageId }) => {
    let history = loadMessages(room);
    const index = history.findIndex(m => m.id === messageId);
    if (index !== -1) {
      history.splice(index, 1);
      saveMessages(room, history);
      io.to(room).emit('message deleted', { room, messageId });
    }
  });

  socket.on('typing', () => {
    const user = onlineUsers[socket.id];
    if (user) socket.broadcast.emit('typing', user.username || user.login);
  });

  socket.on('stop typing', () => socket.broadcast.emit('stop typing'));

  socket.on('disconnect', () => delete onlineUsers[socket.id]);
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`🚀 Сервер запущен на http://localhost:${PORT}`));
