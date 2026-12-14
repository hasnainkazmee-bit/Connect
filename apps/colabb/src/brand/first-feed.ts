import { networkTime } from "../network/client";

// This small script runs in the opening document, before React downloads.
// Match the feed's local time zone and keep initials until a logo is ready.
const feed = document.querySelector("#colabb-startup .first-screen");
feed?.querySelectorAll("time").forEach(time => {
  time.textContent = networkTime(time.dateTime);
});
feed?.querySelectorAll<HTMLImageElement>(".first-logo img").forEach(image => {
  const reveal = () => image.classList.add("is-loaded");
  if (image.complete && image.naturalWidth) reveal();
  else image.addEventListener("load", reveal, { once: true });
});
