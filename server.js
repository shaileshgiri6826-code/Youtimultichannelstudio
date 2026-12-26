const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const { google } = require('googleapis');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const DATA_FILE = path.join(__dirname, 'data.json');

function loadData() {
  if (!fs.existsSync(DATA_FILE)) {
    return { clientId: process.env.GOOGLE_CLIENT_ID || '', channels: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    return { clientId: process.env.GOOGLE_CLIENT_ID || '', channels: [] };
  }
}

function saveData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function getOAuthClient(customClientId) {
  const clientId = customClientId || process.env.GOOGLE_CLIENT_ID || loadData().clientId;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const redirectUri = process.env.GOOGLE_REDIRECT_URI || `http://localhost:${PORT}/auth/google/callback`;
  return new google.auth.OAuth2(clientId, clientSecret, redirectUri);
}

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', message: 'Server is running' });
});

app.get('/api/state', (req, res) => {
  const data = loadData();
  res.json({
    clientId: data.clientId || '',
    channels: data.channels.map((ch) => ({
      slot: ch.slot,
      id: ch.id,
      name: ch.name,
      avatar: ch.avatar
    }))
  });
});

app.post('/api/config', (req, res) => {
  const { clientId } = req.body;
  if (!clientId || !clientId.trim()) {
    return res.status(400).json({ error: 'Client ID आवश्यक है।' });
  }
  const data = loadData();
  data.clientId = clientId.trim();
  saveData(data);
  res.json({ success: true, clientId: data.clientId });
});

app.get('/auth/google', (req, res) => {
  const data = loadData();
  if (!data.clientId && !process.env.GOOGLE_CLIENT_ID) {
    return res.status(400).send('पहले डैशबोर्ड में Google Client ID सेव करें।');
  }

  const oauth2Client = getOAuthClient(data.clientId);
  const scopes = [
    'https://www.googleapis.com/auth/youtube.readonly',
    'https://www.googleapis.com/auth/youtube.upload'
  ];

  const authUrl = oauth2Client.generateAuthUrl({
    access_type: 'offline',
    prompt: 'consent',
    scope: scopes
  });

  res.redirect(authUrl);
});

app.get('/auth/google/callback', async (req, res) => {
  const { code } = req.query;
  if (!code) {
    return res.status(400).send('Authorization code नहीं मिला।');
  }

  try {
    const data = loadData();
    const oauth2Client = getOAuthClient(data.clientId);
    const { tokens } = await oauth2Client.getToken(code);
    oauth2Client.setCredentials(tokens);

    const youtube = google.youtube({ version: 'v3', auth: oauth2Client });
    const response = await youtube.channels.list({
      part: 'snippet',
      mine: true
    });

    const item = response.data.items && response.data.items[0];
    if (item) {
      const existingIndex = data.channels.findIndex((c) => c.id === item.id);
      const channelObj = {
        slot: existingIndex >= 0 ? data.channels[existingIndex].slot : data.channels.length + 1,
        id: item.id,
        name: item.snippet.title,
        avatar: item.snippet.thumbnails?.default?.url || '',
        tokens
      };

      if (existingIndex >= 0) {
        data.channels[existingIndex] = channelObj;
      } else if (data.channels.length < 100) {
        data.channels.push(channelObj);
      }
      saveData(data);
    }

    res.redirect('/');
  } catch (error) {
    console.error('OAuth Error:', error.message);
    res.status(500).send('चैनल कनेक्ट करने में त्रुटि: ' + error.message);
  }
});

app.post('/api/clear', (req, res) => {
  saveData({ clientId: '', channels: [] });
  res.json({ success: true });
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
