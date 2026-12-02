import { useState } from "react";

export const usePersistence = (url) => {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const saveData = async (payload) => {
    if (loading) return false;

    if (!payload || typeof payload !== "object") {
      setError("Invalid data provided.");
      return false;
    }

    setLoading(true);
    setError(null);

    try {
      const response = await fetch(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        // MAKE SURE THIS IS PASSING THE WHOLE PAYLOAD object, NOT just message/username!
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        let message = "Failed to save data.";

        try {
          const errData = await response.json();
          message = errData.message || message;
        } catch {
          // Server didn't return JSON.
        }

        throw new Error(message);
      }

      const savedMessage = await response.json();

      if (
        !savedMessage ||
        typeof savedMessage !== "object" ||
        !Number.isInteger(Number(savedMessage.id))
      ) {
        throw new Error("The server returned an invalid saved message.");
      }

      return savedMessage;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setLoading(false);
    }
  };

  return { saveData, loading, error };
};
