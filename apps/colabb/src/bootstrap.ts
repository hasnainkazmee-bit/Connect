import { mountApp } from "./main";

// Only this tiny entry can be retried with a new URL. The application and its
// shared React runtime retain one canonical module identity across retries.
mountApp();
