import { useState, useEffect, useRef } from "react";
import { useDispatch, useSelector } from "react-redux";
import { addData, setMessages, clearMessages } from "./features/formslice";
import { usePersistence } from "./hooks/usepersistence";
import "./App.css";

const STORAGE_KEYS = {
  THEME: "preferred-theme",
  USERNAME: "saved-username",
  PASSWORD: "saved-password",
};

const GUEST_USERNAME = "guest";
const DEFAULT_GUEST_NAME = "Guest";

const ACTIVE_POLL_INTERVAL_MS = 3000;
const BACKGROUND_POLL_INTERVAL_MS = 15000;

const ACTIVE_PRESENCE_INTERVAL_MS = 3000;
const BACKGROUND_PRESENCE_INTERVAL_MS = 10000;

const normalizeUsername = (username) => username.trim().toLowerCase();

function App() {
  // --- 1. PERSISTENT STATE INITIALIZATION ---
  const [isDarkMode, setIsDarkMode] = useState(() => {
    const savedTheme = localStorage.getItem(STORAGE_KEYS.THEME);
    return savedTheme === "dark";
  });

  const [formData, setFormData] = useState(() => {
    return {
      username:
        localStorage.getItem(STORAGE_KEYS.USERNAME) || DEFAULT_GUEST_NAME,
      password: localStorage.getItem(STORAGE_KEYS.PASSWORD) || "",
      message: "",
    };
  });

  // Modal View Overlay & Private Messaging Text States
  const [activeModalUser, setActiveModalUser] = useState(null);
  const [privateMessageText, setPrivateMessageText] = useState("");

  const [authenticatedSphereUsers, setAuthenticatedSphereUsers] = useState([]);

  const [isAuthenticated, setIsAuthenticated] = useState(false);

  const [sessionChecking, setSessionChecking] = useState(true);

  const [accountForm, setAccountForm] = useState({
    username: "",
    password: "",
  });

  const [accountLoading, setAccountLoading] = useState(false);

  const [accountError, setAccountError] = useState("");

  const [profileActionError, setProfileActionError] = useState("");

  const [deleteAccountLoading, setDeleteAccountLoading] = useState(false);

  const [pollIntervalMs, setPollIntervalMs] = useState(() =>
    document.hidden ? BACKGROUND_POLL_INTERVAL_MS : ACTIVE_POLL_INTERVAL_MS,
  );

  // --- TRACKING REFS & FAVICON CONSTANTS ---
  const originalFaviconUrl = "/favicon.png";
  const isTabHidden = useRef(false);
  const unreadCount = useRef(0);
  const lastMessageId = useRef(0);
  const initialLoadComplete = useRef(false);
  const boardRevision = useRef(null);

  const dispatch = useDispatch();
  const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000";

  const { saveData, loading, error } = usePersistence(`${API_URL}/api/submit`);
  const submissions = useSelector((state) => state.form.submissions);

  const normalizedViewerUsername = normalizeUsername(
    formData.username.trim() || DEFAULT_GUEST_NAME,
  );

  const pollingUsername = isAuthenticated
    ? normalizedViewerUsername
    : GUEST_USERNAME;

  const pollingPassword = isAuthenticated ? formData.password : "";

  const pollingIdentityKey = `${pollingUsername}:${pollingPassword}`;

  // --- SAVED ACCOUNT SESSION VERIFICATION ---
  useEffect(() => {
    let cancelled = false;

    const verifyStoredSession = async () => {
      const savedUsername = localStorage.getItem(STORAGE_KEYS.USERNAME);

      const savedPassword = localStorage.getItem(STORAGE_KEYS.PASSWORD);

      const hasPossibleSavedAccount =
        typeof savedUsername === "string" &&
        normalizeUsername(savedUsername) !== GUEST_USERNAME &&
        /^\d{4}$/.test(savedPassword || "");

      if (!hasPossibleSavedAccount) {
        if (!cancelled) {
          setIsAuthenticated(false);
          setSessionChecking(false);
        }

        return;
      }

      try {
        const response = await fetch(`${API_URL}/api/account/session`, {
          headers: {
            "X-Username": savedUsername,
            "X-Password": savedPassword,
          },
        });

        if (!response.ok) {
          localStorage.removeItem(STORAGE_KEYS.USERNAME);

          localStorage.removeItem(STORAGE_KEYS.PASSWORD);

          if (!cancelled) {
            setFormData((prev) => ({
              ...prev,
              username: DEFAULT_GUEST_NAME,
              password: "",
            }));

            setIsAuthenticated(false);
          }

          return;
        }

        const data = await response.json();

        if (cancelled) return;

        setFormData((prev) => ({
          ...prev,
          username: data.username,
          password: savedPassword,
        }));

        setIsAuthenticated(true);

        if (Array.isArray(data.users)) {
          setAuthenticatedSphereUsers(Array.from(new Set(data.users)));
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Saved session verification failed:", error);

          setIsAuthenticated(false);
        }
      } finally {
        if (!cancelled) {
          setSessionChecking(false);
        }
      }
    };

    verifyStoredSession();

    return () => {
      cancelled = true;
    };
  }, [API_URL]);

  // --- DYNAMIC FAVICON NOTIFICATION SYSTEM ---
  const resetFavicon = () => {
    const link = document.querySelector("link[rel~='icon']");
    if (link) {
      link.href = originalFaviconUrl;
    }
  };

  const drawNotificationFavicon = (count) => {
    const canvas = document.createElement("canvas");
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Unified render block to guarantee updates even if asset loading fails
    const renderBadge = (baseImg) => {
      ctx.clearRect(0, 0, 32, 32);

      if (baseImg) {
        ctx.drawImage(baseImg, 0, 0, 32, 32);
      } else {
        // High-tech fallback vector icon if favicon.png isn't present in your public folder
        ctx.fillStyle = isDarkMode ? "#2d2d2d" : "#646cff";
        ctx.beginPath();
        ctx.arc(16, 16, 13, 0, 2 * Math.PI);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.stroke();
      }

      // Draw Glowing Crimson Notification Badge
      ctx.shadowBlur = 8;
      ctx.shadowColor = "rgba(255, 0, 0, 0.9)";
      ctx.fillStyle = "#ff3333";
      ctx.beginPath();
      ctx.arc(24, 8, 7, 0, 2 * Math.PI);
      ctx.fill();

      ctx.shadowBlur = 0; // Clear text blur
      ctx.fillStyle = "#ffffff";
      ctx.font = "bold 10px sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      if (count > 0) {
        ctx.fillText(count > 9 ? "9+" : count, 24, 8);
      }

      let link = document.querySelector("link[rel~='icon']");
      if (!link) {
        link = document.createElement("link");
        link.rel = "icon";
        document.getElementsByTagName("head")[0].appendChild(link);
      }
      link.href = canvas.toDataURL("image/png");
    };

    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = window.location.origin + originalFaviconUrl;
    img.onload = () => renderBadge(img);
    img.onerror = () => renderBadge(null); // Fallback execution path
  };

  // --- MESSAGE ACCESS IDENTITY SYNCHRONIZATION ---
  useEffect(() => {
    lastMessageId.current = 0;
    initialLoadComplete.current = false;
    unreadCount.current = 0;
    boardRevision.current = null;

    dispatch(clearMessages());
    resetFavicon();
  }, [dispatch, pollingIdentityKey]);

  // --- 2. Live Polling Loop & Notification Trigger Logic ---
  useEffect(() => {
    let requestInProgress = false;
    let cancelled = false;

    const fetchMessages = async () => {
      // Prevent two polling requests from running at the same time.
      if (requestInProgress) return;

      requestInProgress = true;

      try {
        const afterId = initialLoadComplete.current ? lastMessageId.current : 0;

        const response = await fetch(
          `${API_URL}/api/messages?limit=100&after=${afterId}`,
          {
            headers: {
              "X-Username": pollingUsername,
              "X-Password": pollingPassword,
            },
          },
        );

        if (!response.ok) {
          throw new Error(
            `Message request failed with status ${response.status}.`,
          );
        }

        const revisionHeader = response.headers.get("X-Board-Revision");

        const incomingRevision =
          revisionHeader !== null ? Number(revisionHeader) : null;

        const revisionChanged =
          Number.isInteger(incomingRevision) &&
          boardRevision.current !== null &&
          incomingRevision !== boardRevision.current;

        const data = await response.json();

        if (!Array.isArray(data)) {
          throw new Error("The server returned an invalid messages response.");
        }

        if (cancelled) return;

        if (revisionChanged) {
          const snapshotResponse = await fetch(
            `${API_URL}/api/messages?limit=100&after=0`,
            {
              headers: {
                "X-Username": pollingUsername,
                "X-Password": pollingPassword,
              },
            },
          );

          if (!snapshotResponse.ok) {
            throw new Error(
              `Message resynchronization failed with status ${snapshotResponse.status}.`,
            );
          }

          const snapshotRevisionHeader =
            snapshotResponse.headers.get("X-Board-Revision");

          const snapshotRevision =
            snapshotRevisionHeader !== null
              ? Number(snapshotRevisionHeader)
              : incomingRevision;

          const snapshot = await snapshotResponse.json();

          if (!Array.isArray(snapshot)) {
            throw new Error("The server returned an invalid message snapshot.");
          }

          if (cancelled) return;

          dispatch(setMessages(snapshot));

          lastMessageId.current = snapshot.reduce((highestId, message) => {
            const messageId = Number(message?.id);

            return Number.isFinite(messageId)
              ? Math.max(highestId, messageId)
              : highestId;
          }, 0);

          initialLoadComplete.current = true;

          if (Number.isInteger(snapshotRevision)) {
            boardRevision.current = snapshotRevision;
          }

          return;
        }

        if (Number.isInteger(incomingRevision)) {
          boardRevision.current = incomingRevision;
        }

        // First request: load the complete initial board snapshot.
        if (!initialLoadComplete.current) {
          dispatch(setMessages(data));

          lastMessageId.current = data.reduce((highestId, message) => {
            const messageId = Number(message?.id);

            return Number.isFinite(messageId)
              ? Math.max(highestId, messageId)
              : highestId;
          }, 0);

          initialLoadComplete.current = true;
          return;
        }

        const previousLastMessageId = Number(lastMessageId.current) || 0;

        // Defensive check in case the server returns an older message.
        const newMessages = data.filter((message) => {
          const messageId = Number(message?.id);

          return (
            Number.isFinite(messageId) && messageId > previousLastMessageId
          );
        });

        if (newMessages.length === 0) {
          return;
        }

        const currentUserClean = pollingUsername;

        let unreadAdded = 0;

        newMessages.forEach((message) => {
          dispatch(addData(message));

          // Do not notify while the board is visible.
          if (!isTabHidden.current) {
            return;
          }

          const senderClean =
            typeof message.username === "string"
              ? normalizeUsername(message.username)
              : "";

          // Do not notify the user about their own message.
          if (!senderClean || senderClean === currentUserClean) {
            return;
          }

          const isPrivate =
            typeof message.recipient === "string" &&
            message.recipient.trim() !== "";

          // Public messages notify every background user.
          if (!isPrivate) {
            unreadAdded += 1;
            return;
          }

          const recipientClean = normalizeUsername(message.recipient);

          // Private messages notify only the recipient.
          if (recipientClean === currentUserClean) {
            unreadAdded += 1;
          }
        });

        lastMessageId.current = Math.max(
          previousLastMessageId,
          ...newMessages.map((message) => Number(message.id)),
        );

        // Update the favicon only once for this polling response.
        if (unreadAdded > 0) {
          unreadCount.current += unreadAdded;
          drawNotificationFavicon(unreadCount.current);
        }
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load messages:", error);
        }
      } finally {
        requestInProgress = false;
      }
    };

    fetchMessages();

    const interval = setInterval(fetchMessages, pollIntervalMs);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };

    // Message polling effect:
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    dispatch,
    pollIntervalMs,
    pollingIdentityKey,
    pollingUsername,
    pollingPassword,
  ]);

  // --- AUTHENTICATED USER PRESENCE ---
  useEffect(() => {
    let cancelled = false;

    const fetchPresence = async () => {
      try {
        const response = await fetch(`${API_URL}/api/presence`, {
          headers: {
            "X-Username": pollingUsername,
            "X-Password": pollingPassword,
          },
        });

        if (!response.ok) {
          throw new Error(
            `Presence request failed with status ${response.status}.`,
          );
        }

        const data = await response.json();

        if (!Array.isArray(data.users)) {
          throw new Error("The server returned an invalid presence response.");
        }

        if (cancelled) return;

        const uniqueUsers = Array.from(
          new Set(
            data.users.filter(
              (username) =>
                typeof username === "string" &&
                normalizeUsername(username) !== GUEST_USERNAME,
            ),
          ),
        );

        setAuthenticatedSphereUsers(uniqueUsers);
      } catch (error) {
        if (!cancelled) {
          console.error("Failed to load authenticated presence:", error);
        }
      }
    };

    fetchPresence();

    const presenceInterval =
      pollIntervalMs === BACKGROUND_POLL_INTERVAL_MS
        ? BACKGROUND_PRESENCE_INTERVAL_MS
        : ACTIVE_PRESENCE_INTERVAL_MS;

    const interval = setInterval(fetchPresence, presenceInterval);

    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [API_URL, pollingUsername, pollingPassword, pollIntervalMs]);

  // --- 3. TAB VISIBILITY & FOCUS TRACKING ---
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.hidden) {
        isTabHidden.current = true;
        setPollIntervalMs(BACKGROUND_POLL_INTERVAL_MS);
      } else {
        isTabHidden.current = false;
        unreadCount.current = 0;
        resetFavicon();
        setPollIntervalMs(ACTIVE_POLL_INTERVAL_MS);
      }
    };

    const handleBlur = () => {
      isTabHidden.current = true;
      setPollIntervalMs(BACKGROUND_POLL_INTERVAL_MS);
    };

    const handleFocus = () => {
      isTabHidden.current = false;
      unreadCount.current = 0;
      resetFavicon();
      setPollIntervalMs(ACTIVE_POLL_INTERVAL_MS);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  // --- 4. THEME PERSISTENCE LOOP ---
  useEffect(() => {
    if (isDarkMode) {
      document.documentElement.setAttribute("data-theme", "dark");
      localStorage.setItem(STORAGE_KEYS.THEME, "dark");
    } else {
      document.documentElement.removeAttribute("data-theme");
      localStorage.setItem(STORAGE_KEYS.THEME, "light");
    }
  }, [isDarkMode]);

  const handleInputChange = (field, value) => {
    setFormData((prev) => ({
      ...prev,
      [field]: value,
    }));
  };

  const handleAccountAccess = async (e) => {
    e.preventDefault();

    const username = accountForm.username.trim();
    const password = accountForm.password;

    setAccountError("");

    if (!username) {
      setAccountError("Enter a username.");
      return;
    }

    if (normalizeUsername(username) === GUEST_USERNAME) {
      setAccountError("'Guest' is reserved. Choose another username.");
      return;
    }

    if (!/^\d{4}$/.test(password)) {
      setAccountError("Your PIN must contain exactly 4 numbers.");
      return;
    }

    setAccountLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/account/access`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          username,
          password,
        }),
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Account access failed.");
      }

      localStorage.setItem(STORAGE_KEYS.USERNAME, data.username);

      localStorage.setItem(STORAGE_KEYS.PASSWORD, password);

      setFormData((prev) => ({
        ...prev,
        username: data.username,
        password,
      }));

      setIsAuthenticated(true);

      setAccountForm({
        username: "",
        password: "",
      });

      setAccountError("");

      if (Array.isArray(data.users)) {
        setAuthenticatedSphereUsers(Array.from(new Set(data.users)));
      }
    } catch (error) {
      setAccountError(error.message);
    } finally {
      setAccountLoading(false);
    }
  };

  const handleSignOut = () => {
    const signedOutUsername = pollingUsername;
    const signedOutPassword = pollingPassword;

    if (isAuthenticated && signedOutUsername !== GUEST_USERNAME) {
      fetch(`${API_URL}/api/presence/signout`, {
        method: "POST",
        headers: {
          "X-Username": signedOutUsername,
          "X-Password": signedOutPassword,
        },
      }).catch((error) => {
        console.error("Failed to end authenticated presence:", error);
      });
    }

    localStorage.removeItem(STORAGE_KEYS.USERNAME);
    localStorage.removeItem(STORAGE_KEYS.PASSWORD);

    setIsAuthenticated(false);

    setFormData({
      username: DEFAULT_GUEST_NAME,
      password: "",
      message: "",
    });

    setAccountForm({
      username: "",
      password: "",
    });

    setAuthenticatedSphereUsers((users) =>
      users.filter(
        (username) =>
          normalizeUsername(username) !== normalizeUsername(signedOutUsername),
      ),
    );

    setActiveModalUser(null);
    setPrivateMessageText("");
    setProfileActionError("");
  };

  const handleDeleteAccount = async () => {
    if (!isAuthenticated) return;

    const confirmed = window.confirm(
      `Permanently delete @${formData.username}?\n\n` +
        "This will delete the account and all messages " +
        "sent by or privately addressed to it. " +
        "This cannot be undone.",
    );

    if (!confirmed) return;

    setDeleteAccountLoading(true);
    setProfileActionError("");

    try {
      const response = await fetch(`${API_URL}/api/account`, {
        method: "DELETE",
        headers: {
          "X-Username": pollingUsername,
          "X-Password": pollingPassword,
        },
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.message || "Account deletion failed.");
      }

      const deletedUsername = pollingUsername;

      localStorage.removeItem(STORAGE_KEYS.USERNAME);

      localStorage.removeItem(STORAGE_KEYS.PASSWORD);

      setIsAuthenticated(false);

      setFormData({
        username: DEFAULT_GUEST_NAME,
        password: "",
        message: "",
      });

      setAuthenticatedSphereUsers((users) =>
        users.filter(
          (username) =>
            normalizeUsername(username) !== normalizeUsername(deletedUsername),
        ),
      );

      dispatch(clearMessages());

      lastMessageId.current = 0;
      initialLoadComplete.current = false;

      setActiveModalUser(null);
      setPrivateMessageText("");
    } catch (error) {
      setProfileActionError(error.message);
    } finally {
      setDeleteAccountLoading(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    const submissionName = isAuthenticated
      ? formData.username
      : DEFAULT_GUEST_NAME;

    const submissionPass = isAuthenticated ? formData.password : "0000";

    const payload = {
      username: submissionName,
      password: submissionPass,
      message: formData.message.trim(),
      recipient: null,
    };

    const savedMessage = await saveData(payload);

    if (savedMessage) {
      dispatch(addData(savedMessage));

      setFormData((prev) => ({
        ...prev,
        message: "",
      }));
    }
  };

  const handlePrivateSubmit = async (e) => {
    e.preventDefault();

    if (!privateMessageText.trim()) return;

    if (!isAuthenticated) {
      alert(
        "You must enter the authenticated network before sending private messages.",
      );

      return;
    }

    const submissionName = formData.username;
    const submissionPass = formData.password;

    const payload = {
      username: submissionName,
      password: submissionPass,
      message: privateMessageText.trim(),
      recipient: activeModalUser.username,
    };

    const savedMessage = await saveData(payload);

    if (savedMessage) {
      dispatch(addData(savedMessage));

      setPrivateMessageText("");
      setActiveModalUser(null);
    }
  };

  const handleClear = async () => {
    if (window.confirm("Are you sure you want to clear all messages?")) {
      try {
        const response = await fetch(`${API_URL}/api/messages`, {
          method: "DELETE",
        });
        if (response.ok) {
          dispatch(clearMessages());

          lastMessageId.current = 0;
          initialLoadComplete.current = true;
          unreadCount.current = 0;

          resetFavicon();
        }
      } catch (err) {
        console.error("Error clearing board:", err);
      }
    }
  };

  const openUserStatsModal = (targetName) => {
    setProfileActionError("");
    const targetClean = normalizeUsername(targetName);
    const userMessages = submissions.filter(
      (m) => normalizeUsername(m.username) === targetClean,
    );

    const messageCount = userMessages.length;
    let timeOnSiteText = "No history logged";

    if (messageCount > 0) {
      const dates = userMessages
        .map((m) => (m.timestamp ? new Date(m.timestamp).getTime() : null))
        .filter((t) => t !== null);

      if (dates.length > 0) {
        const firstActiveTime = Math.min(...dates);
        const now = new Date().getTime();
        const diffMs = now - firstActiveTime;
        const diffMins = Math.floor(diffMs / 60000);
        timeOnSiteText =
          diffMins < 1 ? "Less than a minute" : `${diffMins} minutes`;
      }
    }

    setActiveModalUser({
      username: targetName.trim(),
      count: messageCount,
      timeText: timeOnSiteText,
    });
  };

  const currentUserClean = pollingUsername;

  const viewingOwnProfile =
    Boolean(activeModalUser) &&
    isAuthenticated &&
    normalizeUsername(activeModalUser.username) === currentUserClean;

  return (
    <div className="App standard-fadein">
      <header className="app-header">
        <div className="brand-lockup">
          <div className="brand-globe" aria-hidden="true">
            <span />
            <span />
          </div>

          <h1>Public Message Board</h1>
        </div>

        <div className="header-actions">
          <button
            type="button"
            className="theme-btn"
            onClick={() => setIsDarkMode(!isDarkMode)}
            title="Toggle theme"
          >
            {isDarkMode ? "☀" : "☾"}
          </button>

          {isAuthenticated ? (
            <button
              type="button"
              className="account-profile-btn"
              onClick={() => openUserStatsModal(formData.username)}
              title="Open your profile"
            >
              <span className="account-avatar">
                {formData.username.charAt(0).toUpperCase()}
              </span>

              <span className="account-profile-copy">
                <small>Signed in</small>
                <strong>@{formData.username}</strong>
              </span>
            </button>
          ) : (
            <div className="guest-session-chip">
              <span className="guest-session-dot" />
              Guest Mode
            </div>
          )}
        </div>
      </header>

      <main className="network-dashboard">
        {/* LEFT: AUTHENTICATED NETWORK SPHERE */}
        <section className="network-panel">
          <div className="panel-title-row">
            <div>
              <p className="eyebrow">Network Visualization</p>
              <h2>
                The Network Sphere
                <span>Authenticated Users</span>
              </h2>
            </div>

            <div className="live-indicator">
              <span className="live-dot" />
              Live
            </div>
          </div>

          <div className="sphere-stage">
            <div className="sphere-halo sphere-halo-one" />
            <div className="sphere-halo sphere-halo-two" />
            <div className="sphere-halo sphere-halo-three" />

            <div className="network-sphere">
              <div className="sphere-grid sphere-grid-horizontal" />
              <div className="sphere-grid sphere-grid-vertical" />

              <div className="sphere-user-cloud">
                {authenticatedSphereUsers.length > 0 ? (
                  authenticatedSphereUsers.map((username, index) => {
                    const totalUsers = authenticatedSphereUsers.length;

                    const longitude = (index * 137.508) % 360;

                    const latitude =
                      totalUsers === 1
                        ? 0
                        : -55 + (110 * index) / Math.max(totalUsers - 1, 1);

                    return (
                      <span
                        key={username}
                        className="sphere-username"
                        style={{
                          "--longitude": `${longitude}deg`,
                          "--latitude": `${latitude}deg`,
                        }}
                      >
                        @{username}
                      </span>
                    );
                  })
                ) : (
                  <span className="sphere-empty">
                    Awaiting authenticated users
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="sphere-status">
            <span className="status-dot" />

            <strong>{authenticatedSphereUsers.length}</strong>

            <span>
              authenticated{" "}
              {authenticatedSphereUsers.length === 1 ? "user" : "users"} online
            </span>
          </div>
        </section>

        {/* RIGHT: REAL-TIME FEED */}
        <section className="feed-panel">
          <div className="feed-header">
            <div>
              <p className="eyebrow">Live Network Traffic</p>
              <h2>Real-Time Feed</h2>
            </div>

            <span className="feed-count">{submissions.length} messages</span>
          </div>

          {!isAuthenticated ? (
            <div className="account-access-panel">
              <div className="account-access-copy">
                <p className="eyebrow">Authenticated Network</p>

                <strong>Enter the Network</strong>

                <span>
                  Sign in with an existing identity or choose a new username to
                  create one.
                </span>
              </div>

              {sessionChecking ? (
                <div className="session-checking">Checking saved session…</div>
              ) : (
                <form
                  className="account-access-form"
                  onSubmit={handleAccountAccess}
                >
                  <div className="account-field">
                    <label>Username</label>

                    <input
                      type="text"
                      maxLength={30}
                      value={accountForm.username}
                      onChange={(e) =>
                        setAccountForm((prev) => ({
                          ...prev,
                          username: e.target.value,
                        }))
                      }
                      placeholder="Choose or enter username"
                      autoComplete="username"
                      required
                    />
                  </div>

                  <div className="account-field">
                    <label>4-Digit PIN</label>

                    <input
                      type="password"
                      inputMode="numeric"
                      pattern="[0-9]{4}"
                      maxLength={4}
                      value={accountForm.password}
                      onChange={(e) => {
                        const value = e.target.value;

                        if (
                          value === "" ||
                          (/^[0-9]+$/.test(value) && value.length <= 4)
                        ) {
                          setAccountForm((prev) => ({
                            ...prev,
                            password: value,
                          }));
                        }
                      }}
                      placeholder="••••"
                      autoComplete="current-password"
                      required
                    />
                  </div>

                  <button
                    type="submit"
                    className="account-submit-btn"
                    disabled={accountLoading}
                  >
                    {accountLoading ? "Connecting…" : "Enter Network"}
                  </button>

                  <p className="account-helper">
                    An unused username creates a new account. Existing usernames
                    require their original PIN.
                  </p>

                  {accountError && (
                    <div className="account-error">{accountError}</div>
                  )}
                </form>
              )}
            </div>
          ) : (
            <div className="identity-session-strip">
              <div className="session-identity">
                <span className="session-dot" />

                <div>
                  <small>Authenticated identity</small>
                  <strong>@{formData.username}</strong>
                </div>
              </div>

              <span className="identity-locked">Identity Locked</span>

              <button
                type="button"
                className="profile-link-btn"
                onClick={() => openUserStatsModal(formData.username)}
              >
                View Profile
              </button>
            </div>
          )}

          <div className="feed-scroll">
            {submissions.length === 0 ? (
              <div className="feed-empty">
                <div className="feed-empty-icon">◎</div>
                <strong>No network activity yet</strong>
                <span>New public messages will appear here in real time.</span>
              </div>
            ) : (
              <ul className="message-list">
                {[...submissions].reverse().map((item, index) => {
                  const isPrivate =
                    item.recipient && item.recipient.trim() !== "";

                  if (isPrivate) {
                    const senderClean = normalizeUsername(item.username);

                    const recipientClean = normalizeUsername(item.recipient);

                    if (
                      senderClean !== currentUserClean &&
                      recipientClean !== currentUserClean
                    ) {
                      return null;
                    }
                  }

                  const isGuest =
                    normalizeUsername(item.username) === GUEST_USERNAME;

                  return (
                    <li
                      key={item.id ?? index}
                      className={`message-item ${
                        isPrivate ? "pm-li-marker" : ""
                      }`}
                    >
                      <div className="message-meta">
                        <button
                          type="button"
                          className={`message-author ${
                            isGuest ? "guest-author" : ""
                          } ${isPrivate ? "private-author" : ""}`}
                          onClick={() => openUserStatsModal(item.username)}
                        >
                          @{item.username}
                        </button>

                        <time>
                          {item.timestamp
                            ? new Date(item.timestamp).toLocaleString()
                            : "Just now"}
                        </time>
                      </div>

                      {isPrivate && (
                        <div className="private-label">
                          🔒 Private to @{item.recipient}
                        </div>
                      )}

                      <p>{item.message}</p>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <form className="message-composer" onSubmit={handleSubmit}>
            <div className="composer-avatar">
              {formData.username.trim().charAt(0).toUpperCase() || "G"}
            </div>

            <input
              type="text"
              value={formData.message}
              onChange={(e) => handleInputChange("message", e.target.value)}
              placeholder="Compose message..."
              required
            />

            <button type="submit" className="post-btn" disabled={loading}>
              {loading ? "Posting…" : "Post"}
            </button>

            {submissions.length > 0 && (
              <button type="button" className="clear-btn" onClick={handleClear}>
                Clear
              </button>
            )}
          </form>

          {error && <div className="composer-error">{error}</div>}
        </section>
      </main>

      {/* BOX POPUP STATISTICS CONTAINER */}
      {activeModalUser && (
        <div className="modal-backdrop">
          <div className="modal-container">
            <h3>User Profile: @{activeModalUser.username}</h3>

            <div className="stats-box">
              <p>
                ⏱️ <strong>Time tracking:</strong> {activeModalUser.timeText}
              </p>
              <p>
                💬 <strong>Total Board Posts:</strong> {activeModalUser.count}
              </p>
            </div>

            {viewingOwnProfile ? (
              <div className="own-account-actions">
                <div className="account-status-card">
                  <span className="session-dot" />

                  <div>
                    <small>Current authenticated identity</small>
                    <strong>@{formData.username}</strong>
                  </div>
                </div>

                <button
                  type="button"
                  className="profile-signout-btn"
                  onClick={handleSignOut}
                >
                  Sign Out
                </button>

                <div className="danger-zone">
                  <div>
                    <strong>Delete Account</strong>

                    <p>
                      Permanently remove this identity and its associated
                      message history.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="delete-account-btn"
                    onClick={handleDeleteAccount}
                    disabled={deleteAccountLoading}
                  >
                    {deleteAccountLoading ? "Deleting…" : "Delete Account"}
                  </button>
                </div>

                {profileActionError && (
                  <div className="profile-action-error">
                    {profileActionError}
                  </div>
                )}
              </div>
            ) : normalizeUsername(activeModalUser.username) ===
              GUEST_USERNAME ? (
              <p className="modal-warning">
                Guest is an unauthenticated public identity and cannot receive
                private messages.
              </p>
            ) : !isAuthenticated ? (
              <p className="modal-warning">
                Enter the authenticated network to send private messages.
              </p>
            ) : (
              <form
                onSubmit={handlePrivateSubmit}
                style={{ marginTop: "1rem" }}
              >
                <div className="input-group">
                  <label style={{ color: "#ff3333" }}>
                    🔒 Secure Private Message
                  </label>

                  <input
                    type="text"
                    value={privateMessageText}
                    onChange={(e) => setPrivateMessageText(e.target.value)}
                    placeholder={`Whisper quietly to @${activeModalUser.username}...`}
                    required
                  />
                </div>

                <button type="submit" style={{ backgroundColor: "#ff3333" }}>
                  Send Private Message
                </button>
              </form>
            )}

            <button
              type="button"
              className="close-btn"
              onClick={() => {
                setActiveModalUser(null);
                setPrivateMessageText("");
                setProfileActionError("");
              }}
            >
              Close Window
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
