// The address to retry comes from the main process (?url=…); only http(s) is followed.
const target = new URLSearchParams(location.search).get("url") || "";
let url = null;
try {
  const u = new URL(target);
  if (u.protocol === "https:" || u.protocol === "http:") url = u.href;
} catch {
  url = null;
}
document.getElementById("where").textContent = url ? new URL(url).host : "";
document.getElementById("retry").addEventListener("click", () => {
  if (url) location.href = url;
});
window.addEventListener("online", () => {
  if (url) location.href = url;
});
