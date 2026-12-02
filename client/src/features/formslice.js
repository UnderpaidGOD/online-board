import { createSlice } from "@reduxjs/toolkit";

const initialState = Object.freeze({
  submissions: [],
  status: "idle",
});

export const formSlice = createSlice({
  name: "form",
  initialState,
  reducers: {
    addData: (state, action) => {
      const incomingMessage = action.payload;

      const exists =
        incomingMessage?.id != null
          ? state.submissions.some(
              (submission) => submission.id === incomingMessage.id,
            )
          : state.submissions.some(
              (submission) =>
                submission.username === incomingMessage.username &&
                submission.message === incomingMessage.message &&
                submission.timestamp === incomingMessage.timestamp,
            );

      if (!exists) {
        state.submissions.push(incomingMessage);
      }
    },
    setMessages: (state, action) => {
      state.submissions = action.payload;
    },
    clearMessages: (state) => {
      state.submissions = [];
    },
    clearStatus: (state) => {
      state.status = "idle";
    }, // Removed the extra closing bracket typo here!
  },
});

export const { addData, setMessages, clearMessages, clearStatus } =
  formSlice.actions;

// Selectors
export const selectSubmissions = (state) => state.form.submissions;
export const selectStatus = (state) => state.form.status;

export default formSlice.reducer;
