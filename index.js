const express = require('express');
const pino = require('pino');
const fs = require('fs');
const {
  default: makeWASocket,
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason
} = require('@whiskeysockets/baileys');

const app = express();
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

const sockets = {};

app.get('/', (req, res) => {
  res.send(`
    <h2>Syed MD Bot</h2>
    <p>Apna number country code ke sath likho, jese 923001234567</p>
    <input id="num" placeholder="923001234567" style="padding:10px;width:250px">
    <button onclick="pair()" style="padding:10px">Generate Code</button>
    <h3 id="result"></h3>
    <script>
      async function pair() {
        document.getElementById('result').innerText = 'Code ban raha hai, ruko...';
        const number = document.getElementById('num').value.replace(/[^0-9]/g, '');
        const r = await fetch('/pair', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ number })
        });
        const data = await r.json();
        document.getElementById('result').innerText = data.code ? 'Aap ka code: ' + data.code : data.error;
      }
    </script>
  `);
});

async function startBot(number) {
  if (sockets[number]) return sockets[number];

  const folder = 'sessions/' + number;
  const { state, saveCreds } = await useMultiFileAuthState(folder);
  const { version } = await fetchLatestBaileysVersion();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    printQRInTerminal: false
  });

  sockets[number] = sock;
  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect } = update;
    if (connection === 'open') console.log('Bot connect ho gaya:', number);
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode;
      delete sockets[number];
      if (code !== DisconnectReason.loggedOut) startBot(number);
    }
  });

  sock.ev.on('messages.upsert', async ({ messages }) => {
    const msg = messages[0];
    if (!msg.message || msg.key.fromMe) return;
    const text = msg.message.conversation || msg.message.extendedTextMessage?.text || '';
    const jid = msg.key.remoteJid;

    if (text === '.menu') {
      await sock.sendMessage(jid, { text: '*Syed MD Bot*\n\n.menu - Menu dekho\n.ping - Bot check karo' });
    }
    if (text === '.ping') {
      await sock.sendMessage(jid, { text: 'Pong! Bot chal raha hai.' });
    }
  });

  return sock;
}

app.post('/pair', async (req, res) => {
  try {
    const number = String(req.body.number || '').replace(/[^0-9]/g, '');
    if (number.length < 10) return res.json({ error: 'Number ghalat hai, country code ke sath likho' });

    const sock = await startBot(number);
    if (sock.authState.creds.registered) return res.json({ error: 'Ye number pehle se connect hai' });

    await new Promise(r => setTimeout(r, 3000));
    const code = await sock.requestPairingCode(number);
    res.json({ code });
  } catch (e) {
    console.log(e);
    res.json({ error: 'Code nahi bana, dobara try karo' });
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Website chal gayi port', PORT));
