import { mountApp } from "./main";
import { canonicalColabbLocation } from "./canonical-location";

// Only this tiny entry can be retried with a new URL. The application and its
// shared React runtime retain one canonical module identity across retries.
// Public proxies can rewrite Host to the legacy origin. The browser location
// is the authoritative public hostname; redirect before mounting any auth UI.
const destination = canonicalColabbLocation(window.location.href);
if (destination) window.location.replace(destination);
else mountApp();
