import { configureStore } from "@reduxjs/toolkit";
import formReducer from "./features/formslice";

export const store = configureStore({
  reducer: {
    form: formReducer,
  },
  devTools: import.meta.env.DEV,
});

export default store;
