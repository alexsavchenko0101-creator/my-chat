<!DOCTYPE html>
<html lang="ru">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0"/>
  <title>Мой Чат</title>
  <link rel="stylesheet" href="/style.css">
</head>
<body>

  <!-- Экран авторизации -->
  <div id="auth-screen">
    <div class="auth-card">
      <h1>Мой Чат</h1>
      <p>Добро пожаловать</p>

      <div class="auth-tabs">
        <button class="tab active" data-mode="login">Войти</button>
        <button class="tab" data-mode="register">Регистрация</button>
      </div>

      <form id="auth-form">
        <input id="login" type="text" placeholder="Логин" required autocomplete="username">
        <input id="password" type="password" placeholder="Пароль" required autocomplete="current-password">
        <button type="submit" class="btn primary" id="submit-btn">Войти</button>
        <p id="auth-error" class="error"></p>
      </form>
    </div>
  </div>

  <!-- Основной интерфейс -->
  <div id="main-screen" class="main-screen" style="display:none;">
    <!-- Левая панель -->
    <div class="sidebar">
      <div class="sidebar-header">
        <h3>Контакты</h3>
        <button id="logout-btn" class="btn small">Выйти</button>
      </div>

      <input id="search-input" type="text" placeholder="Поиск по @username..." style="width:100%; padding:10px; margin:10px 0; border-radius:8px; border:1px solid #30363d; background:#21262d; color:white;">
      <div class="chat-list" id="chat-list"></div>
    </div>

    <!-- Чат -->
    <div class="chat-area">
      <div class="chat-header">
        <div id="chat-avatar" class="avatar big">?</div>
        <div class="chat-title">
          <h2 id="chat-name">Выберите собеседника</h2>
          <div id="typing-status" class="typing-indicator"></div>
        </div>
        <button id="edit-username" class="btn small" style="margin-left:auto;">Изменить @username</button>
      </div>

      <div class="messages" id="messages"></div>

      <form id="message-form" class="input-bar" style="display:none;">
        <input id="input" placeholder="Напишите сообщение..." autocomplete="off" />
        <button type="submit" class="btn send">➤</button>
      </form>
    </div>
  </div>

  <!-- Модалка изменения @username -->
  <div id="username-modal" style="display:none; position:fixed; top:0; left:0; width:100%; height:100%; background:rgba(0,0,0,0.7); z-index:1000; justify-content:center; align-items:center;">
    <div style="background:#161b22; padding:30px; border-radius:12px; width:400px; max-width:90%;">
      <h2>Изменить @username</h2>
      <input id="new-username" type="text" placeholder="@username" style="width:100%; padding:12px; margin:15px 0; border-radius:8px; border:1px solid #30363d; background:#21262d; color:white;">
      <button id="save-username" class="btn primary" style="width:100%;">Сохранить</button>
      <button id="close-modal" style="margin-top:10px; width:100%; padding:12px; background:#21262d; color:#8b949e; border:none; border-radius:8px; cursor:pointer;">Отмена</button>
      <p id="username-error" class="error" style="margin-top:10px;"></p>
    </div>
  </div>

  <script src="/socket.io/socket.io.js"></script>
  <script>
    const socket = io();

    const authScreen = document.getElementById('auth-screen');
    const mainScreen = document.getElementById('main-screen');
    const authForm = document.getElementById('auth-form');
    const authError = document.getElementById('auth-error');
    const submitBtn = document.getElementById('submit-btn');
    const tabBtns = document.querySelectorAll('.tab');
    const logoutBtn = document.getElementById('logout-btn');
    const messages = document.getElementById('messages');
    const input = document.getElementById('input');
    const messageForm = document.getElementById('message-form');
    const chatName = document.getElementById('chat-name');
    const chatAvatar = document.getElementById('chat-avatar');
    const typingStatus = document.getElementById('typing-status');
    const chatList = document.getElementById('chat-list');
    const searchInput = document.getElementById('search-input');
    const usernameModal = document.getElementById('username-modal');
    const newUsernameInput = document.getElementById('new-username');
    const saveUsernameBtn = document.getElementById('save-username');
    const closeModalBtn = document.getElementById('close-modal');
    const usernameError = document.getElementById('username-error');
    const editUsernameBtn = document.getElementById('edit-username');

    let username = localStorage.getItem('chat_username');
    let currentRoom = null;
    let currentToUser = null;

    // Непрочитанные
    let unread = JSON.parse(localStorage.getItem('unread') || '{}');

    const colors = ['#FF6B6B', '#4ECDC4', '#45B7D1', '#96CEB4', '#FFEEAD', '#D4A5A5', '#9B59B6', '#3498DB', '#E74C3C', '#2ECC71'];

    function getAvatarColor(name) {
      let hash = 0;
      for (let i = 0; i < name.length; i++) {
        hash = name.charCodeAt(i) + ((hash << 5) - hash);
      }
      return colors[Math.abs(hash) % colors.length];
    }

    if (username) {
      socket.emit('set username', username);
      authScreen.style.display = 'none';
      mainScreen.style.display = 'flex';
      socket.emit('get online users');
    }

    // Авторизация
    tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        tabBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        submitBtn.textContent = btn.dataset.mode === 'login' ? 'Войти' : 'Зарегистрироваться';
      });
    });

    authForm.addEventListener('submit', async e => {
      e.preventDefault();
      const login = document.getElementById('login').value.trim();
      const password = document.getElementById('password').value;
      const mode = document.querySelector('.tab.active').dataset.mode;

      try {
        const res = await fetch(`/${mode}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ login, password })
        });

        const data = await res.json();

        if (!data.success) {
          authError.textContent = data.error || 'Ошибка';
          return;
        }

        localStorage.setItem('chat_username', login);
        username = login;
        socket.emit('set username', login);

        authScreen.style.display = 'none';
        mainScreen.style.display = 'flex';
        socket.emit('get online users');
      } catch (err) {
        authError.textContent = 'Ошибка сервера';
      }
    });

    logoutBtn.addEventListener('click', () => {
      localStorage.removeItem('chat_username');
      localStorage.removeItem('unread');
      location.reload();
    });

    messageForm.addEventListener('submit', e => {
      e.preventDefault();
      if (!input.value.trim() || !currentToUser) return;

      socket.emit('private message', { to: currentToUser, text: input.value.trim() });
      input.value = '';
      messageForm.style.display = 'flex';
    });

    let typingTimer;
    input.addEventListener('input', () => {
      socket.emit('typing');
      clearTimeout(typingTimer);
      typingTimer = setTimeout(() => socket.emit('stop typing'), 2000);
    });

    socket.on('private message', data => {
      const room = data.room?.trim() || [data.from, data.to].sort().join('_').trim();

      if (room === currentRoom) {
        const item = document.createElement('li');
        const isOwn = data.from === username;
        item.className = isOwn ? 'own' : 'other';
        item.innerHTML = `
          <span class="time">${data.time}</span>
          <strong>${data.from}</strong> ${data.text}
        `;
        messages.appendChild(item);
        messages.scrollTop = messages.scrollHeight;

        unread[room] = 0;
        localStorage.setItem('unread', JSON.stringify(unread));
        updateBadge(room);
      } else {
        if (!unread[room]) unread[room] = 0;
        unread[room]++;
        localStorage.setItem('unread', JSON.stringify(unread));
        updateBadge(room);
      }
    });

    socket.on('typing', user => {
      if (currentToUser === user) {
        typingStatus.innerHTML = 'набирает<span class="dots"></span>';
        typingStatus.style.display = 'block';
      }
    });

    socket.on('stop typing', () => {
      typingStatus.innerHTML = '';
      typingStatus.style.display = 'none';
    });

    socket.on('online users', users => {
      const list = document.getElementById('chat-list');
      list.innerHTML = '';

      users.filter(u => u !== username).forEach(user => {
        const room = [username, user].sort().join('_');
        const count = unread[room] || 0;
        const item = document.createElement('div');
        item.className = `chat-item ${currentRoom === room ? 'active' : ''}`;
        item.innerHTML = `
          <div class="avatar" style="background-color: ${getAvatarColor(user)};">${user[0].toUpperCase()}</div>
          <div class="chat-info">
            <div class="chat-name">@${user}</div>
          </div>
          ${count > 0 ? `<span class="badge">${count > 9 ? '9+' : count}</span>` : ''}
        `;
        item.onclick = () => switchRoom(room, user);
        list.appendChild(item);
      });

      if (users.filter(u => u !== username).length === 0) {
        chatName.textContent = 'Никого онлайн';
        messageForm.style.display = 'none';
      } else {
        messageForm.style.display = currentToUser ? 'flex' : 'none';
      }
    });

    function switchRoom(room, toUser) {
      currentRoom = room;
      currentToUser = toUser;
      chatName.textContent = toUser ? `Чат с @${toUser}` : 'Выберите собеседника';
      chatAvatar.style.backgroundColor = toUser ? getAvatarColor(toUser) : '#444';
      chatAvatar.textContent = toUser ? toUser[0].toUpperCase() : '?';

      messages.innerHTML = '';
      socket.emit('join private', room);

      if (unread[room]) {
        unread[room] = 0;
        localStorage.setItem('unread', JSON.stringify(unread));
      }

      updateBadge(room);

      messageForm.style.display = toUser ? 'flex' : 'none';

      document.querySelectorAll('.chat-item').forEach(i => i.classList.remove('active'));
      document.querySelector(`.chat-item[onclick*="${room}"]`)?.classList.add('active');
    }

    function updateBadge(room) {
      const badge = document.querySelector(`.chat-item[onclick*="${room}"] .badge`);
      if (badge) {
        const count = unread[room] || 0;
        badge.textContent = count > 9 ? '9+' : count;
        badge.style.display = count > 0 ? 'block' : 'none';
      }
    }

    // Поиск по @username
    searchInput.addEventListener('input', e => {
      const query = e.target.value.trim().toLowerCase();
      if (query.startsWith('@')) {
        const searchTerm = query.substring(1);
        document.querySelectorAll('.chat-item').forEach(item => {
          const name = item.querySelector('.chat-name').textContent.toLowerCase();
          item.style.display = name.includes(searchTerm) ? 'flex' : 'none';
        });
      } else {
        document.querySelectorAll('.chat-item').forEach(item => {
          item.style.display = 'flex';
        });
      }
    });

    // Изменение @username
    editUsernameBtn.addEventListener('click', () => {
      usernameModal.style.display = 'flex';
      newUsernameInput.value = '';
      usernameError.textContent = '';
    });

    closeModalBtn.addEventListener('click', () => {
      usernameModal.style.display = 'none';
    });

    saveUsernameBtn.addEventListener('click', async () => {
      const newUsername = newUsernameInput.value.trim();
      if (!newUsername.startsWith('@') || newUsername.length < 6) {
        usernameError.textContent = 'Username должен начинаться с @ и быть минимум 5 символов';
        return;
      }

      const res = await fetch('/set-username', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ login: username, newUsername: newUsername.substring(1) })
      });

      const data = await res.json();

      if (data.success) {
        usernameModal.style.display = 'none';
        localStorage.setItem('chat_username', data.username);
        username = data.username;
        socket.emit('set username', username);
        alert('Username изменён на @' + data.username);
      } else {
        usernameError.textContent = data.error;
      }
    });
  </script>
</body>
</html>
