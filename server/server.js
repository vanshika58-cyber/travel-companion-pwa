// Simple demonstration backend.
// User medical data is encrypted in the browser before it reaches this server.
const express = require("express");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "CHANGE_THIS_DEMO_SECRET_BEFORE_DEPLOYMENT";
const DATA_FILE = path.join(__dirname, "data.json");

app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));

function readData() {
  if (!fs.existsSync(DATA_FILE)) return { users: [], backups: {} };
  return JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
}
function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}
function makeToken(user) {
  return jwt.sign({ userId: user.id }, JWT_SECRET, { expiresIn: "7d" });
}
function requireLogin(req, res, next) {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Please sign in again." });
  }
}

app.post("/api/register", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password || password.length < 8) {
    return res.status(400).json({ error: "Enter an email and a password of at least 8 characters." });
  }
  const data = readData();
  if (data.users.some(u => u.email === email.toLowerCase())) {
    return res.status(409).json({ error: "An account with this email already exists." });
  }
  const user = {
    id: require("crypto").randomUUID(),
    email: email.toLowerCase(),
    passwordHash: await bcrypt.hash(password, 12)
  };
  data.users.push(user);
  writeData(data);
  res.json({ token: makeToken(user), email: user.email });
});

app.post("/api/login", async (req, res) => {
  const { email, password } = req.body || {};
  const data = readData();
  const user = data.users.find(u => u.email === String(email || "").toLowerCase());
  if (!user || !(await bcrypt.compare(password || "", user.passwordHash))) {
    return res.status(401).json({ error: "Incorrect email or password." });
  }
  res.json({ token: makeToken(user), email: user.email });
});

// Only encrypted ciphertext is stored. The server never receives the user's encryption passphrase.
app.put("/api/backup", requireLogin, (req, res) => {
  const { encryptedBackup } = req.body || {};
  if (!encryptedBackup || typeof encryptedBackup !== "object") {
    return res.status(400).json({ error: "Encrypted backup is missing." });
  }
  const data = readData();
  data.backups[req.user.userId] = {
    encryptedBackup,
    updatedAt: new Date().toISOString()
  };
  writeData(data);
  res.json({ ok: true, updatedAt: data.backups[req.user.userId].updatedAt });
});

app.get("/api/backup", requireLogin, (req, res) => {
  const data = readData();
  res.json(data.backups[req.user.userId] || null);
});

app.get("/api/health", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`Travel Companion running at http://localhost:${PORT}`);
});