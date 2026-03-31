
const express = require("express");
const sqlite3 = require("sqlite3").verbose();
const session = require("express-session");
const bcrypt = require("bcryptjs");
const path = require("path");

const app = express();
const db = new sqlite3.Database("./database.db");
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(session({
  secret: process.env.SESSION_SECRET || "change-this-session-secret",
  resave: false,
  saveUninitialized: false,
  cookie: {
    httpOnly: true,
    sameSite: "lax",
    secure: false,
    maxAge: 1000 * 60 * 60 * 8
  }
}));
app.use(express.static(path.join(__dirname, "public")));

function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function(err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

async function initializeDatabase() {
  await run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'client',
    phone TEXT,
    created_at TEXT NOT NULL
  )`);

  await run(`CREATE TABLE IF NOT EXISTS contact_messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    message_type TEXT NOT NULL,
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL
  )`);

  await run(`CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    appointment_type TEXT NOT NULL,
    date TEXT NOT NULL,
    time TEXT NOT NULL,
    notes TEXT,
    status TEXT NOT NULL DEFAULT 'pending',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);

  await run(`CREATE TABLE IF NOT EXISTS assignments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    details TEXT,
    status TEXT NOT NULL DEFAULT 'Assigned',
    due_date TEXT,
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);

  const adminEmail = "pete@auxaapex.com";
  const existingAdmin = await get("SELECT id FROM users WHERE email = ?", [adminEmail]);

  if (!existingAdmin) {
    const passwordHash = bcrypt.hashSync("Phc052723", 12);
    await run(
      `INSERT INTO users (email, password_hash, full_name, role, phone, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [adminEmail, passwordHash, "Pete Cheatham", "admin", "903-244-0992", new Date().toISOString()]
    );
  }
}

function requireAuth(req, res, next) {
  if (!req.session.user) {
    return res.status(401).json({ ok: false, message: "Please sign in first." });
  }
  next();
}

function requireAdmin(req, res, next) {
  if (!req.session.user || req.session.user.role !== "admin") {
    return res.status(403).json({ ok: false, message: "Admin access required." });
  }
  next();
}

app.get("/api/session", (req, res) => {
  res.json({
    ok: true,
    authenticated: !!req.session.user,
    user: req.session.user || null
  });
});

app.post("/api/register", async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");
    const fullName = String(req.body.fullName || "").trim();
    const phone = String(req.body.phone || "").trim();

    if (!fullName || !email || !password) {
      return res.status(400).json({ ok: false, message: "Name, email, and password are required." });
    }

    if (!email.includes("@")) {
      return res.status(400).json({ ok: false, message: "Please enter a valid email address." });
    }

    if (password.length < 8) {
      return res.status(400).json({ ok: false, message: "Password must be at least 8 characters long." });
    }

    const existing = await get("SELECT id FROM users WHERE email = ?", [email]);
    if (existing) {
      return res.status(409).json({ ok: false, message: "An account with that email already exists." });
    }

    const passwordHash = await bcrypt.hash(password, 12);
    const result = await run(
      `INSERT INTO users (email, password_hash, full_name, role, phone, created_at)
       VALUES (?, ?, ?, 'client', ?, ?)`,
      [email, passwordHash, fullName, phone, new Date().toISOString()]
    );

    req.session.user = {
      id: result.lastID,
      email,
      fullName,
      role: "client"
    };

    res.json({ ok: true, message: "Account created successfully.", user: req.session.user });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem creating the account." });
  }
});

app.post("/api/login", async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || "");

    const user = await get("SELECT * FROM users WHERE email = ?", [email]);
    if (!user) {
      return res.status(401).json({ ok: false, message: "Email or password is incorrect." });
    }

    const matches = await bcrypt.compare(password, user.password_hash);
    if (!matches) {
      return res.status(401).json({ ok: false, message: "Email or password is incorrect." });
    }

    req.session.user = {
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      role: user.role
    };

    res.json({ ok: true, user: req.session.user });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem signing in." });
  }
});

app.post("/api/logout", (req, res) => {
  req.session.destroy(() => {
    res.json({ ok: true });
  });
});

app.post("/api/change-password", requireAuth, async (req, res) => {
  try {
    const currentPassword = String(req.body.currentPassword || "");
    const newPassword = String(req.body.newPassword || "");
    const confirmPassword = String(req.body.confirmPassword || "");

    if (!currentPassword || !newPassword || !confirmPassword) {
      return res.status(400).json({ ok: false, message: "Current password, new password, and confirmation are required." });
    }

    if (newPassword.length < 8) {
      return res.status(400).json({ ok: false, message: "New password must be at least 8 characters long." });
    }

    if (newPassword !== confirmPassword) {
      return res.status(400).json({ ok: false, message: "New password and confirmation do not match." });
    }

    const user = await get("SELECT * FROM users WHERE id = ?", [req.session.user.id]);
    if (!user) {
      return res.status(404).json({ ok: false, message: "User account not found." });
    }

    const matches = await bcrypt.compare(currentPassword, user.password_hash);
    if (!matches) {
      return res.status(401).json({ ok: false, message: "Your current password is incorrect." });
    }

    const sameAsOld = await bcrypt.compare(newPassword, user.password_hash);
    if (sameAsOld) {
      return res.status(400).json({ ok: false, message: "Please choose a different new password." });
    }

    const newHash = await bcrypt.hash(newPassword, 12);
    await run("UPDATE users SET password_hash = ? WHERE id = ?", [newHash, user.id]);

    res.json({ ok: true, message: "Your password has been changed successfully." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem changing the password." });
  }
});

app.post("/api/contact", async (req, res) => {
  try {
    const fullName = String(req.body.fullName || "").trim();
    const email = normalizeEmail(req.body.email);
    const phone = String(req.body.phone || "").trim();
    const messageType = String(req.body.messageType || "General Question").trim();
    const message = String(req.body.message || "").trim();

    if (!fullName || !email || !message) {
      return res.status(400).json({ ok: false, message: "Name, email, and message are required." });
    }

    await run(
      `INSERT INTO contact_messages (full_name, email, phone, message_type, message, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [fullName, email, phone, messageType, message, new Date().toISOString()]
    );

    res.json({ ok: true, message: "Your message was sent successfully." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem sending your message." });
  }
});

app.post("/api/book", requireAuth, async (req, res) => {
  try {
    const appointmentType = String(req.body.appointmentType || "").trim();
    const date = String(req.body.date || "").trim();
    const time = String(req.body.time || "").trim();
    const notes = String(req.body.notes || "").trim();

    if (!appointmentType || !date || !time) {
      return res.status(400).json({ ok: false, message: "Appointment type, date, and time are required." });
    }

    await run(
      `INSERT INTO appointments (user_id, appointment_type, date, time, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [req.session.user.id, appointmentType, date, time, notes, new Date().toISOString()]
    );

    res.json({ ok: true, message: "Appointment request submitted for approval." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem booking the appointment." });
  }
});

app.get("/api/my-data", requireAuth, async (req, res) => {
  try {
    const appointments = await all(
      `SELECT id, appointment_type, date, time, notes, status, created_at
       FROM appointments
       WHERE user_id = ?
       ORDER BY date ASC, time ASC`,
      [req.session.user.id]
    );

    const assignments = await all(
      `SELECT id, title, details, status, due_date, created_at
       FROM assignments
       WHERE user_id = ?
       ORDER BY created_at DESC`,
      [req.session.user.id]
    );

    res.json({
      ok: true,
      user: req.session.user,
      appointments,
      assignments
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem loading your dashboard." });
  }
});

app.get("/api/admin/overview", requireAdmin, async (req, res) => {
  try {
    const clients = await all(`SELECT id, full_name, email, role, phone, created_at FROM users ORDER BY created_at DESC`);
    const appointments = await all(`
      SELECT a.id, u.full_name, u.email, a.appointment_type, a.date, a.time, a.notes, a.status, a.created_at
      FROM appointments a
      JOIN users u ON u.id = a.user_id
      ORDER BY a.created_at DESC
    `);
    const contacts = await all(`SELECT * FROM contact_messages ORDER BY created_at DESC`);

    res.json({ ok: true, clients, appointments, contacts });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem loading the admin dashboard." });
  }
});

app.post("/api/admin/appointments/:id/status", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body.status || "").trim();
    if (!["pending", "approved", "declined", "completed"].includes(status)) {
      return res.status(400).json({ ok: false, message: "Invalid status." });
    }
    await run("UPDATE appointments SET status = ? WHERE id = ?", [status, id]);
    res.json({ ok: true, message: "Appointment status updated." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem updating the appointment." });
  }
});

app.post("/api/admin/contacts/:id/status", requireAdmin, async (req, res) => {
  try {
    const id = Number(req.params.id);
    const status = String(req.body.status || "").trim();
    if (!["new", "reviewed", "closed"].includes(status)) {
      return res.status(400).json({ ok: false, message: "Invalid status." });
    }
    await run("UPDATE contact_messages SET status = ? WHERE id = ?", [status, id]);
    res.json({ ok: true, message: "Contact status updated." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem updating the contact message." });
  }
});

app.post("/api/admin/assignments", requireAdmin, async (req, res) => {
  try {
    const userId = Number(req.body.userId);
    const title = String(req.body.title || "").trim();
    const details = String(req.body.details || "").trim();
    const status = String(req.body.status || "Assigned").trim();
    const dueDate = String(req.body.dueDate || "").trim();

    if (!userId || !title) {
      return res.status(400).json({ ok: false, message: "Client and title are required." });
    }

    await run(
      `INSERT INTO assignments (user_id, title, details, status, due_date, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [userId, title, details, status, dueDate, new Date().toISOString()]
    );

    res.json({ ok: true, message: "Assignment added." });
  } catch (error) {
    console.error(error);
    res.status(500).json({ ok: false, message: "There was a problem adding the assignment." });
  }
});

app.get("*", (req, res) => {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

initializeDatabase()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Auxa Apex site running on port ${PORT}`);
    });
  })
  .catch((error) => {
    console.error("Startup error:", error);
    process.exit(1);
  });
