import { saveRecord, getRecord } from "./db.js";
import { encryptObject, decryptObject } from "./crypto.js";

const $ = id => document.getElementById(id);
let currentLocation = null;
let installPrompt = null;
let sessionToken = sessionStorage.getItem("travelToken") || "";

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("/sw.js").catch(console.error);
}

function show(id, message) { $(id).textContent = message; }
function profileFromForm() {
  return {
    fullName: $("fullName").value.trim(),
    contactName: $("contactName").value.trim(),
    contactPhone: $("contactPhone").value.trim(),
    bloodGroup: $("bloodGroup").value.trim(),
    conditions: $("conditions").value.trim(),
    allergies: $("allergies").value.trim(),
    medications: $("medications").value.trim()
  };
}
function fillProfile(p) {
  for (const key of ["fullName", "contactName", "contactPhone", "bloodGroup", "conditions", "allergies", "medications"]) {
    $(key).value = p[key] || "";
  }
}
$("profileForm").addEventListener("submit", async event => {
  event.preventDefault();
  const passphrase = $("profilePassphrase").value;
  if (passphrase.length < 8) return show("profileMessage", "Use a passphrase of at least 8 characters.");
  try {
    const encrypted = await encryptObject(profileFromForm(), passphrase);
    await saveRecord("medicalProfile", encrypted);
    await saveRecord("pendingBackup", encrypted);
    show("profileMessage", "Profile encrypted and saved on this device.");
  } catch (error) { show("profileMessage", "Could not save profile: " + error.message); }
});
$("loadProfile").addEventListener("click", async () => {
  try {
    const encrypted = await getRecord("medicalProfile");
    if (!encrypted) return show("profileMessage", "No saved profile was found on this device.");
    const profile = await decryptObject(encrypted, $("profilePassphrase").value);
    fillProfile(profile);
    show("profileMessage", "Profile unlocked successfully.");
  } catch { show("profileMessage", "Unable to unlock. Check your passphrase."); }
});

const phraseCache = {};
async function downloadLanguage() {
  const code = $("languageSelect").value;
  try {
    const response = await fetch(`/languages/${code}.json`);
    if (!response.ok) throw new Error("Language pack could not be downloaded.");
    const pack = await response.json();
    await saveRecord(`language:${code}`, pack);
    phraseCache[code] = pack;
    renderPhrases(pack);
    show("profileMessage", ""); 
  } catch (error) {
    const saved = await getRecord(`language:${code}`);
    if (saved) { renderPhrases(saved); }
    else show("syncMessage", error.message);
  }
}
function renderPhrases(pack) {
  $("phrases").innerHTML = "";
  pack.phrases.forEach(item => {
    const div = document.createElement("div");
    div.className = "phrase";
    const original = document.createElement("strong");
    original.textContent = item.en;
    const translated = document.createElement("span");
    translated.textContent = item.translation;
    div.append(original, translated);
    $("phrases").append(div);
  });
}
$("downloadLanguage").addEventListener("click", downloadLanguage);
$("languageSelect").addEventListener("change", async () => {
  const saved = await getRecord(`language:${$("languageSelect").value}`);
  if (saved) renderPhrases(saved);
  else $("phrases").textContent = "Download this language pack while online.";
});

$("getLocation").addEventListener("click", () => {
  if (!navigator.geolocation) return show("locationStatus", "Geolocation is not supported by this device.");
  show("locationStatus", "Requesting location permission…");
  navigator.geolocation.getCurrentPosition(
    position => {
      currentLocation = { latitude: position.coords.latitude, longitude: position.coords.longitude };
      show("locationStatus", `Location retrieved (accuracy approximately ${Math.round(position.coords.accuracy)} metres).`);
      buildSOS();
    },
    error => show("locationStatus", "Location unavailable: " + error.message),
    { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
  );
});
function buildSOS() {
  const profileName = $("fullName").value.trim();
  const contact = $("contactPhone").value.trim();
  let message = `EMERGENCY – I need assistance.\n${$("helpDescription").value.trim()}`;
  if (profileName) message += `\nName: ${profileName}`;
  if (contact) message += `\nEmergency contact: ${contact}`;
  if (currentLocation) {
    const { latitude, longitude } = currentLocation;
    message += `\nCoordinates: ${latitude.toFixed(6)}, ${longitude.toFixed(6)}`;
    message += `\nMap: https://maps.google.com/?q=${latitude},${longitude}`;
  } else message += "\nLocation: Not available.";
  $("sosMessage").value = message;
}
$("buildSOS").addEventListener("click", buildSOS);
$("shareSOS").addEventListener("click", async () => {
  const text = $("sosMessage").value;
  if (navigator.share) {
    try { await navigator.share({ title: "Emergency assistance", text }); }
    catch (error) { if (error.name !== "AbortError") show("locationStatus", "Sharing was not completed."); }
  } else {
    await navigator.clipboard.writeText(text);
    show("locationStatus", "Message copied. Paste it into SMS or another messaging app.");
  }
});

async function accountRequest(path) {
  const response = await fetch(path, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: $("accountEmail").value, password: $("accountPassword").value })
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Account request failed.");
  sessionToken = result.token;
  sessionStorage.setItem("travelToken", sessionToken);
  show("syncMessage", `Signed in as ${result.email}.`);
}
$("register").addEventListener("click", async () => {
  try { await accountRequest("/api/register"); } catch (e) { show("syncMessage", e.message); }
});
$("login").addEventListener("click", async () => {
  try { await accountRequest("/api/login"); } catch (e) { show("syncMessage", e.message); }
});
async function syncNow() {
  if (!sessionToken) return show("syncMessage", "Create an account or sign in first.");
  const backup = await getRecord("pendingBackup") || await getRecord("medicalProfile");
  if (!backup) return show("syncMessage", "Save your encrypted profile before syncing.");
  try {
    const response = await fetch("/api/backup", {
      method: "PUT",
      headers: { "Content-Type": "application/json", "Authorization": `Bearer ${sessionToken}` },
      body: JSON.stringify({ encryptedBackup: backup })
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || "Synchronization failed.");
    await saveRecord("pendingBackup", null);
    show("syncMessage", `Encrypted backup synchronized at ${new Date(result.updatedAt).toLocaleString()}.`);
  } catch (error) { show("syncMessage", "Sync pending: " + error.message); }
}

$("syncNow").addEventListener("click", syncNow);

// Restore downloads ciphertext first; it is decrypted only on this device.
$("restoreBackup").addEventListener("click", async () => {
  if (!sessionToken) return show("syncMessage", "Sign in before restoring a backup.");
  try {
    const response = await fetch("/api/backup", {
      headers: { "Authorization": `Bearer ${sessionToken}` }
    });
    if (!response.ok) throw new Error("Could not retrieve the cloud backup.");
    const result = await response.json();
    if (!result || !result.encryptedBackup) throw new Error("No cloud backup exists for this account.");
    const passphrase = $("profilePassphrase").value;
    if (!passphrase) throw new Error("Enter your profile encryption passphrase first.");
    const profile = await decryptObject(result.encryptedBackup, passphrase);
    await saveRecord("medicalProfile", result.encryptedBackup);
    fillProfile(profile);
    show("syncMessage", "Cloud backup restored and decrypted on this device.");
  } catch (error) {
    show("syncMessage", error.message || "Restore failed. Check your encryption passphrase.");
  }
});
window.addEventListener("online", () => {
  $("networkStatus").textContent = "Online";
  syncNow();
});
window.addEventListener("offline", () => { $("networkStatus").textContent = "Offline – local features available"; });
$("networkStatus").textContent = navigator.onLine ? "Online" : "Offline – local features available";

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault(); installPrompt = event; $("installButton").classList.remove("hidden");
});
$("installButton").addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice;
  installPrompt = null;
  $("installButton").classList.add("hidden");
});

// Attempt to synchronize when the app is opened again.
if (navigator.onLine && sessionToken) syncNow();