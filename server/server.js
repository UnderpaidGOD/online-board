const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const rateLimit = require("express-rate-limit");
const {
  getMessages,
  findUser,
  verifyUser,
  createUser,
  saveMessage,
  clearMessages,
  deleteUserAccount,
} = require("./database");

const GUEST_USERNAME = "guest";

const PRESENCE_TIMEOUT_MS = 2 * 60 * 1000;

let boardRevision = 0;

const bumpBoardRevision = () => {
  boardRevision += 1;
};

const activeUsers = new Map();

const touchPresence = (username) => {
  if (!username || username === GUEST_USERNAME) {
    return;
  }

  activeUsers.set(username, Date.now());
};

const removePresence = (username) => {
  activeUsers.delete(username);
};

const getActiveUsers = () => {
  const cutoff = Date.now() - PRESENCE_TIMEOUT_MS;

  for (const [username, lastSeen] of activeUsers.entries()) {
    if (lastSeen < cutoff) {
      activeUsers.delete(username);
    }
  }

  return [...activeUsers.keys()].sort((a, b) => a.localeCompare(b));
};

const LIMITS = {
  USERNAME_MAX_LENGTH: 30,
  MESSAGE_MAX_LENGTH: 1000,
};

const normalizeUsername = (username) => username.trim().toLowerCase();

const app = express();
const PORT = 5000;

app.use(
  cors({
    exposedHeaders: ["X-Board-Revision"],
  }),
);
app.use(
  express.json({
    limit: "50kb",
  }),
);

const submitLimiter = rateLimit({
  windowMs: 60 * 1000, // 1 minute
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many messages sent. Please wait a minute.",
  },
});

const accountLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many account attempts. Please wait before trying again.",
  },
});

// --- ACCOUNT ACCESS: SIGN IN OR CREATE ---
app.post("/api/account/access", accountLimiter, async (req, res) => {
  try {
    const { username, password } = req.body;

    if (typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({
        message: "Invalid account request.",
      });
    }

    const cleanedName = normalizeUsername(username);

    if (!cleanedName) {
      return res.status(400).json({
        message: "Username is required.",
      });
    }

    if (cleanedName === GUEST_USERNAME) {
      return res.status(400).json({
        message: "'Guest' is reserved and cannot be registered.",
      });
    }

    if (cleanedName.length > LIMITS.USERNAME_MAX_LENGTH) {
      return res.status(400).json({
        message: `Username cannot exceed ${LIMITS.USERNAME_MAX_LENGTH} characters.`,
      });
    }

    if (!/^\d{4}$/.test(password)) {
      return res.status(400).json({
        message: "PIN must be exactly 4 digits.",
      });
    }

    let user = await findUser(cleanedName);
    let created = false;

    if (user) {
      const verifiedUser = await verifyUser(cleanedName, password);

      if (!verifiedUser) {
        return res.status(401).json({
          message: "Incorrect PIN for that username.",
        });
      }

      user = verifiedUser;
    } else {
      const hashedPassword = await bcrypt.hash(password, 10);

      user = await createUser(cleanedName, hashedPassword);

      created = true;
    }

    touchPresence(user.username);

    res.status(created ? 201 : 200).json({
      username: user.username,
      created,
      users: getActiveUsers(),
    });
  } catch (error) {
    console.error("Account access failed:", error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

// --- VERIFY A SAVED ACCOUNT SESSION ---
app.get("/api/account/session", async (req, res) => {
  try {
    const suppliedUsername =
      typeof req.get("X-Username") === "string"
        ? normalizeUsername(req.get("X-Username"))
        : "";

    const suppliedPassword =
      typeof req.get("X-Password") === "string" ? req.get("X-Password") : "";

    if (
      !suppliedUsername ||
      suppliedUsername === GUEST_USERNAME ||
      !/^\d{4}$/.test(suppliedPassword)
    ) {
      return res.status(401).json({
        message: "No valid saved session.",
      });
    }

    const user = await verifyUser(suppliedUsername, suppliedPassword);

    if (!user) {
      return res.status(401).json({
        message: "Saved session is no longer valid.",
      });
    }

    touchPresence(user.username);

    res.json({
      authenticated: true,
      username: user.username,
      users: getActiveUsers(),
    });
  } catch (error) {
    console.error("Session verification failed:", error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

// --- PERMANENT ACCOUNT DELETION ---
app.delete("/api/account", async (req, res) => {
  try {
    const suppliedUsername =
      typeof req.get("X-Username") === "string"
        ? normalizeUsername(req.get("X-Username"))
        : "";

    const suppliedPassword =
      typeof req.get("X-Password") === "string" ? req.get("X-Password") : "";

    if (
      !suppliedUsername ||
      suppliedUsername === GUEST_USERNAME ||
      !/^\d{4}$/.test(suppliedPassword)
    ) {
      return res.status(401).json({
        message: "Authentication required.",
      });
    }

    const user = await verifyUser(suppliedUsername, suppliedPassword);

    if (!user) {
      return res.status(401).json({
        message: "Account authentication failed.",
      });
    }

    await deleteUserAccount(user.id);

    removePresence(user.username);

    bumpBoardRevision();

    res.status(200).json({
      message: "Account permanently deleted.",
    });
  } catch (error) {
    console.error("Account deletion failed:", error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

app.get("/api/messages", async (req, res) => {
  const limit = Math.max(
    1,
    Math.min(parseInt(req.query.limit, 10) || 100, 500),
  );

  const afterId = Math.max(0, parseInt(req.query.after, 10) || 0);

  try {
    const suppliedUsername =
      typeof req.get("X-Username") === "string"
        ? normalizeUsername(req.get("X-Username"))
        : GUEST_USERNAME;

    const suppliedPassword =
      typeof req.get("X-Password") === "string" ? req.get("X-Password") : "";

    let viewerId = null;

    if (
      suppliedUsername !== GUEST_USERNAME &&
      /^\d{4}$/.test(suppliedPassword)
    ) {
      const viewer = await verifyUser(suppliedUsername, suppliedPassword);

      // verifyUser returns:
      // user object = correct credentials
      // false = incorrect PIN
      // null = user does not exist
      if (viewer && viewer !== false) {
        viewerId = viewer.id;
      }
    }

    const messages = await getMessages(limit, afterId, viewerId);

    res.set("X-Board-Revision", String(boardRevision));

    res.json(messages);
  } catch (error) {
    console.error("Failed to retrieve messages:", error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

app.get("/api/presence", async (req, res) => {
  try {
    const suppliedUsername =
      typeof req.get("X-Username") === "string"
        ? normalizeUsername(req.get("X-Username"))
        : GUEST_USERNAME;

    const suppliedPassword =
      typeof req.get("X-Password") === "string" ? req.get("X-Password") : "";

    if (
      suppliedUsername !== GUEST_USERNAME &&
      /^\d{4}$/.test(suppliedPassword)
    ) {
      const viewer = await verifyUser(suppliedUsername, suppliedPassword);

      if (viewer && viewer !== false) {
        touchPresence(viewer.username);
      }
    }

    res.json({
      users: getActiveUsers(),
    });
  } catch (error) {
    console.error("Failed to retrieve authenticated presence:", error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

app.post("/api/presence/signout", async (req, res) => {
  try {
    const suppliedUsername =
      typeof req.get("X-Username") === "string"
        ? normalizeUsername(req.get("X-Username"))
        : GUEST_USERNAME;

    const suppliedPassword =
      typeof req.get("X-Password") === "string" ? req.get("X-Password") : "";

    if (
      suppliedUsername !== GUEST_USERNAME &&
      /^\d{4}$/.test(suppliedPassword)
    ) {
      const viewer = await verifyUser(suppliedUsername, suppliedPassword);

      if (viewer && viewer !== false) {
        removePresence(viewer.username);
      }
    }

    res.status(204).end();
  } catch (error) {
    console.error("Failed to remove authenticated presence:", error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

app.post("/api/submit", submitLimiter, async (req, res) => {
  try {
    const { username, password, message, recipient } = req.body;

    if (
      typeof username !== "string" ||
      typeof message !== "string" ||
      (recipient !== null &&
        recipient !== undefined &&
        typeof recipient !== "string") ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        message: "Invalid request format.",
      });
    }

    const cleanedName = normalizeUsername(username);
    const cleanedMessage = message.trim();
    const cleanedRecipient =
      recipient && recipient.trim() !== ""
        ? normalizeUsername(recipient)
        : null;

    if (cleanedName === GUEST_USERNAME && cleanedRecipient) {
      return res.status(403).json({
        message: "Guest accounts cannot send private messages.",
      });
    }

    if (cleanedName !== GUEST_USERNAME && !/^\d{4}$/.test(password)) {
      return res.status(400).json({
        message: "PIN must be exactly 4 digits.",
      });
    }

    if (!cleanedName) {
      return res.status(400).json({
        message: "Username is required.",
      });
    }

    if (!cleanedMessage) {
      return res.status(400).json({
        message: "Message cannot be empty.",
      });
    }

    if (cleanedName.length > LIMITS.USERNAME_MAX_LENGTH) {
      return res.status(400).json({
        message: `Username cannot exceed ${LIMITS.USERNAME_MAX_LENGTH} characters.`,
      });
    }

    if (cleanedMessage.length > LIMITS.MESSAGE_MAX_LENGTH) {
      return res.status(400).json({
        message: `Message cannot exceed ${LIMITS.MESSAGE_MAX_LENGTH} characters.`,
      });
    }

    //const cleanedRecipient = recipient && recipient.trim() !== "" ? recipient.trim() : null;
    let sender = null;

    if (cleanedName !== GUEST_USERNAME) {
      sender = await verifyUser(cleanedName, password);

      if (!sender) {
        return res.status(401).json({
          message:
            "Your authenticated session is no longer valid. Please sign in again.",
        });
      }
    } else {
      sender = {
        id: null,
        username: GUEST_USERNAME,
      };
    }

    let recipientId = null;

    if (cleanedRecipient) {
      const recipientUser = await findUser(cleanedRecipient);

      if (!recipientUser) {
        return res.status(404).json({
          message: "Recipient does not exist.",
        });
      }

      recipientId = recipientUser.id;
    }

    const savedRecord = await saveMessage(
      sender.id,
      recipientId,
      cleanedMessage,
    );

    res.status(201).json({
      id: savedRecord.id,
      username: sender.id === null ? "Guest" : sender.username,
      message: cleanedMessage,
      recipient: cleanedRecipient,
      timestamp: savedRecord.timestamp,
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

app.delete("/api/messages", async (req, res) => {
  try {
    await clearMessages();

    bumpBoardRevision();

    res.status(200).json({
      message: "Board wiped cleanly",
    });
  } catch (error) {
    console.error(error);

    res.status(500).json({
      message: "Internal server error",
    });
  }
});

app.listen(PORT, () => {
  console.log(`Backend synchronization engine operating on port ${PORT}`);
});
