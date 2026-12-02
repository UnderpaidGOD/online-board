const sqlite3 = require("sqlite3").verbose();
const bcrypt = require("bcrypt");
const path = require("path");

const db = new sqlite3.Database(path.join(__dirname, "board.db"), (err) => {
  if (err) {
    console.error("Failed to connect to SQLite:", err.message);
  } else {
    console.log("Connected to SQLite database.");
  }
});

db.serialize(() => {
  db.run("PRAGMA foreign_keys = ON;");

  db.run(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL
    )
  `);

  db.run(`
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_id INTEGER,
      recipient_id INTEGER,
      message TEXT NOT NULL,
      timestamp TEXT NOT NULL,

      FOREIGN KEY (sender_id) REFERENCES users(id),
      FOREIGN KEY (recipient_id) REFERENCES users(id)
    )
  `);

  db.run(`
    CREATE INDEX IF NOT EXISTS idx_messages_timestamp
    ON messages(timestamp)
  `);

  db.run(`
    CREATE INDEX IF NOT EXISTS idx_messages_sender
    ON messages(sender_id)
  `);

  db.run(`
    CREATE INDEX IF NOT EXISTS idx_messages_recipient
    ON messages(recipient_id)
  `);
});

function getMessages(limit = 100, afterId = 0, viewerId = null) {
  return new Promise((resolve, reject) => {
    const isIncrementalRequest = afterId > 0;

    const normalizedViewerId = Number(viewerId);

    const canViewPrivateMessages =
      Number.isInteger(normalizedViewerId) && normalizedViewerId > 0;

    const conditions = [];
    const parameters = [];

    // Incremental requests receive only messages after the cursor.
    if (isIncrementalRequest) {
      conditions.push("messages.id > ?");
      parameters.push(afterId);
    }

    // Guests receive only public messages.
    // Authenticated users receive public messages plus private messages
    // they sent or received.
    if (canViewPrivateMessages) {
      conditions.push(`
        (
          messages.recipient_id IS NULL
          OR messages.sender_id = ?
          OR messages.recipient_id = ?
        )
      `);

      parameters.push(normalizedViewerId, normalizedViewerId);
    } else {
      conditions.push("messages.recipient_id IS NULL");
    }

    const query = `
      SELECT
        messages.id,
        COALESCE(users.username, 'Guest') AS username,
        messages.message,
        recipient.username AS recipient,
        messages.timestamp
      FROM messages
      LEFT JOIN users
        ON messages.sender_id = users.id
      LEFT JOIN users AS recipient
        ON messages.recipient_id = recipient.id
      WHERE ${conditions.join(" AND ")}
      ORDER BY messages.id ${isIncrementalRequest ? "ASC" : "DESC"}
      LIMIT ?
    `;

    parameters.push(limit);

    db.all(query, parameters, (error, rows) => {
      if (error) {
        reject(error);
        return;
      }

      // initial queries use DESC to retrieve the newest messages,
      // then reverse them into chronological order.
      resolve(isIncrementalRequest ? rows : rows.reverse());
    });
  });
}

function findUser(username) {
  return new Promise((resolve, reject) => {
    db.get(
      `
      SELECT *
      FROM users
      WHERE username = ?
      `,
      [username],
      (err, row) => {
        if (err) {
          reject(err);
          return;
        }

        resolve(row);
      },
    );
  });
}

function findUserById(id) {
  return new Promise((resolve, reject) => {
    db.get(
      `
      SELECT *
      FROM users
      WHERE id = ?
      `,
      [id],
      (err, row) => {
        if (err) {
          reject(err);
          return;
        }

        resolve(row);
      },
    );
  });
}

async function verifyUser(username, password) {
  const user = await findUser(username);

  if (!user) {
    return null;
  }

  const passwordMatches = await bcrypt.compare(password, user.password_hash);

  if (!passwordMatches) {
    return false;
  }

  return user;
}

function createUser(username, passwordHash) {
  return new Promise((resolve, reject) => {
    db.run(
      `
      INSERT INTO users (username, password_hash)
      VALUES (?, ?)
      `,
      [username, passwordHash],
      function (err) {
        if (err) {
          reject(err);
          return;
        }

        resolve({
          id: this.lastID,
          username,
          password_hash: passwordHash,
        });
      },
    );
  });
}

function saveMessage(senderId, recipientId, message) {
  return new Promise((resolve, reject) => {
    const timestamp = new Date().toISOString();

    db.run(
      `
      INSERT INTO messages
      (
        sender_id,
        recipient_id,
        message,
        timestamp
      )
      VALUES (?, ?, ?, ?)
      `,
      [senderId, recipientId, message, timestamp],
      function (err) {
        if (err) {
          reject(err);
          return;
        }

        resolve({
          id: this.lastID,
          timestamp,
        });
      },
    );
  });
}

function clearMessages() {
  return new Promise((resolve, reject) => {
    db.run(
      `
      DELETE FROM messages
      `,
      (err) => {
        if (err) {
          reject(err);
          return;
        }

        resolve();
      },
    );
  });
}

function deleteUserAccount(userId) {
  return new Promise((resolve, reject) => {
    const rollback = (error) => {
      db.run("ROLLBACK", () => {
        reject(error);
      });
    };

    db.serialize(() => {
      db.run("BEGIN TRANSACTION", (beginError) => {
        if (beginError) {
          reject(beginError);
          return;
        }

        // Remove messages sent by the account and private messages
        // that were addressed to the account.
        db.run(
          `
          DELETE FROM messages
          WHERE sender_id = ?
             OR recipient_id = ?
          `,
          [userId, userId],
          (messageError) => {
            if (messageError) {
              rollback(messageError);
              return;
            }

            db.run(
              `
              DELETE FROM users
              WHERE id = ?
              `,
              [userId],
              function (userError) {
                if (userError) {
                  rollback(userError);
                  return;
                }

                if (this.changes === 0) {
                  rollback(new Error("Account does not exist."));
                  return;
                }

                db.run("COMMIT", (commitError) => {
                  if (commitError) {
                    rollback(commitError);
                    return;
                  }

                  resolve();
                });
              },
            );
          },
        );
      });
    });
  });
}

module.exports = {
  db,
  getMessages,
  findUser,
  findUserById,
  verifyUser,
  createUser,
  saveMessage,
  clearMessages,
  deleteUserAccount,
};
